-- AI Commerce OS — 005: Shared Atomic Ops RPCs for Unified Dashboard
-- Run once in Supabase SQL Editor (idempotent — safe to re-run).
--
-- Aligned with `ace-gear-store` (Payload CMS 3.88 on shared Supabase DB):
--   1. Quad-state inventory (on_hand, reserved, quarantined, available GENERATED STORED):
--      NEVER writes directly to `available`; enforces on_hand + delta >= reserved + quarantined.
--      Introspects `public.variants` (`product_id` vs `parent_id`) so Payload ecommerce schemas work seamlessly.
--   2. Append-only ledger (`inventory_movements`):
--      NEVER updates or deletes rows; checks `idempotency_key` before applying and only INSERTs.
--      Introspects column names and types (enum/text) safely before writing.
--   3. Order status & reservation integrity (`public.orders` + `public.inventory_reservations`):
--      Introspects `public.orders` (`status` preferred, fallback `order_status`) and `fulfillment_status`.
--      Validates inputs dynamically against live `pg_enum` labels when target columns are Postgres ENUMs.
--      Protects quad-state inventory on direct SQL cancellation by blocking cancellation whenever active
--      reservations exist in `public.inventory_reservations` (so stock is NEVER orphaned).
--   4. C2B Sell Requests & Return Requests exact Payload state machines + dynamic `pg_enum` validation.
--   5. Security Definer Hardening (AGENTS.md §3.2):
--      SET search_path = public, REVOKE ALL from public/anon/authenticated, GRANT to service_role.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) Atomic Stock Adjustment RPC (locks row FOR UPDATE + append-only ledger)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.ops_adjust_stock_atomic(
  p_product_id integer,
  p_variant_id integer,
  p_delta integer,
  p_reason text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key, ''));
  v_reason text;
  v_existing_movement_id text;
  v_row_count integer := 0;
  v_product_id integer;
  v_slug text;
  v_enable_variants boolean := false;
  v_before_on_hand integer;
  v_new_on_hand integer;
  v_on_hand integer;
  v_reserved integer;
  v_quarantined integer;
  v_available integer;
  v_movement_type text;
  v_movement_id text;

  v_products_reg regclass := to_regclass('public.products');
  v_variants_reg regclass := to_regclass('public.variants');
  v_inv_reg regclass := to_regclass('public.inventory_movements');
  v_variant_parent_col text;
  v_variants_has_updated_at boolean := false;
  v_products_has_updated_at boolean := false;
  v_products_has_enable_variants boolean := false;

  v_type_col text;
  v_type_sql text;
  v_type_oid oid;
  v_type_candidates text[];
  v_candidate text;
  v_valid_enum_labels text;
  v_delta_col text;
  v_reason_col text;
  v_before_col text;
  v_after_col text;
  v_actor_col text;
  v_actor_oid oid;
  v_actor_val text;
  v_has_product_id boolean := false;
  v_has_variant_id boolean := false;
  v_has_idempotency_key boolean := false;
  v_cols text[] := array[]::text[];
  v_vals text[] := array[]::text[];
  v_insert_sql text;
begin
  if v_key = '' then
    raise exception 'مفتاح منع التكرار (p_idempotency_key) مطلوب.' using errcode = '22023';
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'قيمة تعديل المخزون (p_delta) يجب أن تكون رقماً صحيحاً غير صفري.' using errcode = '22023';
  end if;

  if p_product_id is null and p_variant_id is null then
    raise exception 'يجب تحديد p_product_id أو p_variant_id.' using errcode = '22023';
  end if;

  if v_products_reg is null then
    raise exception 'Table public.products does not exist' using errcode = '42P01';
  end if;

  v_reason := coalesce(
    nullif(btrim(coalesce(p_reason, '')), ''),
    case when p_delta > 0 then 'dashboard_stock_arrival' else 'dashboard_stock_adjustment' end
  );

  -- Introspect products & variants columns safely (Payload CMS uses product_id or parent_id on variants)
  select exists (
    select 1 from pg_attribute
    where attrelid = v_products_reg and attnum > 0 and not attisdropped and attname = 'updated_at'
  ) into v_products_has_updated_at;

  select exists (
    select 1 from pg_attribute
    where attrelid = v_products_reg and attnum > 0 and not attisdropped and attname = 'enable_variants'
  ) into v_products_has_enable_variants;

  if p_variant_id is not null then
    if v_variants_reg is null then
      raise exception 'Table public.variants does not exist' using errcode = '42P01';
    end if;

    select a.attname into v_variant_parent_col
    from pg_attribute a
    where a.attrelid = v_variants_reg
      and a.attnum > 0
      and not a.attisdropped
      and a.attname in ('product_id', 'parent_id')
    order by array_position(array['product_id', 'parent_id'], a.attname::text)
    limit 1;

    if v_variant_parent_col is null then
      raise exception 'Table public.variants is missing product_id/parent_id foreign key column'
        using errcode = '42703';
    end if;

    select exists (
      select 1 from pg_attribute
      where attrelid = v_variants_reg and attnum > 0 and not attisdropped and attname = 'updated_at'
    ) into v_variants_has_updated_at;
  end if;

  -- Serialize concurrent requests sharing the same idempotency_key (64-bit advisory lock)
  perform pg_advisory_xact_lock(hashtextextended('ops_adjust_stock:' || v_key, 0));

  -- 1) Idempotency check against append-only inventory_movements
  if v_inv_reg is not null then
    select exists (
      select 1
      from pg_attribute
      where attrelid = v_inv_reg
        and attnum > 0
        and not attisdropped
        and attname = 'idempotency_key'
    ) into v_has_idempotency_key;

    if v_has_idempotency_key then
      execute 'select id::text from public.inventory_movements where idempotency_key = $1 limit 1'
        into v_existing_movement_id
        using v_key;

      if v_existing_movement_id is not null then
        if p_variant_id is not null then
          execute format(
            'select v.%1$I::integer, p.slug::text, v.on_hand, v.reserved, v.quarantined, v.available
             from public.variants v
             left join public.products p on p.id = v.%1$I
             where v.id = $1',
            v_variant_parent_col
          )
          into v_product_id, v_slug, v_on_hand, v_reserved, v_quarantined, v_available
          using p_variant_id;
        else
          select p.id, p.slug, p.on_hand, p.reserved, p.quarantined, p.available
          into v_product_id, v_slug, v_on_hand, v_reserved, v_quarantined, v_available
          from public.products p
          where p.id = p_product_id;
        end if;

        return jsonb_build_object(
          'ok', true,
          'idempotent', true,
          'already_applied', true,
          'movement_id', v_existing_movement_id,
          'product_id', coalesce(v_product_id, p_product_id),
          'variant_id', p_variant_id,
          'slug', v_slug,
          'on_hand', v_on_hand,
          'reserved', v_reserved,
          'quarantined', v_quarantined,
          'available', v_available,
          'idempotency_key', v_key
        );
      end if;
    end if;
  end if;

  -- 2) Lock target row FOR UPDATE and validate quad-state invariant
  if p_variant_id is not null then
    execute format(
      'select %I::integer, coalesce(on_hand, 0), coalesce(reserved, 0), coalesce(quarantined, 0)
       from public.variants
       where id = $1
       for update',
      v_variant_parent_col
    )
    into v_product_id, v_before_on_hand, v_reserved, v_quarantined
    using p_variant_id;

    get diagnostics v_row_count = row_count;
    if v_row_count = 0 then
      raise exception 'المتغير (Variant #%) غير موجود.', p_variant_id using errcode = 'P0002';
    end if;

    if p_product_id is not null and v_product_id is not null and v_product_id <> p_product_id then
      raise exception 'المتغير #% لا يتبع المنتج #%.', p_variant_id, p_product_id
        using errcode = '22023';
    end if;

    if v_product_id is not null then
      select slug::text into v_slug from public.products where id = v_product_id;
    end if;

    v_new_on_hand := v_before_on_hand + p_delta;
    if v_new_on_hand < 0 or v_new_on_hand < (v_reserved + v_quarantined) then
      raise exception 'لا يمكن خفض المخزون الفعلي (on_hand) تحت مجموع المحجوز وتحت الفحص (on_hand=%, delta=%, reserved=%, quarantined=%).',
        v_before_on_hand, p_delta, v_reserved, v_quarantined
        using errcode = '23514';
    end if;

    if v_variants_has_updated_at then
      update public.variants
      set on_hand = v_new_on_hand,
          updated_at = now()
      where id = p_variant_id
      returning on_hand, reserved, quarantined, available
      into v_on_hand, v_reserved, v_quarantined, v_available;
    else
      update public.variants
      set on_hand = v_new_on_hand
      where id = p_variant_id
      returning on_hand, reserved, quarantined, available
      into v_on_hand, v_reserved, v_quarantined, v_available;
    end if;
  else
    if v_products_has_enable_variants then
      execute
        'select id, slug::text, coalesce(enable_variants, false), coalesce(on_hand, 0), coalesce(reserved, 0), coalesce(quarantined, 0)
         from public.products
         where id = $1
         for update'
      into v_product_id, v_slug, v_enable_variants, v_before_on_hand, v_reserved, v_quarantined
      using p_product_id;
    else
      execute
        'select id, slug::text, false, coalesce(on_hand, 0), coalesce(reserved, 0), coalesce(quarantined, 0)
         from public.products
         where id = $1
         for update'
      into v_product_id, v_slug, v_enable_variants, v_before_on_hand, v_reserved, v_quarantined
      using p_product_id;
    end if;

    get diagnostics v_row_count = row_count;
    if v_row_count = 0 then
      raise exception 'المنتج #% غير موجود.', p_product_id using errcode = 'P0002';
    end if;

    if v_enable_variants then
      raise exception 'المنتج #% يعتمد على مقاسات/متغيرات (enable_variants = true) — يجب تحديد p_variant_id.', p_product_id
        using errcode = '22023';
    end if;

    v_new_on_hand := v_before_on_hand + p_delta;
    if v_new_on_hand < 0 or v_new_on_hand < (v_reserved + v_quarantined) then
      raise exception 'لا يمكن خفض المخزون الفعلي (on_hand) تحت مجموع المحجوز وتحت الفحص (on_hand=%, delta=%, reserved=%, quarantined=%).',
        v_before_on_hand, p_delta, v_reserved, v_quarantined
        using errcode = '23514';
    end if;

    if v_products_has_updated_at then
      update public.products
      set on_hand = v_new_on_hand,
          updated_at = now()
      where id = p_product_id
      returning on_hand, reserved, quarantined, available
      into v_on_hand, v_reserved, v_quarantined, v_available;
    else
      update public.products
      set on_hand = v_new_on_hand
      where id = p_product_id
      returning on_hand, reserved, quarantined, available
      into v_on_hand, v_reserved, v_quarantined, v_available;
    end if;
  end if;

  -- 3) Append movement row to immutable inventory_movements ledger
  v_movement_type := case when p_delta > 0 then 'arrival' else 'adjustment' end;

  if v_inv_reg is not null then
    select a.attname, format_type(a.atttypid, a.atttypmod), a.atttypid
    into v_type_col, v_type_sql, v_type_oid
    from pg_attribute a
    where a.attrelid = v_inv_reg
      and a.attnum > 0
      and not a.attisdropped
      and a.attname in ('movement_type', 'type', 'event_type', 'kind')
    order by array_position(array['movement_type', 'type', 'event_type', 'kind'], a.attname::text)
    limit 1;

    -- Resolve movement_type against live Postgres ENUM labels when applicable
    if v_type_oid is not null and exists (select 1 from pg_enum e where e.enumtypid = v_type_oid) then
      v_type_candidates := case
        when p_delta > 0 then array['arrival', 'restock', 'stock_in', 'purchase', 'adjustment', 'manual_adjustment']
        else array['adjustment', 'manual_adjustment', 'deduction', 'shrinkage', 'write_off']
      end;
      v_movement_type := null;
      foreach v_candidate in array v_type_candidates loop
        if exists (
          select 1 from pg_enum e where e.enumtypid = v_type_oid and e.enumlabel = v_candidate
        ) then
          v_movement_type := v_candidate;
          exit;
        end if;
      end loop;

      if v_movement_type is null then
        select string_agg(e.enumlabel, ', ' order by e.enumsortorder)
        into v_valid_enum_labels
        from pg_enum e
        where e.enumtypid = v_type_oid;
        raise exception 'تعذّر مطابقة نوع حركة المخزون مع قيم Enum في inventory_movements (%).',
          coalesce(v_valid_enum_labels, '')
          using errcode = '22023';
      end if;
    end if;

    select a.attname into v_delta_col
    from pg_attribute a
    where a.attrelid = v_inv_reg and a.attnum > 0 and not a.attisdropped
      and a.attname in ('quantity_delta', 'delta', 'qty_delta', 'quantity', 'change_qty')
    order by array_position(array['quantity_delta', 'delta', 'qty_delta', 'quantity', 'change_qty'], a.attname::text)
    limit 1;

    select a.attname into v_reason_col
    from pg_attribute a
    where a.attrelid = v_inv_reg and a.attnum > 0 and not a.attisdropped
      and a.atttypid in ('text'::regtype, 'varchar'::regtype, 'bpchar'::regtype)
      and a.attname in ('reason', 'notes', 'note', 'description')
    order by array_position(array['reason', 'notes', 'note', 'description'], a.attname::text)
    limit 1;

    select a.attname into v_before_col
    from pg_attribute a
    where a.attrelid = v_inv_reg and a.attnum > 0 and not a.attisdropped
      and a.attname in ('before_on_hand', 'on_hand_before', 'previous_on_hand', 'quantity_before')
    order by array_position(
      array['before_on_hand', 'on_hand_before', 'previous_on_hand', 'quantity_before'],
      a.attname::text
    )
    limit 1;

    select a.attname into v_after_col
    from pg_attribute a
    where a.attrelid = v_inv_reg and a.attnum > 0 and not a.attisdropped
      and a.attname in ('after_on_hand', 'on_hand_after', 'new_on_hand', 'quantity_after')
    order by array_position(
      array['after_on_hand', 'on_hand_after', 'new_on_hand', 'quantity_after'],
      a.attname::text
    )
    limit 1;

    -- Only populate actor/source column if it is text-compatible (or enum accepting ops_dashboard/admin/system)
    select a.attname, a.atttypid into v_actor_col, v_actor_oid
    from pg_attribute a
    where a.attrelid = v_inv_reg and a.attnum > 0 and not a.attisdropped
      and a.attname in ('actor', 'source', 'performed_by')
    order by array_position(array['actor', 'source', 'performed_by'], a.attname::text)
    limit 1;

    if v_actor_col is not null then
      if v_actor_oid in ('text'::regtype, 'varchar'::regtype, 'bpchar'::regtype) then
        v_actor_val := quote_literal('ops_dashboard');
      elsif exists (select 1 from pg_enum e where e.enumtypid = v_actor_oid) then
        v_actor_val := null;
        foreach v_candidate in array array['ops_dashboard', 'dashboard', 'admin', 'system'] loop
          if exists (
            select 1 from pg_enum e where e.enumtypid = v_actor_oid and e.enumlabel = v_candidate
          ) then
            v_actor_val := format('%L::%s', v_candidate, format_type(v_actor_oid, -1));
            exit;
          end if;
        end loop;
        if v_actor_val is null then
          v_actor_col := null;
        end if;
      else
        -- Skip non-text FK columns (e.g. integer/uuid user_id)
        v_actor_col := null;
      end if;
    end if;

    select exists (
      select 1 from pg_attribute where attrelid = v_inv_reg and attnum > 0 and not attisdropped and attname = 'product_id'
    ) into v_has_product_id;

    select exists (
      select 1 from pg_attribute where attrelid = v_inv_reg and attnum > 0 and not attisdropped and attname = 'variant_id'
    ) into v_has_variant_id;

    if v_has_product_id then
      v_cols := array_append(v_cols, 'product_id');
      v_vals := array_append(v_vals, coalesce(v_product_id::text, 'NULL'));
    end if;

    if v_has_variant_id then
      v_cols := array_append(v_cols, 'variant_id');
      v_vals := array_append(v_vals, coalesce(p_variant_id::text, 'NULL'));
    end if;

    if v_type_col is not null then
      v_cols := array_append(v_cols, quote_ident(v_type_col));
      v_vals := array_append(v_vals, format('%L::%s', v_movement_type, v_type_sql));
    end if;

    if v_delta_col is not null then
      v_cols := array_append(v_cols, quote_ident(v_delta_col));
      v_vals := array_append(v_vals, p_delta::text);
    end if;

    if v_reason_col is not null then
      v_cols := array_append(v_cols, quote_ident(v_reason_col));
      v_vals := array_append(v_vals, format('%L', v_reason));
    end if;

    if v_has_idempotency_key then
      v_cols := array_append(v_cols, 'idempotency_key');
      v_vals := array_append(v_vals, format('%L', v_key));
    end if;

    if v_before_col is not null then
      v_cols := array_append(v_cols, quote_ident(v_before_col));
      v_vals := array_append(v_vals, v_before_on_hand::text);
    end if;

    if v_after_col is not null then
      v_cols := array_append(v_cols, quote_ident(v_after_col));
      v_vals := array_append(v_vals, v_on_hand::text);
    end if;

    if v_actor_col is not null and v_actor_val is not null then
      v_cols := array_append(v_cols, quote_ident(v_actor_col));
      v_vals := array_append(v_vals, v_actor_val);
    end if;

    if array_length(v_cols, 1) > 0 then
      v_insert_sql := format(
        'insert into public.inventory_movements (%s) values (%s) returning id::text',
        array_to_string(v_cols, ', '),
        array_to_string(v_vals, ', ')
      );
      execute v_insert_sql into v_movement_id;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'already_applied', false,
    'movement_id', v_movement_id,
    'movement_type', v_movement_type,
    'product_id', v_product_id,
    'variant_id', p_variant_id,
    'slug', v_slug,
    'delta', p_delta,
    'before_on_hand', v_before_on_hand,
    'on_hand', v_on_hand,
    'reserved', v_reserved,
    'quarantined', v_quarantined,
    'available', v_available,
    'idempotency_key', v_key
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) Atomic Order Operational & Fulfillment Status Update RPC
--    - Introspects `public.orders` for `status` (Payload CMS 3.88) vs `order_status`
--    - Dynamically validates against live `pg_enum` labels
--    - Blocks direct SQL cancellation when active `inventory_reservations` exist
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.ops_update_order_ops_status(
  p_order_id integer,
  p_order_status text,
  p_fulfillment_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_status text := nullif(lower(btrim(coalesce(p_order_status, ''))), '');
  v_fulfillment_status text := nullif(lower(btrim(coalesce(p_fulfillment_status, ''))), '');
  v_orders_reg regclass := to_regclass('public.orders');
  v_res_reg regclass := to_regclass('public.inventory_reservations');

  v_order_status_col text;
  v_order_status_type text;
  v_order_status_oid oid;
  v_fulfillment_col text;
  v_fulfillment_type text;
  v_fulfillment_oid oid;
  v_has_updated_at boolean := false;
  v_valid_enum_labels text;

  v_res_order_col text;
  v_res_status_col text;
  v_active_res_count integer := 0;

  v_sets text[] := array[]::text[];
  v_ret_order_expr text;
  v_ret_fulfill_expr text;
  v_ret_updated_expr text;
  v_out_order_status text;
  v_out_fulfillment_status text;
  v_updated_at timestamptz;
begin
  if p_order_id is null or p_order_id <= 0 then
    raise exception 'رقم الطلب (p_order_id) غير صالح.' using errcode = '22023';
  end if;

  if v_order_status is null and v_fulfillment_status is null then
    raise exception 'يرجى تحديد حالة الطلب أو حالة التنفيذ.' using errcode = '22023';
  end if;

  if v_orders_reg is null then
    raise exception 'Table public.orders does not exist' using errcode = '42P01';
  end if;

  -- Introspect `public.orders` status column (prefer Payload's `status`, fallback `order_status`)
  select a.attname, format_type(a.atttypid, a.atttypmod), a.atttypid
  into v_order_status_col, v_order_status_type, v_order_status_oid
  from pg_attribute a
  where a.attrelid = v_orders_reg
    and a.attnum > 0
    and not a.attisdropped
    and a.attname in ('status', 'order_status')
  order by array_position(array['status', 'order_status'], a.attname::text)
  limit 1;

  select a.attname, format_type(a.atttypid, a.atttypmod), a.atttypid
  into v_fulfillment_col, v_fulfillment_type, v_fulfillment_oid
  from pg_attribute a
  where a.attrelid = v_orders_reg
    and a.attnum > 0
    and not a.attisdropped
    and a.attname = 'fulfillment_status'
  limit 1;

  select exists (
    select 1 from pg_attribute
    where attrelid = v_orders_reg and attnum > 0 and not attisdropped and attname = 'updated_at'
  ) into v_has_updated_at;

  -- Validate order status against allowlist + live pg_enum labels (when column is ENUM)
  if v_order_status is not null then
    if v_order_status_col is null then
      raise exception 'عمود حالة الطلب (status / order_status) غير موجود في جدول public.orders.'
        using errcode = '42703';
    end if;

    if not (
      v_order_status = any(array[
        'pending_confirmation',
        'confirmed',
        'processing',
        'delivered',
        'completed',
        'cancelled',
        'exception'
      ])
    ) then
      raise exception 'حالة الطلب غير صالحة: %', v_order_status using errcode = '22023';
    end if;

    if exists (select 1 from pg_enum e where e.enumtypid = v_order_status_oid) then
      if not exists (
        select 1 from pg_enum e where e.enumtypid = v_order_status_oid and e.enumlabel = v_order_status
      ) then
        select string_agg(e.enumlabel, ', ' order by e.enumsortorder)
        into v_valid_enum_labels
        from pg_enum e
        where e.enumtypid = v_order_status_oid;

        raise exception 'حالة الطلب "%" غير مدعومة في جدول orders. القيم المسموحة: %',
          v_order_status, coalesce(v_valid_enum_labels, '')
          using errcode = '22023';
      end if;
    end if;
  end if;

  -- Validate fulfillment_status against allowlist + live pg_enum labels (when column is ENUM)
  if v_fulfillment_status is not null then
    if v_fulfillment_col is null then
      raise exception 'عمود حالة التنفيذ (fulfillment_status) غير موجود في جدول public.orders.'
        using errcode = '42703';
    end if;

    if not (
      v_fulfillment_status = any(array[
        'unfulfilled',
        'preparing',
        'shipped',
        'delivered',
        'returned',
        'cancelled'
      ])
    ) then
      raise exception 'حالة التنفيذ غير صالحة: %', v_fulfillment_status using errcode = '22023';
    end if;

    if exists (select 1 from pg_enum e where e.enumtypid = v_fulfillment_oid) then
      if not exists (
        select 1 from pg_enum e where e.enumtypid = v_fulfillment_oid and e.enumlabel = v_fulfillment_status
      ) then
        select string_agg(e.enumlabel, ', ' order by e.enumsortorder)
        into v_valid_enum_labels
        from pg_enum e
        where e.enumtypid = v_fulfillment_oid;

        raise exception 'حالة التنفيذ "%" غير مدعومة في جدول orders. القيم المسموحة: %',
          v_fulfillment_status, coalesce(v_valid_enum_labels, '')
          using errcode = '22023';
      end if;
    end if;
  end if;

  -- Lock order row FOR UPDATE before mutating
  perform 1 from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'الطلب #% غير موجود.', p_order_id using errcode = 'P0002';
  end if;

  -- Quad-state inventory protection on direct SQL cancellation:
  -- Never allow direct cancellation while active inventory_reservations exist for this order,
  -- otherwise `reserved` stays orphaned and `available` becomes permanently understated.
  if (v_order_status = 'cancelled' or v_fulfillment_status = 'cancelled') and v_res_reg is not null then
    select a.attname into v_res_order_col
    from pg_attribute a
    where a.attrelid = v_res_reg
      and a.attnum > 0
      and not a.attisdropped
      and a.attname in ('order_id', 'order')
    order by array_position(array['order_id', 'order'], a.attname::text)
    limit 1;

    select a.attname into v_res_status_col
    from pg_attribute a
    where a.attrelid = v_res_reg
      and a.attnum > 0
      and not a.attisdropped
      and a.attname in ('status', 'reservation_status')
    order by array_position(array['status', 'reservation_status'], a.attname::text)
    limit 1;

    if v_res_order_col is not null and v_res_status_col is not null then
      execute format(
        'select 1 from public.inventory_reservations where %I = $1 and lower(%I::text) in (''active'', ''reserved'', ''held'') for update',
        v_res_order_col,
        v_res_status_col
      ) using p_order_id;
      get diagnostics v_active_res_count = row_count;
    elsif v_res_order_col is not null then
      execute format(
        'select 1 from public.inventory_reservations where %I = $1 for update',
        v_res_order_col
      ) using p_order_id;
      get diagnostics v_active_res_count = row_count;
    end if;

    if v_active_res_count > 0 then
      raise exception
        'لا يمكن إلغاء الطلب #% مباشرة من غرفة العمليات لوجود % حجز مخزون نشط (inventory_reservations). يرجى تنفيذ الإلغاء من لوحة Ace Gear Store (/admin) لتحرير المخزون المحجوز بأمان ومنع تعليق القطع.',
        p_order_id,
        v_active_res_count
        using errcode = '23514';
    end if;
  end if;

  if v_order_status is not null then
    v_sets := array_append(
      v_sets,
      format('%I = %L::%s', v_order_status_col, v_order_status, coalesce(v_order_status_type, 'text'))
    );
  end if;

  if v_fulfillment_status is not null then
    v_sets := array_append(
      v_sets,
      format('%I = %L::%s', v_fulfillment_col, v_fulfillment_status, coalesce(v_fulfillment_type, 'text'))
    );
  end if;

  if v_has_updated_at then
    v_sets := array_append(v_sets, 'updated_at = now()');
  end if;

  v_ret_order_expr := case
    when v_order_status_col is not null then format('%I::text', v_order_status_col)
    else 'null::text'
  end;
  v_ret_fulfill_expr := case
    when v_fulfillment_col is not null then format('%I::text', v_fulfillment_col)
    else 'null::text'
  end;
  v_ret_updated_expr := case
    when v_has_updated_at then 'updated_at'
    else 'now()'
  end;

  execute format(
    'update public.orders set %s where id = $1 returning %s, %s, %s',
    array_to_string(v_sets, ', '),
    v_ret_order_expr,
    v_ret_fulfill_expr,
    v_ret_updated_expr
  )
  into v_out_order_status, v_out_fulfillment_status, v_updated_at
  using p_order_id;

  return jsonb_build_object(
    'ok', true,
    'order_id', p_order_id,
    'status_column', v_order_status_col,
    'order_status', v_out_order_status,
    'fulfillment_status', v_out_fulfillment_status,
    'updated_at', v_updated_at
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) Safe C2B Sell Requests / Return Requests Status Transition RPC
--    - Aligned with exact `ace-gear-store` Payload CMS 3.88 state machines
--    - Dynamically validates against live `pg_enum` labels when column is ENUM
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.ops_update_request_status(
  p_table text,
  p_id integer,
  p_status text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_table text := lower(btrim(coalesce(p_table, '')));
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_reg regclass;
  v_row_count integer := 0;
  v_status_type text;
  v_status_oid oid;
  v_valid_enum_labels text;
  v_notes_col text;
  v_has_updated_at boolean := false;
  v_sets text[] := array[]::text[];
  v_out_status text;
  v_notes_updated boolean := false;
begin
  -- Strict table allowlist
  if v_table not in ('sell_requests', 'return_requests') then
    raise exception 'الجدول "%" غير مسموح به.', p_table using errcode = '22023';
  end if;

  if p_id is null or p_id <= 0 then
    raise exception 'معرّف الطلب (p_id) غير صالح.' using errcode = '22023';
  end if;

  if v_status = '' then
    raise exception 'الحالة الجديدة (p_status) مطلوبة.' using errcode = '22023';
  end if;

  if v_table = 'sell_requests' and not (
    v_status = any(array[
      'submitted',
      'under_review',
      'offer_sent',
      'accepted',
      'item_received',
      'inspected',
      'ownership_transferred',
      'payout_pending',
      'completed',
      'rejected',
      'cancelled'
    ])
  ) then
    raise exception 'حالة طلب البيع (sell_requests) غير صالحة: %', v_status using errcode = '22023';
  end if;

  if v_table = 'return_requests' and not (
    v_status = any(array[
      'requested',
      'pending',
      'under_review',
      'approved',
      'item_received',
      'inspected',
      'refunded',
      'completed',
      'rejected',
      'cancelled'
    ])
  ) then
    raise exception 'حالة طلب الاسترجاع (return_requests) غير صالحة: %', v_status using errcode = '22023';
  end if;

  v_reg := to_regclass('public.' || v_table);
  if v_reg is null then
    raise exception 'Table public.% does not exist', v_table using errcode = '42P01';
  end if;

  select format_type(a.atttypid, a.atttypmod), a.atttypid
  into v_status_type, v_status_oid
  from pg_attribute a
  where a.attrelid = v_reg and a.attname = 'status' and a.attnum > 0 and not a.attisdropped
  limit 1;

  if v_status_oid is null then
    raise exception 'عمود status غير موجود في جدول public.%', v_table using errcode = '42703';
  end if;

  -- Validate dynamically against live Postgres ENUM labels when column is ENUM
  if exists (select 1 from pg_enum e where e.enumtypid = v_status_oid) then
    if not exists (
      select 1 from pg_enum e where e.enumtypid = v_status_oid and e.enumlabel = v_status
    ) then
      select string_agg(e.enumlabel, ', ' order by e.enumsortorder)
      into v_valid_enum_labels
      from pg_enum e
      where e.enumtypid = v_status_oid;

      raise exception 'الحالة "%" غير مدعومة في جدول %. القيم المسموحة: %',
        v_status, v_table, coalesce(v_valid_enum_labels, '')
        using errcode = '22023';
    end if;
  end if;

  -- Lock target record FOR UPDATE (use GET DIAGNOSTICS ROW_COUNT; EXECUTE does not update FOUND)
  execute format('select 1 from public.%I where id = $1 for update', v_table) using p_id;
  get diagnostics v_row_count = row_count;
  if v_row_count = 0 then
    raise exception 'السجل #% غير موجود في جدول %.', p_id, v_table using errcode = 'P0002';
  end if;

  v_sets := array_append(
    v_sets,
    format('status = %L::%s', v_status, coalesce(v_status_type, 'text'))
  );

  if v_notes is not null then
    select a.attname into v_notes_col
    from pg_attribute a
    where a.attrelid = v_reg and a.attnum > 0 and not a.attisdropped
      and a.atttypid in ('text'::regtype, 'varchar'::regtype, 'bpchar'::regtype)
      and a.attname in ('admin_notes', 'internal_notes', 'review_notes', 'resolution_notes', 'notes', 'note')
    order by array_position(
      array['admin_notes', 'internal_notes', 'review_notes', 'resolution_notes', 'notes', 'note'],
      a.attname::text
    )
    limit 1;

    if v_notes_col is not null then
      v_sets := array_append(v_sets, format('%I = %L', v_notes_col, v_notes));
      v_notes_updated := true;
    end if;
  end if;

  select exists (
    select 1 from pg_attribute where attrelid = v_reg and attnum > 0 and not attisdropped and attname = 'updated_at'
  ) into v_has_updated_at;

  if v_has_updated_at then
    v_sets := array_append(v_sets, 'updated_at = now()');
  end if;

  execute format(
    'update public.%I set %s where id = $1 returning status::text',
    v_table,
    array_to_string(v_sets, ', ')
  )
  into v_out_status
  using p_id;

  return jsonb_build_object(
    'ok', true,
    'table', v_table,
    'id', p_id,
    'status', v_out_status,
    'notes_updated', v_notes_updated,
    'updated_at', now()
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) Strict Execution Permissions (service_role ONLY) & PostgREST Schema Reload
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on function public.ops_adjust_stock_atomic(integer, integer, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.ops_adjust_stock_atomic(integer, integer, integer, text, text)
  to service_role;

revoke all on function public.ops_update_order_ops_status(integer, text, text)
  from public, anon, authenticated;
grant execute on function public.ops_update_order_ops_status(integer, text, text)
  to service_role;

revoke all on function public.ops_update_request_status(text, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.ops_update_request_status(text, integer, text, text)
  to service_role;

notify pgrst, 'reload schema';
