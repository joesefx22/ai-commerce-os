# AI Commerce OS (`ai-commerce-os`)

> Full-stack, **$0 Free-Tier Autonomous Multi-Tenant E-Commerce Operating System** for Egyptian D2C brands (**Ace Gear Store** — padel/tennis gear, **A&M Elixir** — luxury perfumes, and future clients).
> Controlled centrally via Telegram bot **`7oksha`** and the unified dark-mode RTL **`/dashboard`** Operations Room, powered by Next.js 15 on Vercel, Supabase PostgreSQL, Cloudinary media automation, and a cloud-rendered Remotion V3.5 Creative Studio on GitHub Actions.

---

## 1. Architectural Principles & Hard Constraints

Every developer or AI coding agent working on this repository **MUST** obey these rules (full spec in [`AGENTS.md`](./AGENTS.md)):

1. **$0 Free-Tier Isolation & Sustainability:**
   - **Supabase (DB ONLY):** Free tier (`500 MB` DB, `1 GB` Storage, `5 GB` Egress) is **shared org-wide** with the live `Ace Gear Store` storefront (Payload CMS 3.88). **NEVER** upload videos, reels, or heavy social media assets to Supabase Storage. Keep Supabase strictly for lightweight relational rows, ops telemetry, and atomic RPCs.
   - **Cloudinary (Temporary Media Staging + Auto-Cleanup):** Free tier (`25 Credits/month`, no credit card required). Used for Telegram uploads, branded social cards, and Meta publishing. After a post is confirmed `published` (or `cancelled`), `cleanupPostCloudinaryMedia()` deletes its assets automatically while preserving shared `studio-system/*` templates.
   - **GitHub Actions (Heavy Compute & Consolidated Crons):** Consolidated hourly workflow (`social-and-ops-cron.yml`, `cron: "7 * * * *"`) plus daily/weekly digest (`growth-and-reports.yml`) keep scheduled compute at ~795 billed minutes/month (`< 2,000` free cap) while optionally triggering `ace-gear-store` maintenance (`ACE_GEAR_CRON_SECRET`) at zero extra minutes. Remotion rendering (`studio-v3-render.yml`) runs via `workflow_dispatch`.
   - **Vercel Hobby (`apps/core-api`):** Serverless runtime (`maxDuration = 60`, `dynamic = "force-dynamic"`). All webhooks verify signatures/secrets, return `200 OK` immediately, and execute AI/media work inside Next.js `after()`. Zero client-side polling (`setInterval`) in `/dashboard`.
2. **Product Truth Policy & Quad-State Inventory Integrity:**
   - Never hallucinate prices, discounts, specs, or stock counts. Ground all `ace-gear` outputs in live Supabase views (`v_ops_inventory`, `v_ops_catalog_rich`, `v_ops_dashboard`) and strictly isolate `brand_profile` brands (`am-elixir`) from `ace-gear` tables.
   - Respect quad-state inventory (`on_hand`, `reserved`, `quarantined`, `available GENERATED STORED`) and append-only `inventory_movements` ledger via `studio/sql/005_ops_dashboard_rpcs.sql`.
3. **Egyptian Arabic UTF-8 Integrity:** All customer-facing copy, Telegram replies, dashboard labels, captions, and scripts use natural Egyptian Arabic (`UTF-8` without BOM) with `Africa/Cairo` DST-safe time (`Intl.DateTimeFormat`).
4. **Deferred Integrations Must Stay Intact:** Meta Graph API publishing/comments/insights/Ad Library and shipping couriers (Bosta / J&T Express) are fully wired in **dry-run / ready mode** awaiting live credentials. Permanent `sim_` guard protects `/sim_comment`.
5. **Security:** Never commit `.env` or secrets. Always reference `process.env.*`, use `getSupabaseAdmin()` (zero raw REST calls), fail closed when secrets are missing, and enforce strict RLS + `service_role`-only grants on all tables and `security definer` RPCs.
6. **Mandatory Verification Gate:** Before every commit, these checks must pass with zero errors:

    pnpm typecheck
    pnpm build:api
    node studio/tools/test-skill-router.mjs
    node studio/tools/sync-telegram-commands.mjs --dry-run

---

## 2. Completed Architecture Status (Phases 1–5 Complete)

| Subsystem | Status | Highlights |
|---|---|---|
| **Core API & `7oksha` Telegram Control** | Live (Vercel) | 35 registered `/` commands via `sync-telegram-commands.mjs`, thin verified webhook dispatcher, modular `lib/social/commands/*`, single `lib/telegram.ts` client, `after()` async pipeline |
| **Unified AI Gateway & Dynamic Skill Router (`/skills`)** | Live (Phase 1–2) | Single `lib/ai/router.ts` (`routeAI`, `routeFastJson<T>()`, `routeFastText()`), awaited `logAiUsage()` telemetry, deduplicated `<= 45s` chains; 7 distilled brand-aware growth skills (`<= 400w` each, max 2 skills `<= 900w`/intent) + 5 isolated CS skills |
| **True Multi-Tenancy Brand Registry (`/brand`)** | Live (Phase 3) | Central `lib/brands/registry.ts` + `ops_admin_preferences` (`004_brand_context.sql`) for `ace-gear` (`supabase_ops`) and `am-elixir` (`brand_profile`). Strict isolation across Telegram (`/brand`, `/ideas`, `/campaign`, `/stock`, `/orders`, `/report`), `/dashboard`, Cloudinary folders, and Remotion (`Cairo` + `Amiri`) |
| **Unified RTL `/dashboard` Operations Room** | Live (Phase 4–5) | Dark-mode Arabic RTL UI (`/dashboard`, `/dashboard/login`) protected by HMAC-SHA256 `HttpOnly` cookie (`dashboard-auth.ts`). Brand switcher, On-Demand Infrastructure & 6-Provider AI Radar (zero `setInterval`), Operations Tab (orders, InstaPay atomic confirm, quad-state stock `+1/-1`, C2B & returns aligned to Payload CMS 3.88 enums), Visual Social Queue, Comments & Objections Radar |
| **Storefront Cache Sync (`POST /api/revalidate`)** | Live (Phase 4) | Non-blocking `revalidateAceGearStore()` (`REVALIDATE_SECRET`) automatically invalidates `ace-gear-store` ISR cache on stock adjustments, order status updates, InstaPay confirmations, request updates, and AI order creation, plus manual one-click button in `/dashboard` |
| **Social Content Engine (`/post`, `/card`, `/carousel`, `/ideas`)** | Live | `routeFastJson<T>()` captions & 5-slide carousels, `Studio Cards V2` (`next/og` + Cloudinary font fallback chain), binary `multipart/form-data` Telegram delivery, atomic `publishing` lock, Cloudinary auto-cleanup |
| **AI Creative Studio V3.5 (`/make_reel`)** | Ready (GitHub Actions) | Remotion `1080x1920` 30fps, 3 archetypes (`cinematic`, `dynamic`, `luxury`), multi-brand fonts (`Cairo`/`Amiri`), Gemini TTS (`Orus`/`Puck`), Groq Whisper RTL/LTR Bidi karaoke captions, FFmpeg sidechain ducking, `$0` QC gate |
| **Meta Suite & Shipping (`Bosta` / `J&T`)** | Code Ready (Deferred) | Dry-run safe. Webhooks wired via `after()` with DM dedupe (`meta_webhook_events`), permanent `sim_` guard for `/sim_comment`, `meta-token-helper.mjs` ready for permanent token exchange |
| **Customer Service & InstaPay 4-Layer Shield** | Live (Approval Mode) | 4-tool isolated CS agent (`search_products`, `create_order`, `track_order`, `escalate_to_human`), bank HMAC + package + idempotency + balance reconciliation + `confirm_instapay_order_atomic` |

---

## 3. Repository Structure

    ai-commerce-os/
    ├── .agents/skills/                      # Gitignored local IDE/Antigravity reference library (NEVER deployed to Vercel)
    ├── .github/workflows/
    │   ├── social-and-ops-cron.yml          # Consolidated hourly cron: publish-social, check-sites, 6h ops radar + optional ACE_GEAR_CRON_SECRET maintenance
    │   ├── growth-and-reports.yml           # Nightly Cairo digest (21:00 UTC) + weekly Friday AI radar
    │   ├── studio-v3-render.yml             # Cloud Remotion V3.5 renderer (workflow_dispatch)
    │   ├── cs-evals.yml                     # Weekly / manual CS agent regression suite
    │   └── build-android-apk.yml            # Android bank listener APK build
    ├── apps/
    │   ├── core-api/                        # Next.js 15 App Router backend + RTL /dashboard (Vercel)
    │   │   └── src/
    │   │       ├── app/
    │   │       │   ├── dashboard/                       # Unified RTL Operations Room (HMAC cookie protected, zero polling)
    │   │       │   │   ├── page.tsx, layout.tsx, dashboard.css
    │   │       │   │   ├── login/{page.tsx, LoginForm.tsx}
    │   │       │   │   └── _components/{DashboardShell, OverviewRadarTab, OperationsTab, SocialQueueTab, CommentsRadarTab, formatters}
    │   │       │   └── api/
    │   │       │       ├── health/route.ts              # Dynamic health check
    │   │       │       ├── ops/status/route.ts          # Full infra/resource/AI models radar (?notify=alerts|always|none)
    │   │       │       ├── dashboard/
    │   │       │       │   ├── auth/{login,logout}/route.ts
    │   │       │       │   ├── overview/route.ts        # Brand-scoped dashboard payload + optional includeHealth=1
    │   │       │       │   ├── revalidate/route.ts      # Manual ace-gear-store ISR cache invalidation
    │   │       │       │   ├── social/[id]/route.ts     # Schedule / Publish (locked) / Cancel (+ Cloudinary cleanup)
    │   │       │       │   └── ops/
    │   │       │       │       ├── orders/[id]/route.ts # confirm_instapay + update_status (Payload 3.88 aligned)
    │   │       │       │       ├── stock/route.ts       # Atomic quad-state +1/-1 stock RPC + store revalidate
    │   │       │       │       └── requests/route.ts    # C2B sell_requests & return_requests status RPC
    │   │       │       ├── cron/{check-sites,daily-digest,weekly-radar,publish-social}/route.ts
    │   │       │       ├── evals/{cs,notify}/route.ts
    │   │       │       └── webhooks/{telegram,meta,payments,shipping,monitoring}/route.ts
    │   │       └── lib/
    │   │           ├── brands/{registry.ts, context.ts} # Multi-tenant Brand Registry & persisted active brand
    │   │           ├── db/supabase.ts                   # getSupabaseAdmin(), formatEgpFromMinor()
    │   │           ├── integrations/store-revalidate.ts # Non-blocking POST /api/revalidate sync with ace-gear-store
    │   │           ├── media/cloudinary.ts              # Zero-dependency Cloudinary upload/destroy
    │   │           ├── ops/{dashboard-data.ts, system-monitor.ts}
    │   │           ├── security/{auth.ts, dashboard-auth.ts, bank-parser.ts}
    │   │           ├── social/
    │   │           │   ├── social-brain.ts, template-renderer.tsx, card-generator.ts
    │   │           │   ├── meta-publisher.ts, meta-intelligence.ts, content-ideas.ts
    │   │           │   ├── telegram-ops-handler.ts
    │   │           │   └── commands/{ops-commands.ts, social-commands.ts, meta-commands.ts, types.ts}
    │   │           ├── ai/
    │   │           │   ├── router.ts, providers.ts, usage.ts, cs-agent.ts, cs-tools.ts, marketing.ts
    │   │           │   └── skills/                      # 7 distilled growth skills + 5 CS skills + dynamic router.ts
    │   │           │       ├── router.ts, types.ts, index.ts
    │   │           │       ├── hook-architect.ts, humanizer-copy.ts, competitive-intel.ts
    │   │           │       ├── paid-social-strategist.ts, offers-and-pricing.ts, ecommerce-cro.ts
    │   │           │       ├── social-media-strategist.ts
    │   │           │       └── human-egyptian-persona.ts, padel-tennis-expert.ts, sales-and-objections.ts, problem-solving.ts, summarization-memory.ts
    │   │           ├── shipping/{bosta.ts, jt.ts, index.ts, types.ts}
    │   │           ├── reports/daily-digest.ts
    │   │           └── sites.ts, meta.ts, telegram.ts, time.ts
    │   ├── video-engine/                    # AI Creative Studio V3.5 (Remotion 1080x1920 @ 30fps, React 18 isolated)
    │   └── android-bank-listener/           # Minimal Kotlin NotificationListenerService + WorkManager + HMAC-SHA256
    ├── packages/evals/                      # CS regression harness (cs-scenarios.json, run-evals.mjs)
    └── studio/                              # Multi-tenant creative workspace, SQL migrations & CLI tools
        ├── clients/{ace-gear,am-elixir}/{brand-profile.json, pronunciation.json}
        ├── benchmarks/golden-01-cinematic/
        ├── skills/                          # Studio V3 markdown production specs
        ├── sql/
        │   ├── 001_social_automation.sql    # social_posts, social_comments, social_insights + RLS
        │   ├── 002_ops_monitoring_rpc.sql   # get_db_health_stats() security definer RPC
        │   ├── 003_social_rls_and_locks.sql # RLS hardening, publish-lock index, meta_webhook_events dedupe
        │   ├── 004_brand_context.sql        # ops_admin_preferences multi-tenant switcher table + RLS
        │   └── 005_ops_dashboard_rpcs.sql   # Atomic stock, order status (reservation-safe), and C2B/returns RPCs
        └── tools/                           # Active operational CLI scripts only (zero patch-*.mjs)
            ├── sync-telegram-commands.mjs   # Registers 35 official Telegram / commands (--dry-run supported)
            ├── test-skill-router.mjs        # Verifies Brand Registry, 7 distilled skills, word budgets & zero leakage
            ├── meta-token-helper.mjs        # Exchanges short Meta token -> permanent Page token + syncs Vercel
            ├── sync-vercel-env.mjs          # Audits & upserts Vercel env vars
            ├── setup-social-studio.mjs      # Uploads Cairo-Bold.ttf to Cloudinary & checks env keys
            └── test-cloudinary.mjs, test-v2-slide.mjs, voice-bakeoff.mjs

---

## 4. `7oksha` Telegram Bot Command Center & Unified `/dashboard`

Commands are synced via `node studio/tools/sync-telegram-commands.mjs` and protected by `ADMIN_CHAT_ID` + `TELEGRAM_WEBHOOK_SECRET`.

### Multi-Tenancy & Unified Operations Room
- `/dashboard` (Web UI) — Dark-mode Arabic RTL Operations Room with HMAC-SHA256 cookie auth (`/dashboard/login`), instant brand switcher (`Ace Gear Store` <-> `A&M Elixir`), On-Demand server/AI radar, atomic stock/order/InstaPay/C2B/return management (`ace-gear` only), visual social queue approvals, comments/objections radar, and one-click `ace-gear-store` cache revalidation.
- `/brand [client_id]` — Shows active brand (`ace-gear` / `am-elixir`) and switches context per admin chat via inline buttons (`ops_admin_preferences`). All social, content, marketing, and store commands enforce strict brand isolation.
- `/skills` — Displays the 7 distilled growth skills, active brand context, and token/word budgets per command.

### Infrastructure & AI Monitoring
- `/status`, `/models`, `/usage`, `/test_models`, `/test_gemini`, `/check`, `/sites`, `/db`, `/daily_now`.

### Social Media Automation & Creative Studio (Brand-Isolated)
- `/ideas`, `/carousel <topic>`, `/card <headline> | <price> | <badge>`, `/post <text>` (or attach photo/video), `/social_queue`, `/make_reel [cinematic|dynamic|luxury]`.

### Meta Intelligence & Growth (Dry-Run Safe Until Linked)
- `/meta_check`, `/insights`, `/ads_spy <keyword>`, `/ad_budget <price> <cost> [shipping]`, `/sim_comment <text>`, `/campaign <topic>`, `/spy <url>`.

### Store Operations & Customer Service (`ace-gear` Isolated)
- `/stock`, `/orders`, `/report` (blocked with brand-switch notice if active brand is `am-elixir`), `/expense <amount> <category> <desc>`, `/set_bank <last4> <balance>`, `/sim_customer <text>`, `/reset_sim`, `/reply <taskId> <text>`, `/review_chats`, `/resume_ai <senderId>`.

---

## 5. Database Schema & Migrations (`studio/sql/001`–`005`)

Every table enforces **Row Level Security (RLS)** restricted strictly to `service_role`, and every `security definer` RPC enforces `set search_path = public` with `execute` revoked from `public, anon, authenticated`.

1. **`001_social_automation.sql`:** `social_posts`, `social_comments`, `social_insights` + indexes + RLS.
2. **`002_ops_monitoring_rpc.sql`:** `get_db_health_stats()` returning exact `db_size_mb / 500 MB` and social counts.
3. **`003_social_rls_and_locks.sql`:** Hardened RLS policies, `idx_social_posts_publishing` lock index, `meta_webhook_events` DM deduplication table, and `get_db_health_stats()` `search_path` hardening.
4. **`004_brand_context.sql`:** `ops_admin_preferences` (`chat_id`, `active_client_id`) for persistent Telegram `/brand` switching.
5. **`005_ops_dashboard_rpcs.sql`:** Payload CMS 3.88-aligned atomic RPCs for `/dashboard`:
   - `ops_adjust_stock_atomic(...)` — 64-bit advisory lock idempotency, `variants` (`product_id` vs `parent_id`) introspection, row `FOR UPDATE`, quad-state guard (`on_hand + delta >= reserved + quarantined`), immutable `inventory_movements` insert.
   - `ops_update_order_ops_status(...)` — `orders` (`status` vs `order_status`) & `fulfillment_status` introspection, dynamic `pg_enum` validation, and active `inventory_reservations` cancellation guard so direct SQL cancellation can never orphan reserved stock.
   - `ops_update_request_status(...)` — exact Payload state machines for `sell_requests` and `return_requests` with dynamic `pg_enum` validation.
- **Shared Store Views/Tables (from `ace-gear-store`):** `v_ops_dashboard`, `v_ops_inventory`, `v_ops_catalog_rich`, `v_ops_recent_orders`, `ops_pending_approvals`, `ops_chat_sessions`, `ops_chat_messages`, `ops_eval_feedback`, `ops_bank_transactions`, `ops_expenses`, `instapay_proofs`, `sell_requests`, `return_requests`, RPCs `confirm_instapay_order_atomic` and `ops_create_ai_order`.

---

## 6. AI Creative Studio V3.5 Pipeline (`apps/video-engine`)

Data-driven production engine supporting multiple brands (`ace-gear` Cairo sporty cyan, `am-elixir` Amiri warm luxury gold):

1. **Inputs:** `brief.json` (`product_truth`), `script.vX.json` (`display_text`, phonetic `spoken_text`, `subtitle_text`), `assets-manifest.json` (`identity_locked`), and `studio/clients/{client_id}/brand-profile.json`.
2. **Audio & Voice (`prepare-v3.mjs`):** Gemini TTS (`Orus`/`Puck`) with SHA-1 cache, FFmpeg silence trim + pacing + `-16 LUFS` normalization + sidechain-ducked procedural studio bed.
3. **Captions & Visuals (`StudioReelV3.tsx`):** Groq Whisper word alignment, balanced RTL/LTR Bidi karaoke captions, dynamic Cairo/Amiri font loading, genuine alpha PNG 3D product cutout detection, and deterministic `$0` QC gate (`qc-report.json`) before `preview-540p` or `final-1080p` export.

---

## 7. Environment Variables Reference (Names Only)

Configure in local `.env` (gitignored), Vercel (`ai-commerce-os-core-api`), and GitHub Actions Secrets:

    # Core, Telegram & Dashboard Auth
    TELEGRAM_BOT_TOKEN=
    TELEGRAM_WEBHOOK_SECRET=
    ADMIN_CHAT_ID=
    MONITORING_WEBHOOK_SECRET=
    DASHBOARD_SECRET=                  # Optional dedicated dashboard passcode (falls back to MONITORING_WEBHOOK_SECRET)
    CRON_SECRET=
    CS_AGENT_MODE=approval
    CORE_API_URL=https://ai-commerce-os-core-api.vercel.app

    # Storefront URLs & Cache Sync
    ACE_GEAR_STORE_URL=
    AM_ELIXIR_STORE_URL=
    REVALIDATE_SECRET=                 # Shared Bearer secret for POST {ACE_GEAR_STORE_URL}/api/revalidate
    ACE_GEAR_CRON_SECRET=              # GitHub Actions secret for optional hourly POST /api/schedules/maintenance

    # Payments & Shipping Webhooks
    BANK_WEBHOOK_HMAC_SECRET=
    INSTAPAY_IPA=
    SHIPPING_WEBHOOK_SECRET=

    # Supabase (DB only)
    SUPABASE_URL=
    SUPABASE_SERVICE_ROLE_KEY=

    # Cloudinary (Media Staging + Auto-Cleanup)
    CLOUDINARY_CLOUD_NAME=
    CLOUDINARY_API_KEY=
    CLOUDINARY_API_SECRET=
    CLOUDINARY_ARABIC_FONT=Cairo-Bold.ttf
    AM_ELIXIR_FONT=                    # Optional custom Cloudinary font for A&M Elixir (falls back to Cairo-Bold.ttf -> Arial)

    # AI Providers
    GEMINI_API_KEY=
    GROQ_API_KEY=
    NVIDIA_API_KEY=
    MISTRAL_API_KEY=
    CEREBRAS_API_KEY=
    OPENROUTER_API_KEY=

    # Hosting & CI Radar
    VERCEL_TOKEN=
    VERCEL_TEAM_ID=
    VERCEL_MONITORED_PROJECTS=
    GITHUB_TOKEN=
    GITHUB_REPO=joesefx22/ai-commerce-os

    # Meta Integration (Deferred — Dry-Run Safe Until Linked)
    META_APP_ID=
    META_APP_SECRET=
    META_PAGE_ID=
    META_IG_ACCOUNT_ID=
    META_AM_ELIXIR_PAGE_ID=            # Optional second-brand webhook routing
    META_AM_ELIXIR_IG_ACCOUNT_ID=
    META_PAGE_ACCESS_TOKEN=
    META_ACCESS_TOKEN=
    META_AD_LIBRARY_TOKEN=
    META_VERIFY_TOKEN=

    # Shipping Couriers (Deferred)
    BOSTA_API_KEY=
    JT_API_KEY=

### Activating Meta Later (5-Minute Runbook)
1. Link the Facebook Page to an Instagram Professional/Business account and create a Business app at `developers.facebook.com`.
2. Generate a temporary User Token via Graph API Explorer with `pages_*` and `instagram_*` permissions, then run locally:

    node studio/tools/meta-token-helper.mjs "<META_APP_ID>" "<META_APP_SECRET>" "<SHORT_USER_TOKEN>"

3. In Meta Dashboard -> Webhooks, set Callback URL to `https://ai-commerce-os-core-api.vercel.app/api/webhooks/meta`, Verify Token to `META_VERIFY_TOKEN`, and subscribe to Page `messages` + `feed` and Instagram `messages` + `comments`.
4. Verify via `/meta_check` on Telegram.
