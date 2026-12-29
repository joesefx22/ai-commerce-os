import {
  getBrandConfig,
  getBrandStoreUrl,
  listBrands,
  type BrandInventorySource,
} from "@/lib/brands/registry";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { getAceGearAdminUrl, getAceGearStoreOrigin } from "@/lib/integrations/store-revalidate";
import {
  runFullSystemStatus,
  runModelsRadar,
  type FullSystemStatusReport,
  type ModelsRadarReport,
} from "@/lib/ops/system-monitor";
import type { SocialMediaItem } from "@/lib/social/meta-publisher";

export interface DashboardBrandSummary {
  id: string;
  emoji: string;
  brandName: string;
  brandNameAr: string;
  domain: string;
  industry: string;
  inventorySource: BrandInventorySource;
  storeUrl: string;
  adminUrl: string;
  shippingRule: string;
  primaryHex: string;
  bgHex: string;
  textHex: string;
}

export interface DashboardSocialPost {
  id: string;
  clientId: string;
  postType: "reel" | "image" | "carousel" | "story";
  platforms: string[];
  contentPillar: string;
  title: string;
  caption: string;
  hashtags: string[];
  mediaItems: SocialMediaItem[];
  utmUrl: string | null;
  status: string;
  scheduledAt: string | null;
  publishedAt: string | null;
  metaFbPostId: string | null;
  metaIgMediaId: string | null;
  cloudinaryCleaned: boolean;
  errorLog: string | null;
  createdAt: string;
}

export interface DashboardSocialComment {
  id: string;
  clientId: string;
  platform: "facebook" | "instagram";
  metaCommentId: string;
  authorName: string;
  commentText: string;
  intent: string;
  publicReply: string | null;
  dmSent: boolean;
  isHidden: boolean;
  status: string;
  createdAt: string;
}

export interface DashboardOpsKpis {
  orders30d: number;
  netRevenue30dMinor: number;
  expenses30dMinor: number;
  pendingOrders: number;
  pendingInstapayOrders: number;
  pendingInstapayProofs: number;
  pendingSellRequests: number;
  pendingReturns: number;
  inventoryCostMinor: number;
  inventoryRetailMinor: number;
}

export interface DashboardOrderRow {
  id: number;
  customerName: string;
  customerPhone: string;
  orderStatus: string;
  fulfillmentStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  discountMinor: number;
  totalMinor: number;
  expectedAmountMinor: number;
  createdAt: string | null;
}

export interface DashboardInventoryRow {
  productId: number;
  variantId: number | null;
  titleAr: string;
  sku: string;
  label: string;
  slug: string | null;
  priceMinor: number;
  onHand: number;
  reserved: number;
  quarantined: number;
  available: number;
  isLowStock: boolean;
}

export interface DashboardInstapayProofRow {
  id: string;
  orderId: number | null;
  referenceId: string | null;
  amountMinor: number | null;
  status: string;
  customerName: string | null;
  receiptUrl: string | null;
  createdAt: string | null;
}

export interface DashboardRequestRow {
  id: number;
  table: "sell_requests" | "return_requests";
  status: string;
  customerName: string;
  customerPhone: string | null;
  title: string;
  subtitle: string | null;
  amountMinor: number | null;
  orderId: number | null;
  notes: string | null;
  createdAt: string | null;
}

export interface DashboardPendingApprovalRow {
  id: string;
  taskType: string;
  status: string;
  summary: string;
  orderId: number | null;
  amountMinor: number | null;
  referenceId: string | null;
  createdAt: string | null;
}

export interface DashboardAceOpsData {
  kpis: DashboardOpsKpis | null;
  recentOrders: DashboardOrderRow[];
  inventory: DashboardInventoryRow[];
  lowStockCount: number;
  outOfStockCount: number;
  instapayProofs: DashboardInstapayProofRow[];
  sellRequests: DashboardRequestRow[];
  returnRequests: DashboardRequestRow[];
  pendingApprovals: DashboardPendingApprovalRow[];
  warnings: string[];
}

export interface DashboardBrandProfileStatus {
  summaryAr: string;
  pillars: string[];
  audienceNotes: string[];
  storeUrl: string;
  metaConnected: boolean;
}

export interface DashboardHealthData {
  system: FullSystemStatusReport;
  models: ModelsRadarReport;
}

export interface DashboardOverviewPayload {
  generatedAt: string;
  cairoTimestamp: string;
  dbConnected: boolean;
  metaConnected: boolean;
  brand: DashboardBrandSummary;
  availableBrands: DashboardBrandSummary[];
  socialPosts: DashboardSocialPost[];
  socialComments: DashboardSocialComment[];
  commentIntentBreakdown: Record<string, number>;
  ops: DashboardAceOpsData | null;
  brandStatus: DashboardBrandProfileStatus | null;
  health: DashboardHealthData | null;
  warnings: string[];
}

function pickString(row: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === "string" && val.trim()) return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return null;
}

function pickNumber(row: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === "number" && Number.isFinite(val)) return val;
    if (typeof val === "string" && val.trim() !== "") {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function pickBoolean(row: Record<string, unknown>, keys: string[]): boolean {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === "boolean") return val;
  }
  return false;
}

function formatCairoNow(): string {
  return new Intl.DateTimeFormat("ar-EG", {
    timeZone: "Africa/Cairo",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());
}

function toBrandSummary(clientId: string): DashboardBrandSummary {
  const b = getBrandConfig(clientId);
  const storeUrl =
    b.id === "ace-gear" ? getAceGearStoreOrigin() || getBrandStoreUrl(b) : getBrandStoreUrl(b);
  const adminUrl = b.id === "ace-gear" ? getAceGearAdminUrl() : "";
  return {
    id: b.id,
    emoji: b.emoji,
    brandName: b.brandName,
    brandNameAr: b.brandNameAr,
    domain: b.domain,
    industry: b.industry,
    inventorySource: b.inventorySource,
    storeUrl,
    adminUrl,
    shippingRule: b.shippingRule,
    primaryHex: b.theme.primaryHex,
    bgHex: b.theme.bgHex,
    textHex: b.theme.textHex,
  };
}

export function isMissingRpcError(
  error: { code?: string; message?: string } | null | undefined,
  rpcName: string
): boolean {
  if (!error) return false;
  if (error.code === "42883" || error.code === "PGRST202") return true;
  return new RegExp(`${rpcName}|could not find the function|does not exist`, "i").test(
    error.message || ""
  );
}

async function safeSelectLatest(
  table: string,
  limit: number,
  filter?: { column: string; value: string }
): Promise<{ rows: Record<string, unknown>[]; error: string | null }> {
  const db = getSupabaseAdmin();
  if (!db) return { rows: [], error: "Supabase غير متصل" };

  let query = db.from(table).select("*");
  if (filter) {
    query = query.eq(filter.column, filter.value);
  }
  const res = await query.order("created_at", { ascending: false }).limit(limit);
  if (!res.error) {
    return { rows: (res.data || []) as Record<string, unknown>[], error: null };
  }

  // Fallback sort by id if table lacks created_at
  if (/created_at/i.test(res.error.message)) {
    let fallbackQuery = db.from(table).select("*");
    if (filter) {
      fallbackQuery = fallbackQuery.eq(filter.column, filter.value);
    }
    const fallback = await fallbackQuery.order("id", { ascending: false }).limit(limit);
    if (!fallback.error) {
      return { rows: (fallback.data || []) as Record<string, unknown>[], error: null };
    }
    return { rows: [], error: fallback.error.message };
  }

  return { rows: [], error: res.error.message };
}

function normalizeSocialPost(row: Record<string, unknown>): DashboardSocialPost {
  const mediaRaw = Array.isArray(row.media_items) ? row.media_items : [];
  const mediaItems: SocialMediaItem[] = mediaRaw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map(
      (item): SocialMediaItem => ({
        url: String(item.url || ""),
        public_id: String(item.public_id || ""),
        resource_type: item.resource_type === "video" ? "video" : "image",
      })
    )
    .filter((item) => Boolean(item.url));

  const postTypeRaw = String(row.post_type || "image");
  const postType: DashboardSocialPost["postType"] =
    postTypeRaw === "reel" || postTypeRaw === "carousel" || postTypeRaw === "story"
      ? postTypeRaw
      : "image";

  return {
    id: String(row.id || ""),
    clientId: String(row.client_id || "ace-gear"),
    postType,
    platforms: Array.isArray(row.platforms) ? row.platforms.map(String) : ["facebook", "instagram"],
    contentPillar: String(row.content_pillar || "product_spotlight"),
    title: pickString(row, ["title"]) || "منشور بدون عنوان",
    caption: String(row.caption || ""),
    hashtags: Array.isArray(row.hashtags) ? row.hashtags.map(String) : [],
    mediaItems,
    utmUrl: pickString(row, ["utm_url"]),
    status: String(row.status || "pending_approval"),
    scheduledAt: pickString(row, ["scheduled_at"]),
    publishedAt: pickString(row, ["published_at"]),
    metaFbPostId: pickString(row, ["meta_fb_post_id"]),
    metaIgMediaId: pickString(row, ["meta_ig_media_id"]),
    cloudinaryCleaned: Boolean(row.cloudinary_cleaned),
    errorLog: pickString(row, ["error_log"]),
    createdAt: String(row.created_at || ""),
  };
}

function normalizeSocialComment(row: Record<string, unknown>): DashboardSocialComment {
  return {
    id: String(row.id || ""),
    clientId: String(row.client_id || "ace-gear"),
    platform: row.platform === "instagram" ? "instagram" : "facebook",
    metaCommentId: String(row.meta_comment_id || ""),
    authorName: pickString(row, ["author_name"]) || "عميل",
    commentText: String(row.comment_text || ""),
    intent: String(row.intent || "other"),
    publicReply: pickString(row, ["public_reply"]),
    dmSent: Boolean(row.dm_sent),
    isHidden: Boolean(row.is_hidden),
    status: String(row.status || "pending"),
    createdAt: String(row.created_at || ""),
  };
}

function normalizeInstapayProof(row: Record<string, unknown>): DashboardInstapayProofRow {
  return {
    id: pickString(row, ["id"]) || "—",
    orderId: pickNumber(row, ["order_id", "order"]),
    referenceId: pickString(row, ["reference_id", "transaction_ref", "instapay_ref", "reference"]),
    amountMinor: pickNumber(row, ["amount_minor", "expected_amount_minor", "transfer_amount_minor"]),
    status: pickString(row, ["status", "review_status", "verification_status"]) || "pending",
    customerName: pickString(row, ["customer_name", "sender_name", "payer_name", "name"]),
    receiptUrl: pickString(row, ["receipt_url", "proof_url", "screenshot_url", "image_url"]),
    createdAt: pickString(row, ["created_at"]),
  };
}

function normalizeRequestRow(
  table: "sell_requests" | "return_requests",
  row: Record<string, unknown>
): DashboardRequestRow {
  const id = pickNumber(row, ["id"]) ?? 0;
  const title =
    table === "sell_requests"
      ? pickString(row, [
          "item_title",
          "product_name",
          "model_name",
          "racket_model",
          "title",
          "brand_model",
          "gear_description",
        ]) || `طلب بيع #${id}`
      : pickString(row, ["reason", "return_reason", "issue_type", "item_title", "title"]) ||
        `طلب استرجاع #${id}`;

  const subtitle =
    table === "sell_requests"
      ? pickString(row, ["condition", "condition_grade", "brand", "sport_type", "description"])
      : pickString(row, ["details", "description", "resolution_type", "condition_notes"]);

  return {
    id,
    table,
    status:
      pickString(row, ["status", "review_status"]) ||
      (table === "sell_requests" ? "submitted" : "requested"),
    customerName:
      pickString(row, ["customer_name", "seller_name", "full_name", "name"]) || "عميل",
    customerPhone: pickString(row, ["customer_phone", "seller_phone", "phone", "whatsapp"]),
    title,
    subtitle,
    amountMinor: pickNumber(row, [
      "asking_price_minor",
      "expected_price_minor",
      "offer_price_minor",
      "refund_amount_minor",
      "amount_minor",
    ]),
    orderId: pickNumber(row, ["order_id", "order"]),
    notes: pickString(row, [
      "admin_notes",
      "internal_notes",
      "review_notes",
      "resolution_notes",
      "notes",
      "note",
    ]),
    createdAt: pickString(row, ["created_at"]),
  };
}

function normalizePendingApproval(row: Record<string, unknown>): DashboardPendingApprovalRow {
  const payload =
    row.payload && typeof row.payload === "object"
      ? (row.payload as Record<string, unknown>)
      : {};
  const taskType = String(row.task_type || "unknown");
  const orderId = pickNumber(payload, ["order_id"]);
  const amountMinor = pickNumber(payload, ["amount_minor"]);
  const referenceId = pickString(payload, ["reference_id"]);
  const customerName = pickString(payload, ["customer_name"]);
  const proposedReply = pickString(payload, ["proposed_reply"]);

  let summary = taskType;
  if (taskType === "confirm_instapay") {
    summary = `اعتماد تحويل InstaPay للطلب #${orderId ?? "?"}${customerName ? ` (${customerName})` : ""}`;
  } else if (taskType === "send_customer_reply") {
    summary = `رد مقترح لـ ${customerName || "عميل"}: ${(proposedReply || "").slice(0, 90)}`;
  }

  return {
    id: String(row.id || ""),
    taskType,
    status: String(row.status || "pending"),
    summary,
    orderId,
    amountMinor,
    referenceId,
    createdAt: pickString(row, ["created_at"]),
  };
}

export async function loadDashboardOverview(
  clientId?: string | null,
  options?: { includeHealth?: boolean }
): Promise<DashboardOverviewPayload> {
  const brandConfig = getBrandConfig(clientId);
  const brand = toBrandSummary(brandConfig.id);
  const availableBrands = listBrands().map((b) => toBrandSummary(b.id));
  const db = getSupabaseAdmin();
  const warnings: string[] = [];

  const metaConnected = Boolean(
    (process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN || "").trim() &&
      ((process.env.META_PAGE_ID || "").trim() || (process.env.META_IG_ACCOUNT_ID || "").trim())
  );

  // Start optional On-Demand Infrastructure & AI Models Radar in parallel with DB reads
  const healthPromise: Promise<DashboardHealthData | null> = options?.includeHealth
    ? Promise.all([runFullSystemStatus(), runModelsRadar()]).then(([system, models]) => ({
        system,
        models,
      }))
    : Promise.resolve(null);

  if (!db) {
    warnings.push("مفاتيح Supabase غير مهيأة (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
    const health = await healthPromise;
    return {
      generatedAt: new Date().toISOString(),
      cairoTimestamp: formatCairoNow(),
      dbConnected: false,
      metaConnected,
      brand,
      availableBrands,
      socialPosts: [],
      socialComments: [],
      commentIntentBreakdown: {},
      ops: null,
      brandStatus:
        brandConfig.inventorySource === "brand_profile"
          ? {
              summaryAr: brandConfig.brandProfileCatalog?.summaryAr || brandConfig.trustProof,
              pillars: brandConfig.brandProfileCatalog?.pillars || [],
              audienceNotes: brandConfig.brandProfileCatalog?.audienceNotes || [],
              storeUrl: brand.storeUrl,
              metaConnected,
            }
          : null,
      health,
      warnings,
    };
  }

  // Strictly brand-filtered social queries (executed for EVERY brand)
  const socialPromise = Promise.all([
    db
      .from("social_posts")
      .select("*")
      .eq("client_id", brandConfig.id)
      .order("created_at", { ascending: false })
      .limit(24),
    db
      .from("social_comments")
      .select("*")
      .eq("client_id", brandConfig.id)
      .order("created_at", { ascending: false })
      .limit(60),
  ]);

  // ZERO DATA LEAKAGE: Ace Gear ops queries run ONLY when brand.inventorySource === "supabase_ops"
  const opsPromise: Promise<DashboardAceOpsData | null> =
    brandConfig.inventorySource === "supabase_ops"
      ? (async (): Promise<DashboardAceOpsData> => {
          const opsWarnings: string[] = [];
          const [
            dashRes,
            ordersRes,
            invRes,
            proofsRes,
            sellRes,
            returnsRes,
            approvalsRes,
          ] = await Promise.all([
            db.from("v_ops_dashboard").select("*").maybeSingle(),
            db.from("v_ops_recent_orders").select("*").limit(25),
            db.from("v_ops_inventory").select("*").order("available", { ascending: true }).limit(100),
            safeSelectLatest("instapay_proofs", 20),
            safeSelectLatest("sell_requests", 20),
            safeSelectLatest("return_requests", 20),
            safeSelectLatest("ops_pending_approvals", 20, { column: "status", value: "pending" }),
          ]);

          let kpis: DashboardOpsKpis | null = null;
          if (dashRes.error) {
            opsWarnings.push(`تعذّر قراءة v_ops_dashboard: ${dashRes.error.message}`);
          } else if (dashRes.data && typeof dashRes.data === "object") {
            const d = dashRes.data as Record<string, unknown>;
            kpis = {
              orders30d: pickNumber(d, ["orders_30d"]) ?? 0,
              netRevenue30dMinor: pickNumber(d, ["net_revenue_30d_minor"]) ?? 0,
              expenses30dMinor: pickNumber(d, ["expenses_30d_minor"]) ?? 0,
              pendingOrders: pickNumber(d, ["pending_orders"]) ?? 0,
              pendingInstapayOrders: pickNumber(d, ["pending_instapay_orders"]) ?? 0,
              pendingInstapayProofs: pickNumber(d, ["pending_instapay_proofs"]) ?? 0,
              pendingSellRequests: pickNumber(d, ["pending_sell_requests"]) ?? 0,
              pendingReturns: pickNumber(d, ["pending_returns"]) ?? 0,
              inventoryCostMinor: pickNumber(d, ["inventory_cost_minor"]) ?? 0,
              inventoryRetailMinor: pickNumber(d, ["inventory_retail_minor"]) ?? 0,
            };
          }

          if (ordersRes.error) {
            opsWarnings.push(`تعذّر قراءة v_ops_recent_orders: ${ordersRes.error.message}`);
          }
          const recentOrders: DashboardOrderRow[] = (
            (ordersRes.data || []) as Record<string, unknown>[]
          ).map((o) => ({
            id: pickNumber(o, ["id"]) ?? 0,
            customerName: pickString(o, ["customer_name"]) || "عميل",
            customerPhone: pickString(o, ["customer_phone"]) || "—",
            orderStatus: pickString(o, ["order_status", "status"]) || "pending_confirmation",
            fulfillmentStatus: pickString(o, ["fulfillment_status"]) || "unfulfilled",
            paymentMethod: pickString(o, ["payment_method"]) || "cod",
            paymentStatus: pickString(o, ["payment_status"]) || "pending",
            discountMinor: pickNumber(o, ["discount_minor"]) ?? 0,
            totalMinor: pickNumber(o, ["total_minor"]) ?? 0,
            expectedAmountMinor:
              pickNumber(o, ["expected_amount_minor", "total_minor"]) ?? 0,
            createdAt: pickString(o, ["created_at"]),
          }));

          if (invRes.error) {
            opsWarnings.push(`تعذّر قراءة v_ops_inventory: ${invRes.error.message}`);
          }
          const inventory: DashboardInventoryRow[] = (
            (invRes.data || []) as Record<string, unknown>[]
          ).map((i) => ({
            productId: pickNumber(i, ["product_id"]) ?? 0,
            variantId: pickNumber(i, ["variant_id"]),
            titleAr: pickString(i, ["title_ar"]) || "منتج",
            sku: pickString(i, ["sku"]) || "—",
            label: pickString(i, ["label"]) || "افتراضي",
            slug: pickString(i, ["slug", "product_slug"]),
            priceMinor: pickNumber(i, ["price_minor"]) ?? 0,
            onHand: pickNumber(i, ["on_hand"]) ?? 0,
            reserved: pickNumber(i, ["reserved"]) ?? 0,
            quarantined: pickNumber(i, ["quarantined"]) ?? 0,
            available: pickNumber(i, ["available"]) ?? 0,
            isLowStock: pickBoolean(i, ["is_low_stock"]) || (pickNumber(i, ["available"]) ?? 0) <= 2,
          }));

          if (proofsRes.error) {
            opsWarnings.push(`ملاحظة instapay_proofs: ${proofsRes.error}`);
          }
          if (sellRes.error) {
            opsWarnings.push(`ملاحظة sell_requests: ${sellRes.error}`);
          }
          if (returnsRes.error) {
            opsWarnings.push(`ملاحظة return_requests: ${returnsRes.error}`);
          }
          if (approvalsRes.error) {
            opsWarnings.push(`ملاحظة ops_pending_approvals: ${approvalsRes.error}`);
          }

          return {
            kpis,
            recentOrders,
            inventory,
            lowStockCount: inventory.filter((i) => i.isLowStock && i.available > 0).length,
            outOfStockCount: inventory.filter((i) => i.available <= 0).length,
            instapayProofs: proofsRes.rows.map(normalizeInstapayProof),
            sellRequests: sellRes.rows.map((r) => normalizeRequestRow("sell_requests", r)),
            returnRequests: returnsRes.rows.map((r) => normalizeRequestRow("return_requests", r)),
            pendingApprovals: approvalsRes.rows.map(normalizePendingApproval),
            warnings: opsWarnings,
          };
        })()
      : Promise.resolve(null);

  const [[postsRes, commentsRes], ops, health] = await Promise.all([
    socialPromise,
    opsPromise,
    healthPromise,
  ]);

  if (postsRes.error) {
    warnings.push(`تعذّر قراءة social_posts: ${postsRes.error.message}`);
  }
  if (commentsRes.error) {
    warnings.push(`تعذّر قراءة social_comments: ${commentsRes.error.message}`);
  }

  const socialPosts = ((postsRes.data || []) as Record<string, unknown>[]).map(normalizeSocialPost);
  const socialComments = ((commentsRes.data || []) as Record<string, unknown>[]).map(
    normalizeSocialComment
  );

  const commentIntentBreakdown: Record<string, number> = {
    price_inquiry: 0,
    objection: 0,
    complaint: 0,
    product_question: 0,
    praise: 0,
    spam: 0,
    other: 0,
  };
  for (const comment of socialComments) {
    const key = Object.prototype.hasOwnProperty.call(commentIntentBreakdown, comment.intent)
      ? comment.intent
      : "other";
    commentIntentBreakdown[key] = (commentIntentBreakdown[key] || 0) + 1;
  }

  const brandStatus: DashboardBrandProfileStatus | null =
    brandConfig.inventorySource === "brand_profile"
      ? {
          summaryAr: brandConfig.brandProfileCatalog?.summaryAr || brandConfig.trustProof,
          pillars: brandConfig.brandProfileCatalog?.pillars || [],
          audienceNotes: brandConfig.brandProfileCatalog?.audienceNotes || [],
          storeUrl: brand.storeUrl,
          metaConnected,
        }
      : null;

  return {
    generatedAt: new Date().toISOString(),
    cairoTimestamp: formatCairoNow(),
    dbConnected: true,
    metaConnected,
    brand,
    availableBrands,
    socialPosts,
    socialComments,
    commentIntentBreakdown,
    ops,
    brandStatus,
    health,
    warnings,
  };
}
