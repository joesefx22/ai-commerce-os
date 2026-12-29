# AI Commerce OS — Authoritative Engineering & Agent Rules

> Governing architectural contract for all developers and AI coding agents working on `ai-commerce-os`.
> `README.md` is the system overview; this file is the **non-negotiable enforcement spec**.

---

## 1. Non-Negotiable System Invariants

### 1.1 `$0` Free-Tier Survival
- **Supabase (DB ONLY — `500 MB` DB / `1 GB` Storage / `5 GB` Egress, shared org-wide with live `Ace Gear Store`):**
  - **NEVER** store videos, reels, audio, or social media assets in Supabase Storage. Keep Supabase strictly for lightweight relational rows, ops telemetry, and atomic RPCs.
  - **ALWAYS** access Supabase through `getSupabaseAdmin()` in `apps/core-api/src/lib/db/supabase.ts`. **NEVER** write raw REST `fetch("${url}/rest/v1/...")` calls.
  - Always check `{ error }` on Supabase writes (`insert`, `update`, `upsert`, `rpc`) and handle failures explicitly.
- **Cloudinary (Temporary Media Staging — `25 Credits/month`):**
  - Use Cloudinary only for temporary social/Telegram media staging and branded card rendering.
  - Preserve automatic cleanup via `cleanupPostCloudinaryMedia()` on `published` and `cancelled` transitions—including any intermediate uploaded source assets (e.g., `/card` raw photo uploads and failed `/post` draft inserts).
  - **NEVER** delete shared templates under `studio-system/*`.
- **Vercel Hobby (`apps/core-api` — `maxDuration = 60`):**
  - All webhooks (`/api/webhooks/telegram`, `/api/webhooks/meta`, `/api/webhooks/monitoring`) **MUST** verify signatures/secrets, return `200 OK` immediately, and execute AI, media, or multi-step DB work inside Next.js `after()`. (Bank `/api/webhooks/payments` remains synchronous solely so Android `WorkManager` receives deterministic HTTP status codes.)
  - Every API route **MUST** declare `export const dynamic = "force-dynamic";` and `export const maxDuration = 60;`.
  - Every outbound `fetch()` **MUST** include `signal: AbortSignal.timeout(...)` bounded well below the 60s function limit.
  - **ZERO client-side polling (`setInterval`)** in `/dashboard` — all refreshes and infrastructure/AI radar checks are strictly on-demand.
- **GitHub Actions (`2,000` free minutes/month budget on private repos):**
  - Keep scheduled workflows consolidated (`social-and-ops-cron.yml` hourly + `growth-and-reports.yml` daily/weekly, ~795 billed min/month total).
  - Optional `ace-gear-store` maintenance (`POST ${STORE_ORIGIN}/api/schedules/maintenance` with `ACE_GEAR_CRON_SECRET`) piggybacks inside `social-and-ops-cron.yml` at zero extra billed minutes.
  - Reserve heavy compute (Remotion video rendering, CS eval suites) for `workflow_dispatch` or low-frequency schedules.

### 1.2 Deterministic Code First, Quad-State Inventory & Product Truth
- Inventory availability, order totals, InstaPay 4-layer verification (`verifyBankHmac` + allowed bank package + idempotency + balance reconciliation + `confirm_instapay_order_atomic`), shipping routing, and ad-budget math **MUST** execute in strict TypeScript/SQL—never rely on LLM arithmetic.
- **Quad-State Inventory Integrity (`005_ops_dashboard_rpcs.sql`):**
  - Never write directly to `available` (`GENERATED STORED`). Always mutate `on_hand` atomically via `ops_adjust_stock_atomic` (`on_hand + delta >= reserved + quarantined`) with append-only `inventory_movements` logging.
  - Never cancel an order directly via SQL while active `inventory_reservations` exist (`ops_update_order_ops_status` blocks direct cancellation when active reservations exist so stock is never orphaned).
  - After operational stock/order/InstaPay/request mutations, trigger non-blocking `revalidateAceGearStore()` (`POST /api/revalidate` with `REVALIDATE_SECRET`) so `ace-gear-store` ISR cache stays fresh.
- **Product Truth Policy:** Never invent prices, discounts, specs, variants, or scarcity claims. Ground all `ace-gear` outputs in live Supabase views (`v_ops_inventory`, `v_ops_catalog_rich`, `v_ops_dashboard`); strictly isolate `brand_profile` clients (`am-elixir`) from `ace-gear` ops data.
- **CS Agent Context Isolation:** Customer-service agents may ONLY access 4 tools: `search_products`, `create_order`, `track_order`, `escalate_to_human`. Financial reporting remains strictly read-only.

### 1.3 Deferred Integrations Protection
- Meta Graph API (publishing, Comment-to-DM, insights, Ad Library) and shipping couriers (`Bosta`, `J&T Express`) are intentionally wired in **dry-run-safe / ready mode** awaiting live credentials.
- **NEVER** delete, stub out, or break these routes, adapters, or webhooks.
- **PERMANENT GUARD:** Always preserve the `sim_` dry-run guard (`input.commentId.startsWith("sim_")`) in `apps/core-api/src/lib/social/meta-publisher.ts` so `/sim_comment` never calls Meta Graph API even after live Meta tokens are configured.

### 1.4 UTF-8 Egyptian Arabic Integrity
- All customer-facing copy, Telegram messages, dashboard UI labels, captions, and voice scripts use natural Egyptian Arabic (`ar-EG`) encoded in **UTF-8 without BOM**.
- **NEVER** corrupt Arabic strings or emojis. Do not mutate source files via PowerShell inline string quoting or ad-hoc `patch-*.mjs` regex scripts—use native UTF-8 file editors.
- Use `Africa/Cairo` timezone (`Intl.DateTimeFormat`, `lib/time.ts`) for scheduling and reporting; never hardcode `UTC+2` (Egypt observes DST `UTC+3` in summer).

---

## 2. Monorepo Boundaries & Folder Ownership

| Path | Ownership & Rules |
|---|---|
| `apps/core-api/` | Next.js 15 App Router backend + Unified RTL `/dashboard` deployed to Vercel (`pnpm` workspace member). Webhooks, crons, AI router, Brand Registry, social automation, monitoring, and `/api/dashboard/*`. Keep serverless-safe and fast. |
| `apps/video-engine/` | Remotion V3.5 (`1080x1920 @ 30fps`, React 18 — intentionally excluded from `pnpm-workspace.yaml` to isolate from Core API's React 19). Multi-brand fonts (`Cairo`/`Amiri`), zero hardcoded single-brand copy. Rendered on GitHub Actions via `studio-v3-render.yml`. |
| `apps/android-bank-listener/` | Minimal Kotlin Android app (`NotificationListenerService` + `WorkManager` + HMAC-SHA256). Never commit `.gradle/` caches or signing keys. |
| `packages/evals/` | Customer-service regression harness (`cs-scenarios.json`, `run-evals.mjs`). Runs against `/api/evals/cs` in `evalMode: true`. |
| `studio/clients/{client_id}/` | Multi-tenant brand source of truth (`brand-profile.json`, `pronunciation.json`) for `ace-gear`, `am-elixir`, and future clients. Mirrored in runtime `apps/core-api/src/lib/brands/registry.ts`. |
| `studio/sql/` | Canonical idempotent Supabase SQL migrations and RPC definitions (`001_social_automation.sql` through `005_ops_dashboard_rpcs.sql`). |
| `studio/benchmarks/` & `studio/skills/` | Data-driven video project manifests (`brief.json`, `script.vX.json`, `assets-manifest.json`) and Studio V3 markdown production specs. |
| `studio/tools/` | Active operational CLI tools only (`sync-telegram-commands.mjs`, `test-skill-router.mjs`, `meta-token-helper.mjs`, `sync-vercel-env.mjs`, `setup-social-studio.mjs`, smoke tests). Never leave one-off `patch-*.mjs` scripts in the repo. |
| `.github/workflows/` | Consolidated hourly ops/social cron (with optional `ACE_GEAR_CRON_SECRET` storefront maintenance), daily/weekly reports, Remotion V3.5 cloud render, CS evals, APK build. |
| `.agents/skills/` | Gitignored local IDE/Antigravity reference library (~62 skills). **NEVER** deployed to Vercel or imported directly at runtime. Distilled into 7 compact (`<= 400`-word) TS modules under `apps/core-api/src/lib/ai/skills/`. |

---

## 3. Supabase, Dashboard & RLS Security Rules

1. **Mandatory RLS on Every New Table in `public`:**
   ```sql
   alter table public.<table_name> enable row level security;
   revoke all on table public.<table_name> from public, anon, authenticated;
   grant all on table public.<table_name> to service_role;
   ```
   Add explicit `service_role`-only policies where required; never expose internal ops/social tables to `anon` or `authenticated`.
2. **Mandatory Security Definer Hardening on RPCs (`002`, `003`, `005`):**
   - Every `security definer` function **MUST** set `set search_path = public`, `revoke all ... from public, anon, authenticated`, and `grant execute ... to service_role`.
   - In PL/pgSQL dynamic SQL (`EXECUTE`), always check `GET DIAGNOSTICS v_row_count = ROW_COUNT` (never `IF NOT FOUND` after `EXECUTE`), introspect `pg_attribute` / `pg_enum` for Payload CMS 3.88 schema compatibility, and use `USING` parameters.
3. **Dashboard & Webhook Auth Hygiene:**
   - `/dashboard` and all `/api/dashboard/*` routes **MUST** enforce `requireDashboardSession()` (`lib/security/dashboard-auth.ts`): HMAC-SHA256 signed `HttpOnly` cookie (`SameSite=Lax`, `Secure` in prod, fail-closed when secret missing, zero raw secret in cookie, `Cache-Control: no-store`).
   - All secret comparisons **MUST** use constant-time `safeSecretEqual()` (SHA-256 + `timingSafeEqual` in `lib/security/auth.ts`).
   - Never log or commit `.env`, tokens, webhook secrets, or bank credentials. Never return raw internal DB/stack errors to unauthenticated or external HTTP callers.
   - Webhook and cron auth checks fail closed in production (`NODE_ENV === "production"`) if required secrets (`CRON_SECRET`, `MONITORING_WEBHOOK_SECRET`, `DASHBOARD_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `META_APP_SECRET`, `BANK_WEBHOOK_HMAC_SECRET`) are missing.

---

## 4. AI Routing, Telemetry & Skill Injection Rules

1. **Single Gateway (`apps/core-api/src/lib/ai/router.ts`):**
   - Route ALL text, JSON, and tool-calling LLM requests through `lib/ai/router.ts` (`routeAI`, `routeFastJson<T>()`, `routeFastText()`) and `lib/ai/providers.ts`.
   - **NEVER** implement raw provider `fetch` calls inside feature modules (`lib/social/*`, `lib/ops/*`, route handlers).
2. **Mandatory Telemetry (`lib/ai/usage.ts`):**
   - Every LLM/TTS/Whisper call in `apps/core-api` **MUST** record latency, tokens, and status via `await logAiUsage()`.
3. **Timeout & Deduplication Discipline:**
   - Never place identical `provider:model` pairs consecutively in a fallback plan.
   - Bound cumulative fallback chain timeouts to `<= 45s` so every invocation finishes comfortably within Vercel Hobby's `60s` ceiling.
   - Truncate/sanitize large HTML, logs, or transcripts before passing to LLMs; guard URL fetchers (`/spy`) against SSRF (private IPv4/IPv6/loopback/link-local/`.internal`).
4. **Tiered Routing Strategy:**
   - **Fast / Classify / Structured JSON (`classify`, `routeFastJson`, `routeFastText`):** Gemini Flash (`gemini-2.5-flash` / `gemini-2.0-flash`) <-> Groq fast models (`llama-3.3-70b-versatile` / `qwen`).
   - **Standard CS & Tool Calling (`chat_primary`, `agent_tools`):** Primary fast tool-capable models (NVIDIA NIM / Groq) with Gemini Flash fallback.
   - **Complex Strategy & Marketing (`chat_complex`, `marketing`, `heavy_analysis`):** High-reasoning models with bounded timeout fallback.
5. **Dynamic Runtime Skills (`apps/core-api/src/lib/ai/skills/`):**
   - 7 distilled brand-parameterized growth skills (`<= 400` words each): `hook-architect`, `humanizer-copy`, `competitive-intel`, `paid-social-strategist`, `offers-and-pricing`, `ecommerce-cro`, `social-media-strategist`, routed via `lib/ai/skills/router.ts` (1–2 skills, `<= 900` words per intent).
   - 5 isolated CS skills remain separate from growth skills.
   - Enforce humanizer rules: zero AI tells (`"هل تبحث عن..."`, `"تجربة استثنائية"`, `"الموضوع مش مجرد X ده Y"`, raw `**`/`#` markdown in WhatsApp/Telegram replies).

---

## 5. Coding Conventions (`apps/core-api`)

- **Strict TypeScript:** Zero `any`, zero `@ts-ignore`, explicit return types on exported functions.
- **Single Telegram Client:** All Telegram Bot API calls (`sendMessage` with automatic `<= 4000` char chunking, `sendPhotoBuffer` multipart, `sendMediaGroupBuffers` multipart, `answerCallbackQuery`, `downloadTelegramFileWithMeta`) belong in `apps/core-api/src/lib/telegram.ts`.
- **Modular Telegram Handlers:** Keep `webhooks/telegram/route.ts` verified and thin; organize ops/social/meta commands in `apps/core-api/src/lib/social/commands/` (`ops-commands.ts`, `social-commands.ts`, `meta-commands.ts`, `types.ts`).
- **Idempotency & Concurrency:**
  - Deduplicate incoming Meta DMs (`meta_webhook_events`) and comments (`social_comments.meta_comment_id`) before calling LLMs or posting public/private replies.
  - Guard publish actions (`social:pub`, `/api/dashboard/social/[id]`, cron `publish-social`) with atomic `publishing` transition locks (`claimPostForPublishing`) and prevent cancelling/rescheduling already `published` or `publishing` posts.
- **Strict Multi-Tenancy (`lib/brands/registry.ts` & `lib/brands/context.ts`):**
  - Accept `clientId` explicitly across social, media, AI, and dashboard helpers; load brand identity, tone, shipping rules, Cloudinary folder, font fallback chain, and CTA defaults from `BRAND_REGISTRY`.
  - Never query `v_ops_inventory`, `v_ops_recent_orders`, `v_ops_dashboard`, `sell_requests`, `return_requests`, or `ops_chat_messages` when `brand.inventorySource !== "supabase_ops"`.

---

## 6. Mandatory Verification Gate

Before **every** commit or deployment, ALL of these gates **MUST** pass with **0 errors**:

```bash
pnpm typecheck
pnpm build:api
node studio/tools/test-skill-router.mjs
node studio/tools/sync-telegram-commands.mjs --dry-run
```

Additional targeted gates when relevant:
- **Strict non-incremental TS check:** Run `npx tsc --noEmit --incremental false` inside `apps/core-api`.
- **CS Agent / Prompt / Tool changes:** Run `node packages/evals/run-evals.mjs` (must achieve `>= 80%` pass rate, target `>= 90%`).
- **Video Engine (`apps/video-engine`) changes:** Run `npx tsc --noEmit` inside `apps/video-engine` and verify `qc-report.json` status is `"PASS"`.
- **SQL Migration changes (`studio/sql/`):** Verify RLS is enabled, `anon`/`authenticated` are revoked, `service_role` only is granted, `security definer` functions set `search_path = public`, and idempotent (`if not exists` / `create or replace`) clauses are used.
