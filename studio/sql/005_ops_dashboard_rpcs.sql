-- AI Commerce OS — 005: Shared Atomic Ops RPCs for Unified Dashboard
-- Run once in Supabase SQL Editor (idempotent — safe to re-run).
--
-- Invariants respected:
--   1. Quad-state inventory (on_hand, reserved, quarantined, available GENERATED STORED):
--      NEVER writes directly to `available`; enforces on_hand + delta >= reserved + quarantined.
--   2. Append-only ledger (`inventory_movements`):
--      NEVER updates or deletes rows; checks `idempotency_key` before applying and only INSERTs.
--   3. Enum/Text compatibility:
--      Introspects target column types from pg_attribute so updates/inserts succeed cleanly
--      whether Payload CMS 3 created Postgres ENUM types (`enum_*`) or plain text columns.
--   4. Security Definer Hardening (AGENTS.md §3.2):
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
  v_product_id integer;
  v_slug text;
  v_enable_variants boolean;
  v_before_on_hand integer;
  v_new_on_hand integer;
  v_on_hand integer;
  v_reserved integer;
  v_quarantined integer;
  v_available integer;
  v_movement_type text;
  v_movement_id text;

  v_inv_reg regclass := to_regclass('public.inventory_movements');
  v_type_col text;
  v_type_sql text;
  v_type_oid oid;
  v_delta_col text;
  v_reason_col text;
  v_before_col text;
  v_after_col text;
  v_actor_col text;
  v_has_product_id boolean := false;
  v_has_variant_id boolean := false;
  v_has_idempotency_key boolean := false;
  v_cols text[] := array[]::text[];
  v_vals text[] := array[]::text[];
  v_insert_sql text;
begin
  if v_key = '' then
    raise exception 'p_idempotency_key is required' using errcode = '22023';
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'p_delta must be a non-zero integer' using errcode = '22023';
  end if;

  if p_product_id is null and p_variant_id is null then
    raise exception 'Either p_product_id or p_variant_id must be provided' using errcode = '22023';
  end if;

  v_reason := coalesce(
    nullif(btrim(coalesce(p_reason, '')), ''),
    case when p_delta > 0 then 'dashboard_stock_arrival' else 'dashboard_stock_adjustment' end
  );

  -- Serialize concurrent requests sharing the same idempotency_key
  perform pg_advisory_xact_lock(hashtext('ops_adjust_stock:' || v_key));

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
      execute format(
        'select id::text from public.inventory_movements where idempotency_key = %L limit 1',
        v_key
      ) into v_existing_movement_id;

      if v_existing_movement_id is not null then
        if p_variant_id is not null then
          select v.product_id, p.slug, v.on_hand, v.reserved, v.quarantined, v.available
          into v_product_id, v_slug, v_on_hand, v_reserved, v_quarantined, v_available
          from public.variants v
          left join public.products p on p.id = v.product_id
          where v.id = p_variant_id;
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
    select product_id, coalesce(on_hand, 0), coalesce(reserved, 0), coalesce(quarantined, 0)
    into v_product_id, v_before_on_hand, v_reserved, v_quarantined
    from public.variants
    where id = p_variant_id
    for update;

    if not found then
      raise exception 'Variant % not found', p_variant_id using errcode = 'P0002';
    end if;

    if p_product_id is not null and v_product_id <> p_product_id then
      raise exception 'Variant % does not belong to product %', p_variant_id, p_product_id
        using errcode = '22023';
    end if;

    select slug into v_slug from public.products where id = v_product_id;

    v_new_on_hand := v_before_on_hand + p_delta;
    if v_new_on_hand < 0 or v_new_on_hand < (v_reserved + v_quarantined) then
      raise exception 'Cannot reduce on_hand below reserved + quarantined (on_hand=%, delta=%, reserved=%, quarantined=%)',
        v_before_on_hand, p_delta, v_reserved, v_quarantined
        using errcode = '23514';
    end if;

    update public.variants
    set on_hand = v_new_on_hand,
        updated_at = now()
    where id = p_variant_id
    returning on_hand, reserved, quarantined, available
    into v_on_hand, v_reserved, v_quarantined, v_available;
  else
    select id, slug, coalesce(enable_variants, false), coalesce(on_hand, 0), coalesce(reserved, 0), coalesce(quarantined, 0)
    into v_product_id, v_slug, v_enable_variants, v_before_on_hand, v_reserved, v_quarantined
    from public.products
    where id = p_product_id
    for update;

    if not found then
      raise exception 'Product % not found', p_product_id using errcode = 'P0002';
    end if;

    if v_enable_variants then
      raise exception 'Product % has enable_variants = true; specify p_variant_id to adjust stock', p_product_id
        using errcode = '22023';
    end if;

    v_new_on_hand := v_before_on_hand + p_delta;
    if v_new_on_hand < 0 or v_new_on_hand < (v_reserved + v_quarantined) then
      raise exception 'Cannot reduce on_hand below reserved + quarantined (on_hand=%, delta=%, reserved=%, quarantined=%)',
        v_before_on_hand, p_delta, v_reserved, v_quarantined
        using errcode = '23514';
    end if;

    update public.products
    set on_hand = v_new_on_hand,
        updated_at = now()
    where id = p_product_id
    returning on_hand, reserved, quarantined, available
    into v_on_hand, v_reserved, v_quarantined, v_available;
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

    -- If movement type column is a Postgres ENUM and 'arrival' is not in it, fall back to 'adjustment'
    if v_type_oid is not null and exists (select 1 from pg_enum e where e.enumtypid = v_type_oid) then
      if not exists (
        select 1 from pg_enum e where e.enumtypid = v_type_oid and e.enumlabel = v_movement_type
      ) then
        if exists (
          select 1 from pg_enum e where e.enumtypid = v_type_oid and e.enumlabel = 'adjustment'
        ) then
          v_movement_type := 'adjustment';
        end if;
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
      and a.attname in ('reason', 'notes', 'note', 'description')
    order by array_position(array['reason', 'notes', 'note', 'description'], a.attname::text)
    limit 1;

    select a.attname into v_before_col
    from pg_attribute a
    where a.attrelid = v_inv_reg and a.attnum > 0 and not a.attisdropped
      and a.attname in ('before_on_hand', 'on_hand_before', 'previous_on_hand')
    order by array_position(array['before_on_hand', 'on_hand_before', 'previous_on_hand'], a.attname::text)
    limit 1;

    select a.attname into v_after_col
    from pg_attribute a
    where a.attrelid = v_inv_reg and a.attnum > 0 and not a.attisdropped
      and a.attname in ('after_on_hand', 'on_hand_after', 'new_on_hand')
    order by array_position(array['after_on_hand', 'on_hand_after', 'new_on_hand'], a.attname::text)
    limit 1;

    select a.attname into v_actor_col
    from pg_attribute a
    where a.attrelid = v_inv_reg and a.attnum > 0 and not a.attisdropped
      and a.attname in ('actor', 'source', 'performed_by')
    order by array_position(array['actor', 'source', 'performed_by'], a.attname::text)
    limit 1;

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

    if v_actor_col is not null then
      v_cols := array_append(v_cols, quote_ident(v_actor_col));
      v_vals := array_append(v_vals, quote_literal('ops_dashboard'));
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
  v_orders_reg regclass := 'public.orders'::regclass;
  v_order_status_type text;
  v_fulfillment_status_type text;
  v_sets text[] := array[]::text[];
  v_out_order_status text;
  v_out_fulfillment_status text;
  v_updated_at timestamptz;
begin
  if p_order_id is null or p_order_id <= 0 then
    raise exception 'Valid p_order_id is required' using errcode = '22023';
  end if;

  if v_order_status is null and v_fulfillment_status is null then
    raise exception 'At least one of p_order_status or p_fulfillment_status must be provided'
      using errcode = '22023';
  end if;

  if v_order_status is not null and not (
    v_order_status = any(array[
      'pending_confirmation',
      'confirmed',
      'processing',
      'packed',
      'ready_to_ship',
      'shipped',
      'delivered',
      'completed',
      'cancelled',
      'refunded',
      'returned'
    ])
  ) then
    raise exception 'Invalid order_status: %', v_order_status using errcode = '22023';
  end if;

  if v_fulfillment_status is not null and not (
    v_fulfillment_status = any(array[
      'unfulfilled',
      'pending',
      'processing',
      'packing',
      'packed',
      'ready_to_ship',
      'shipped',
      'in_transit',
      'out_for_delivery',
      'delivered',
      'failed',
      'returned',
      'cancelled'
    ])
  ) then
    raise exception 'Invalid fulfillment_status: %', v_fulfillment_status using errcode = '22023';
  end if;

  -- Lock order row before mutating
  perform 1 from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order % not found', p_order_id using errcode = 'P0002';
  end if;

  if v_order_status is not null then
    select format_type(atttypid, atttypmod) into v_order_status_type
    from pg_attribute
    where attrelid = v_orders_reg and attname = 'order_status' and attnum > 0 and not attisdropped;

    v_sets := array_append(
      v_sets,
      format('order_status = %L::%s', v_order_status, coalesce(v_order_status_type, 'text'))
    );
  end if;

  if v_fulfillment_status is not null then
    select format_type(atttypid, atttypmod) into v_fulfillment_status_type
    from pg_attribute
    where attrelid = v_orders_reg and attname = 'fulfillment_status' and attnum > 0 and not attisdropped;

    v_sets := array_append(
      v_sets,
      format('fulfillment_status = %L::%s', v_fulfillment_status, coalesce(v_fulfillment_status_type, 'text'))
    );
  end if;

  v_sets := array_append(v_sets, 'updated_at = now()');

  execute format(
    'update public.orders set %s where id = %s returning order_status::text, fulfillment_status::text, updated_at',
    array_to_string(v_sets, ', '),
    p_order_id
  ) into v_out_order_status, v_out_fulfillment_status, v_updated_at;

  return jsonb_build_object(
    'ok', true,
    'order_id', p_order_id,
    'order_status', v_out_order_status,
    'fulfillment_status', v_out_fulfillment_status,
    'updated_at', v_updated_at
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) Safe C2B Sell Requests / Return Requests Status Transition RPC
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
  v_status_type text;
  v_notes_col text;
  v_has_updated_at boolean := false;
  v_sets text[] := array[]::text[];
  v_out_status text;
  v_notes_updated boolean := false;
begin
  -- Strict table allowlist
  if v_table not in ('sell_requests', 'return_requests') then
    raise exception 'Table "%" is not allowed', p_table using errcode = '22023';
  end if;

  if p_id is null or p_id <= 0 then
    raise exception 'Valid p_id is required' using errcode = '22023';
  end if;

  if v_status = '' then
    raise exception 'p_status is required' using errcode = '22023';
  end if;

  if v_table = 'sell_requests' and not (
    v_status = any(array[
      'pending',
      'new',
      'under_review',
      'reviewing',
      'quoted',
      'offer_sent',
      'approved',
      'accepted',
      'inspection_scheduled',
      'inspected',
      'completed',
      'paid',
      'rejected',
      'cancelled'
    ])
  ) then
    raise exception 'Invalid sell_requests status: %', v_status using errcode = '22023';
  end if;

  if v_table = 'return_requests' and not (
    v_status = any(array[
      'pending',
      'requested',
      'under_review',
      'reviewing',
      'approved',
      'pickup_scheduled',
      'received',
      'inspecting',
      'quarantined',
      'restocked',
      'refunded',
      'completed',
      'rejected',
      'cancelled'
    ])
  ) then
    raise exception 'Invalid return_requests status: %', v_status using errcode = '22023';
  end if;

  v_reg := to_regclass('public.' || v_table);
  if v_reg is null then
    raise exception 'Table public.% does not exist', v_table using errcode = '42P01';
  end if;

  -- Lock target record FOR UPDATE
  execute format('select 1 from public.%I where id = %s for update', v_table, p_id);
  if not found then
    raise exception 'Record % not found in %', p_id, v_table using errcode = 'P0002';
  end if;

  select format_type(atttypid, atttypmod) into v_status_type
  from pg_attribute
  where attrelid = v_reg and attname = 'status' and attnum > 0 and not attisdropped;

  v_sets := array_append(
    v_sets,
    format('status = %L::%s', v_status, coalesce(v_status_type, 'text'))
  );

  if v_notes is not null then
    select a.attname into v_notes_col
    from pg_attribute a
    where a.attrelid = v_reg and a.attnum > 0 and not a.attisdropped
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
    'update public.%I set %s where id = %s returning status::text',
    v_table,
    array_to_string(v_sets, ', '),
    p_id
  ) into v_out_status;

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
