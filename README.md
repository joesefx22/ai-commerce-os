# AI Commerce OS (`ai-commerce-os`)

> Full-stack, **$0 Free-Tier Autonomous E-Commerce Operating System** for Egyptian D2C brands (**Ace Gear Store** — padel/tennis gear, **A&M Elixir** — luxury perfumes, and future multi-tenant clients).
> Controlled centrally via Telegram bot **`7oksha`**, powered by Next.js on Vercel, Supabase PostgreSQL, Cloudinary media automation, and a cloud-rendered Remotion V3.5 Creative Studio on GitHub Actions.

---

## 1. Architectural Principles & Hard Constraints

Every developer or AI coding agent working on this repository **MUST** obey these rules:

1. **$0 Free-Tier Isolation & Sustainability:**
   - **Supabase (DB ONLY):** Free tier (`500 MB` DB, `1 GB` Storage, `5 GB` Egress) is **shared org-wide** with the live `Ace Gear Store` storefront. **NEVER** upload videos, reels, or heavy social media assets to Supabase Storage. Keep Supabase strictly for lightweight relational rows (posts, comments, insights, orders, telemetry).
   - **Cloudinary (Temporary Media Staging + Auto-Cleanup):** Free tier (`25 Credits/month`, no credit card required). Used for Telegram uploads, branded social cards, and Meta publishing. After a post is confirmed `published` (or `cancelled`), `cleanupPostCloudinaryMedia()` deletes its assets automatically while preserving shared `studio-system/*` templates.
   - **GitHub Actions (Heavy Compute & Scheduled Crons):** Used for Remotion video rendering (`studio-v3-render.yml`) and 30-min/6-hour operational crons (`social-and-ops-cron.yml`) to stay well within `2,000` free minutes/month.
   - **Vercel Hobby (`apps/core-api`):** Serverless runtime (`maxDuration = 60`). Always return `200 OK` fast to webhooks and run heavy AI/media work inside Next.js `after()`.
2. **Product Truth Policy:** Never hallucinate prices, discounts, or stock counts. All customer replies, ideas, and video briefs must ground prices/availability in live Supabase views (`v_ops_inventory`, `v_ops_catalog_rich`, `v_ops_dashboard`).
3. **Egyptian Arabic UTF-8 Integrity:** All customer-facing text, Telegram replies, captions, and scripts use natural, human Egyptian Arabic (`UTF-8` without BOM). Never corrupt Arabic strings when patching files; avoid raw PowerShell inline quoting—use UTF-8 Node scripts or native file writers.
4. **Deferred Integrations Must Stay Intact:** Meta Graph API publishing/comments/insights/Ad Library and shipping couriers (Bosta / J&T) are fully wired in **dry-run / ready mode** awaiting live credentials. Do **NOT** delete or break these routes or helpers.
5. **Security:** Never commit `.env` or secrets. Always reference `process.env.*`. Always use `getSupabaseAdmin()` instead of manual REST `fetch` calls to Supabase.
6. **Mandatory Verification Gate:** Before every commit, both commands must pass with zero errors:

    pnpm typecheck
    pnpm build:api

---

## 2. Current System Status (As of Dec 2026)

| Subsystem | Status | Notes |
|---|---|---|
| **Core API & `7oksha` Telegram Control** | Live (Vercel) | 20+ registered `/` commands, `after()` async pipeline, inline approval buttons |
| **Live Infrastructure & AI Models Radar** | Live (`/status`, `/models`) | Monitors sites (`Ace Gear Store`, `A&M Elixir`), active Vercel projects & daily deploy quota, Supabase DB `MB / 500 MB`, Cloudinary `Credits / 25`, GitHub Actions, and 6 AI providers |
| **Social Content Engine (`/post`, `/card`, `/carousel`, `/ideas`)** | Live | Fast JSON Mode (`Gemini 2.5 Flash` -> `Groq Llama 3.3`), `Studio Cards V2` (`next/og` glass cards + Cloudinary `Cairo-Bold.ttf` JPG), binary `multipart/form-data` Telegram delivery, Supabase queue |
| **AI Creative Studio V3.5 (`/make_reel`)** | Ready (GitHub Actions) | Remotion `1080x1920` 30fps, 3 archetypes (`cinematic`, `dynamic`, `luxury`), Gemini TTS (`Orus`/`Puck`), Groq Whisper RTL/LTR Bidi karaoke captions, FFmpeg sidechain audio ducking, `$0` QC gate |
| **Meta Suite (Publish, Comment-to-DM, Insights, Ad Library)** | Code Ready (Deferred) | Dry-run safe. Webhooks wired in `webhooks/meta/route.ts` (`feed` + `comments` via `after()`), permanent `sim_` guard for `/sim_comment`, `meta-token-helper.mjs` ready for permanent token exchange |
| **Customer Service & Payments (`cs-agent`, InstaPay, Bosta/J&T)** | Live (Approval Mode) | CS agent in `approval` mode via Telegram buttons, bank SMS parser + atomic InstaPay RPC, shipping adapters awaiting live courier API keys |

---

## 3. Repository Structure

    ai-commerce-os/
    ├── .agents/skills/                      # Gitignored (~8.69 MB, 62+ local reference skills for IDE/Antigravity — NOT deployed to Vercel)
    ├── .github/workflows/
    │   ├── studio-v3-render.yml             # Cloud Remotion V3.5 renderer (preview-540p / final-1080p, Orus/Puck, archetypes)
    │   └── social-and-ops-cron.yml          # Cron: publishes due social posts every 30m + runs /api/ops/status every 6h
    ├── apps/
    │   ├── core-api/                        # Next.js App Router backend deployed to Vercel (ai-commerce-os-core-api.vercel.app)
    │   │   └── src/
    │   │       ├── app/api/
    │   │       │   ├── health/route.ts                  # API health check
    │   │       │   ├── ops/status/route.ts              # Full server/resource/AI models radar (?notify=alerts|always|none)
    │   │       │   ├── cron/
    │   │       │   │   ├── check-sites/route.ts         # Deep uptime & latency monitor
    │   │       │   │   ├── daily-digest/route.ts        # Nightly ops, finance & low-stock Telegram digest
    │   │       │   │   ├── weekly-radar/route.ts        # Weekly strategic radar
    │   │       │   │   └── publish-social/route.ts      # Publishes due scheduled posts & cleans Cloudinary
    │   │       │   ├── evals/
    │   │       │   │   ├── cs/route.ts                  # CS evaluation route
    │   │       │   │   └── notify/route.ts              # Authenticated Telegram notifier (called by GitHub Actions)
    │   │       │   └── webhooks/
    │   │       │       ├── telegram/route.ts            # Main 7oksha webhook (delegates ops/social + handles legacy CS/store commands)
    │   │       │       ├── meta/route.ts                # Meta webhook: WA/Messenger/IG DMs + FB/IG comments (via after())
    │   │       │       ├── payments/route.ts            # Bank/InstaPay SMS webhook
    │   │       │       ├── shipping/route.ts            # Courier status webhook
    │   │       │       └── monitoring/route.ts          # External monitoring alerts webhook
    │   │       └── lib/
    │   │           ├── db/supabase.ts                   # getSupabaseAdmin(), formatEgpFromMinor()
    │   │           ├── media/cloudinary.ts              # Zero-dependency uploadToCloudinary(), deleteFromCloudinary()
    │   │           ├── ops/system-monitor.ts            # Vercel, Supabase RPC, Cloudinary, GitHub Actions & AI provider probes
    │   │           ├── social/
    │   │           │   ├── social-brain.ts              # Fast JSON Mode AI (Gemini Flash -> Groq) for captions & 5-slide carousels
    │   │           │   ├── template-renderer.tsx        # next/og Studio Cards V2 renderer (cover, content, cta, product 1080x1350)
    │   │           │   ├── card-generator.ts            # Parallel JPG card/carousel generator (Cairo-Bold.ttf + cached templates)
    │   │           │   ├── meta-publisher.ts            # FB/IG publisher, Cloudinary cleanup, Anti-Ban Comment-to-DM engine
    │   │           │   ├── meta-intelligence.ts         # /meta_check, /insights, /ads_spy (Ad Library), /ad_budget calculator
    │   │           │   ├── content-ideas.ts             # Chat-to-Content loop (/ideas) from real inventory + comments + chats
    │   │           │   └── telegram-ops-handler.ts      # Ops/Social/Meta Telegram command & callback handler + multipart photo sender
    │   │           ├── ai/
    │   │           │   ├── router.ts, providers.ts, usage.ts
    │   │           │   ├── cs-agent.ts, cs-tools.ts, marketing.ts
    │   │           │   └── skills/                      # Distilled runtime TS skills (7 compact modules)
    │   │           │       ├── human-egyptian-persona.ts
    │   │           │       ├── padel-tennis-expert.ts
    │   │           │       ├── sales-and-objections.ts
    │   │           │       ├── marketing-hooks.ts
    │   │           │       ├── problem-solving.ts
    │   │           │       ├── summarization-memory.ts
    │   │           │       ├── social-media-strategist.ts
    │   │           │       └── index.ts
    │   │           ├── shipping/                        # bosta.ts, jt.ts, index.ts, types.ts
    │   │           ├── security/bank-parser.ts
    │   │           ├── reports/daily-digest.ts
    │   │           └── sites.ts, meta.ts, telegram.ts
    │   └── video-engine/                    # AI Creative Studio V3.5 (Remotion 1080x1920 @ 30fps)
    │       ├── src/
    │       │   ├── Root.tsx                             # Compositions: StudioReelV3 + legacy AceProductReel
    │       │   └── v3/
    │       │       ├── types.ts
    │       │       ├── VfxLayers.tsx                    # AmbientParticles, StudioSpotlight, GiantBackText, LightLeakSweep
    │       │       ├── MotionPrimitives.tsx             # KineticTitle, HeroProductStage (auto 3D cutout/macro), SpecCounterPill, ScanOverlay, PriceStrikeCTA, Bidi KaraokeCaptions
    │       │       └── StudioReelV3.tsx                 # 4-role dramatic stage, 3 archetypes, overlapping whip transitions, camera shake
    │       └── scripts/
    │           └── prepare-v3.mjs                       # Gemini TTS (smart cache), FFmpeg trim/ducking, Groq Whisper timing, $0 QC gate
    └── studio/                              # Multi-tenant creative workspace, SQL schemas & CLI utilities
        ├── clients/{client_id}/brand-profile.json       # Brand isolation configs (ace-gear, am-elixir)
        ├── benchmarks/golden-01-cinematic/              # Benchmark project (brief.json, script.vX.json, assets-manifest.json)
        ├── skills/                                      # 6 distilled markdown production skills for Creative Studio V3
        ├── sql/
        │   ├── 001_social_automation.sql                # social_posts, social_comments, social_insights + indexes
        │   └── 002_ops_monitoring_rpc.sql               # get_db_health_stats() security definer RPC (service_role only)
        └── tools/                                       # Operational CLI scripts (plus legacy patch-*.mjs pending cleanup)
            ├── meta-token-helper.mjs                    # Exchanges short Meta token -> never-expiring Page token + syncs Vercel
            ├── sync-vercel-env.mjs                      # Verifies GitHub/Vercel APIs and upserts env vars to Vercel
            ├── setup-social-studio.mjs                  # Uploads Cairo-Bold.ttf to Cloudinary & audits Vercel env keys
            ├── wire-telegram-commands.mjs               # Registers official Telegram bot / commands
            └── test-cloudinary*.mjs, test-v2-slide.mjs  # Live smoke tests

---

## 4. `7oksha` Telegram Bot Command Center

Commands are registered via `setMyCommands` and protected by `ADMIN_CHAT_ID` + `TELEGRAM_WEBHOOK_SECRET`.

### Infrastructure & AI Monitoring
- `/status` — Full health report: monitored sites (`Ace Gear Store`, `A&M Elixir`), active Vercel projects & daily deployments (`100/day` Hobby cap), Supabase DB usage (`MB / 500 MB`), Cloudinary (`Credits / 25`), GitHub Actions usage, and integration status.
- `/models` — Zero-token live health ping across Gemini (+ TTS availability), Groq, Cerebras, NVIDIA NIM, OpenRouter, and Mistral.
- `/usage` — Daily AI provider request/token usage report.
- `/test_models` / `/test_gemini` — Live latency & response diagnostics.
- `/check` / `/sites` / `/db` / `/daily_now` — Deep site inspection, DB summary, and on-demand nightly digest.

### Social Media Automation & Creative Studio
- `/ideas` — **Chat-to-Content Loop:** Reads live `v_ops_inventory` (prioritizing low stock `available <= 2`), real `social_comments`, and `ops_chat_messages` to generate 3 actionable content ideas with ready-to-run `/carousel` and `/card` commands.
- `/carousel <topic>` — Generates a 5-slide `1080x1350` Arabic carousel (`cover`, 3 `content` slides, glowing `cta` slide) using `next/og` + Cloudinary `Cairo-Bold.ttf`, delivers slides as binary `multipart/form-data` album (preventing `WEBPAGE_CURL_FAILED`), writes an Egyptian caption, saves draft to `social_posts`, and attaches inline approval buttons (`Publish Now`, `Schedule 8PM Cairo`, `Cancel & Clean Media`).
- `/card <headline> | <price> | <badge>` — Generates a single `1080x1350` branded product/promo card (optionally attach a product photo) + AI caption + approval buttons.
- `/post <text>` *(or send any photo/video directly)* — Uploads media to Cloudinary, generates an Egyptian caption & UTM link, saves to `social_posts`, and presents approval buttons.
- `/social_queue` — Lists recent posts with status/schedule + intent breakdown of the latest 50 social comments.
- `/make_reel [cinematic|dynamic|luxury]` — Dispatches `.github/workflows/studio-v3-render.yml` on GitHub Actions (`preview-540p`, voice `Orus`).

### Meta Intelligence & Growth (Dry-Run Safe Until Linked)
- `/meta_check` — Verifies Facebook Page + linked Instagram Business account + prints Webhook URL.
- `/insights` — Pulls IG reach, likes, comments, saves, top-performing post, optimal Cairo posting hour, and FB 28-day metrics; logs snapshots to `social_insights`.
- `/ads_spy <keyword>` — Queries Meta Ad Library for active Egypt (`EG`) ads sorted by longevity (`>= 14 days` winner signal) and runs AI competitive gap analysis.
- `/ad_budget <price_egp> <cost_egp> [shipping_egp]` — Computes gross profit, Break-Even ROAS, Target CPA (`35%` profit cap), 3-day hook test budget, and Kill Rule spend threshold.
- `/sim_comment <text>` — Dry-run tests `handleIncomingMetaComment` intent classification (`price_inquiry`, `product_question`, `objection`, `complaint`, `praise`, `spam`), escalation, and Supabase logging using a permanent `sim_` guard (never calls Graph API).
- `/campaign <topic>` / `/spy <url>` — Campaign pack generator and competitor URL analyzer.

### Store Operations & Customer Service
- `/stock`, `/orders`, `/report`, `/expense <amount> <category> <desc>`, `/set_bank`
- `/sim_customer <text>`, `/reset_sim`, `/reply <taskId> <text>`, `/review_chats`, `/resume_ai <senderId>`

---

## 5. Database Schema (Supabase)

All new tables enforce **Row Level Security (RLS)** with full access restricted strictly to `service_role` (revoked from `anon` and `authenticated`).

- **Social Automation (`studio/sql/001_social_automation.sql`):**
  - `public.social_posts` — Multi-tenant (`client_id`) queue supporting `reel | image | carousel | story`, `content_pillar`, `media_items` JSONB, `status` lifecycle (`pending_approval` -> `scheduled` -> `published` / `cancelled`), Meta IDs, and `cloudinary_cleaned` flag.
  - `public.social_comments` — Stores FB/IG comments (`meta_comment_id` unique), classified `intent`, `public_reply`, `dm_sent`, `is_hidden`, and `status` (`replied`, `escalated`, `hidden`, `pending`).
  - `public.social_insights` — Periodic performance snapshots (`reach`, `impressions`, `likes`, `comments_count`, `shares`, `saves`, `ad_spend_egp`, `attributed_orders`).
- **Monitoring RPC (`studio/sql/002_ops_monitoring_rpc.sql`):**
  - `public.get_db_health_stats()` — Security definer RPC returning exact `db_size_mb`, `free_limit_mb` (`500`), and social table counts.
- **Core Store & Ops Views/Tables:** `v_ops_dashboard`, `v_ops_inventory`, `v_ops_catalog_rich`, `ops_pending_approvals`, `ops_chat_sessions`, `ops_chat_messages`, `ops_eval_feedback`, `ops_bank_transactions`, `ops_expenses`, RPC `confirm_instapay_order_atomic`.

---

## 6. AI Creative Studio V3.5 Pipeline (`apps/video-engine`)

Designed as a **data-driven production engine**: creating a new video requires updating only project JSON/media files (zero code changes).

1. **Inputs:** `brief.json` (with `product_truth`), latest `script.vX.json` (separating `display_text`, phonetic `spoken_text`, and clean `subtitle_text`), `assets-manifest.json` (`identity_locked` product assets), and `studio/clients/{client_id}/brand-profile.json`.
2. **Audio & Voice (`prepare-v3.mjs`):**
   - Synthesizes per-beat Egyptian Arabic via `Gemini TTS` (`Orus` / `Puck`) with SHA-1 smart cache (`tts-cache/`).
   - Trims dead silence (`silenceremove`), tightens pacing (`1.12x` cinematic, `1.15x` dynamic, `1.0x` luxury), normalizes loudness (`-16 LUFS`), and mixes a procedural low-pass filtered studio audio bed + transition whooshes using FFmpeg `sidechaincompress` ducking.
3. **Captions & Visuals (`StudioReelV3.tsx`):**
   - Extracts word timestamps via `Groq Whisper` (`whisper-large-v3`), maps them to approved `subtitle_text`, balances line lengths (eliminating orphan words), and wraps English/numeric spans in `dir="ltr"` inside RTL lines.
   - Auto-detects transparent alpha PNG cutouts (`detectGenuineAlpha`) to render frameless 3D floating products; falls back to radial-masked studio lighting + macro HUD scan mode for standard photos.
   - Runs a `$0` deterministic QC Gate (`qc-report.json`) before rendering `preview-540p` (`--scale=0.5`) or `final-1080p` (`--scale=1 --crf=18`) plus a `capcut-kit/` artifact.

---

## 7. Environment Variables Reference (Names Only)

Configure in local `.env` (gitignored), Vercel (`ai-commerce-os-core-api`), and GitHub Actions Secrets as needed:

    # Core & Telegram
    TELEGRAM_BOT_TOKEN=
    TELEGRAM_WEBHOOK_SECRET=
    ADMIN_CHAT_ID=
    MONITORING_WEBHOOK_SECRET=
    CRON_SECRET=
    CS_AGENT_MODE=approval
    CORE_API_URL=https://ai-commerce-os-core-api.vercel.app
    ACE_GEAR_STORE_URL=

    # Supabase (DB only)
    SUPABASE_URL=
    SUPABASE_SERVICE_ROLE_KEY=

    # Cloudinary (Media Staging + Auto-Cleanup)
    CLOUDINARY_CLOUD_NAME=
    CLOUDINARY_API_KEY=
    CLOUDINARY_API_SECRET=
    CLOUDINARY_ARABIC_FONT=Cairo-Bold.ttf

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

    # Meta Integration (Deferred — Ready When Linking FB Page + IG Business)
    META_APP_ID=
    META_APP_SECRET=
    META_PAGE_ID=
    META_IG_ACCOUNT_ID=
    META_PAGE_ACCESS_TOKEN=
    META_ACCESS_TOKEN=
    META_AD_LIBRARY_TOKEN=
    META_VERIFY_TOKEN=

    # Shipping (Deferred)
    BOSTA_API_KEY=
    JT_API_KEY=

### Activating Meta Later (5-Minute Runbook)
1. Link the Facebook Page to an Instagram Professional/Business account and create a Business app at `developers.facebook.com`.
2. Generate a temporary User Token via Graph API Explorer with `pages_*` and `instagram_*` permissions, then run locally:

    node studio/tools/meta-token-helper.mjs "<META_APP_ID>" "<META_APP_SECRET>" "<SHORT_USER_TOKEN>"

3. In Meta Dashboard -> Webhooks, set Callback URL to `https://ai-commerce-os-core-api.vercel.app/api/webhooks/meta`, Verify Token to `META_VERIFY_TOKEN`, and subscribe to Page `messages` + `feed` and Instagram `messages` + `comments`.
4. Verify via `/meta_check` on Telegram.

---

## 8. Known Technical Debt & Next Upgrade Roadmap (Antigravity Handover)

### Known Technical Debt to Clean Up
1. **One-Off Patch Scripts:** `studio/tools/patch-*.mjs` were used during rapid iteration and should be deleted (keep active tools: `meta-token-helper.mjs`, `sync-vercel-env.mjs`, `setup-social-studio.mjs`, `wire-telegram-commands.mjs`, and `test-*.mjs`).
2. **Duplicated Fast AI Calls:** `social-brain.ts`, `meta-intelligence.ts`, and `content-ideas.ts` each implement direct Gemini Flash / Groq calls instead of sharing a unified `routeFastJson<T>()` helper inside `apps/core-api/src/lib/ai/router.ts` with centralized usage logging (`usage.ts`).
3. **Large Monolithic Handler:** `apps/core-api/src/lib/social/telegram-ops-handler.ts` handles ops, social, meta, and studio triggers in one file and should be split into modular command handlers (`commands/ops.ts`, `commands/social.ts`, `commands/meta.ts`).
4. **Hardcoded Default Client:** `"ace-gear"` is still hardcoded as default `client_id` in several social handlers instead of dynamically reading an active brand context.
5. **External Storefront Note:** Monitoring detected ~2.5s `MISS` SSR latency on `Ace Gear Store` (`/ar`); enabling Next.js ISR/caching is tracked separately in the `ace-gear-store` repository.

### Prioritized 4-Phase Roadmap
- **Phase 1 — Clean Architecture & Unified AI Router:** Remove `studio/tools/patch-*.mjs`, unify fast JSON/text routing + usage telemetry in `lib/ai/router.ts`, and split `telegram-ops-handler.ts` cleanly.
- **Phase 2 — Intelligence Upgrade (Dynamic Skill Router):** Distill high-value frameworks from local `.agents/skills/` (competitor profiling, market gap analysis, ad concepts, irresistible offers, CRO, copywriting/humanizer) into compact TS modules (`<= 400` words each) and build `lib/ai/skills/router.ts` to inject only the 1–2 relevant skills per command.
- **Phase 3 — True Multi-Tenancy (`/brand`):** Central Brand Registry supporting `ace-gear`, `am-elixir`, and future clients + Telegram `/brand [client_id]` switcher persisted per admin chat in Supabase with strict `client_id` isolation.
- **Phase 4 — Lightweight RTL Admin Dashboard:** Dark-mode Arabic dashboard under `apps/core-api/src/app/dashboard/` (cookie-protected via `MONITORING_WEBHOOK_SECRET`) displaying brand switcher, live server/AI health, visual social queue approvals, comment objection radar, and low-stock alerts.