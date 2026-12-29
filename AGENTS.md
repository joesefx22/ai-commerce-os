# AI Commerce OS — Authoritative Engineering & Agent Rules

> Governing architectural contract for all developers and AI coding agents working on `ai-commerce-os`.
> `README.md` is the system overview; this file is the **non-negotiable enforcement spec**.

---

## 1. Non-Negotiable System Invariants

### 1.1 `$0` Free-Tier Survival
- **Supabase (DB ONLY — `500 MB` DB / `1 GB` Storage / `5 GB` Egress, shared org-wide with live `Ace Gear Store`):**
  - **NEVER** store videos, reels, audio, or social media assets in Supabase Storage. Keep Supabase strictly for lightweight relational rows and ops telemetry.
  - **ALWAYS** access Supabase through `getSupabaseAdmin()` in `apps/core-api/src/lib/db/supabase.ts`. **NEVER** write raw REST `fetch("${url}/rest/v1/...")` calls.
  - Always check `{ error }` on Supabase writes (`insert`, `update`, `upsert`, `rpc`) and handle failures explicitly.
- **Cloudinary (Temporary Media Staging — `25 Credits/month`):**
  - Use Cloudinary only for temporary social/Telegram media staging and branded card rendering.
  - Preserve automatic cleanup via `cleanupPostCloudinaryMedia()` on `published` and `cancelled` transitions—including any intermediate uploaded source assets (e.g., `/card` raw photo uploads).
  - **NEVER** delete shared templates under `studio-system/*`.
- **Vercel Hobby (`apps/core-api` — `maxDuration = 60`):**
  - All webhooks (`/api/webhooks/telegram`, `/api/webhooks/meta`, etc.) **MUST** verify signatures/secrets, return `200 OK` immediately, and execute AI, media, or multi-step DB work inside Next.js `after()`.
  - Every API route performing network/AI/cron/DB work **MUST** declare `export const dynamic = "force-dynamic";` and `export const maxDuration = 60;`.
  - Every outbound `fetch()` **MUST** include `signal: AbortSignal.timeout(...)`.
- **GitHub Actions (`2,000` free minutes/month budget on private repos):**
  - Keep scheduled workflows consolidated and low-frequency so total monthly billed minutes stay safely under budget (GitHub bills each job run rounded up to 1 full minute).
  - Reserve heavy compute (Remotion video rendering, CS eval suites) for `workflow_dispatch` or low-frequency schedules.

### 1.2 Deterministic Code First & Product Truth
- Inventory availability, order totals, InstaPay 4-layer verification (`verifyBankHmac` + allowed bank package + idempotency + balance reconciliation + `confirm_instapay_order_atomic`), shipping routing, and ad-budget math **MUST** execute in strict TypeScript/SQL—never rely on LLM arithmetic.
- **Product Truth Policy:** Never invent prices, discounts, specs, variants, or scarcity claims. Ground all customer replies, content ideas, campaigns, and video briefs in live Supabase views (`v_ops_inventory`, `v_ops_catalog_rich`, `v_ops_dashboard`).
- **CS Agent Context Isolation:** Customer-service agents may ONLY access 4 tools: `search_products`, `create_order`, `track_order`, `escalate_to_human`. Financial reporting remains strictly read-only.

### 1.3 Deferred Integrations Protection
- Meta Graph API (publishing, Comment-to-DM, insights, Ad Library) and shipping couriers (`Bosta`, `J&T Express`) are intentionally wired in **dry-run-safe / ready mode** awaiting live credentials.
- **NEVER** delete, stub out, or break these routes, adapters, or webhooks.
- **PERMANENT GUARD:** Always preserve the `sim_` dry-run guard (`input.commentId.startsWith("sim_")`) in `apps/core-api/src/lib/social/meta-publisher.ts` so `/sim_comment` never calls Meta Graph API even after live Meta tokens are configured.

### 1.4 UTF-8 Egyptian Arabic Integrity
- All customer-facing copy, Telegram messages, captions, and voice scripts use natural Egyptian Arabic (`ar-EG`) encoded in **UTF-8 without BOM**.
- **NEVER** corrupt Arabic strings or emojis. Do not mutate source files via PowerShell inline string quoting or ad-hoc `patch-*.mjs` regex scripts—use native UTF-8 file editors.
- Use `Africa/Cairo` timezone (`Intl.DateTimeFormat`) for scheduling and reporting; never hardcode `UTC+2` (Egypt observes DST `UTC+3` in summer).

---

## 2. Monorepo Boundaries & Folder Ownership

| Path | Ownership & Rules |
|---|---|
| `apps/core-api/` | Next.js 15 App Router backend deployed to Vercel (`pnpm` workspace member). Webhooks, crons, AI router, social automation, monitoring, and future Phase 4 `/dashboard`. Keep serverless-safe and fast. |
| `apps/video-engine/` | Remotion V3.5 (`1080x1920 @ 30fps`, React 18 — intentionally excluded from `pnpm-workspace.yaml` to isolate from Core API's React 19). Rendered on GitHub Actions via `studio-v3-render.yml`. Zero hardcoded single-brand copy. |
| `apps/android-bank-listener/` | Minimal Kotlin Android app (`NotificationListenerService` + `WorkManager` + HMAC-SHA256). Never commit `.gradle/` caches or signing keys. |
| `packages/evals/` | Customer-service regression harness (`cs-scenarios.json`, `run-evals.mjs`). Runs against `/api/evals/cs` in `evalMode: true`. |
| `studio/clients/{client_id}/` | Multi-tenant brand source of truth (`brand-profile.json`, `pronunciation.json`) for `ace-gear`, `am-elixir`, and future clients. Replaces legacy placeholder `brand-context.md`. |
| `studio/sql/` | Canonical Supabase SQL migrations and RPC definitions (`001_*.sql`, `002_*.sql`, ...). |
| `studio/benchmarks/` & `studio/skills/` | Data-driven video project manifests (`brief.json`, `script.vX.json`, `assets-manifest.json`) and Studio V3 markdown production specs. |
| `studio/tools/` | Active operational CLI tools only (`meta-token-helper.mjs`, `sync-vercel-env.mjs`, `setup-social-studio.mjs`, smoke tests). Never leave one-off `patch-*.mjs` scripts in the repo. |
| `.github/workflows/` | Scheduled ops/social crons, Remotion V3.5 cloud render, CS evals, APK build. |
| `.agents/skills/` | Gitignored local IDE/Antigravity reference library (~62 skills). **NEVER** deployed to Vercel or imported directly at runtime. Distill selected frameworks into `<= 400`-word TS modules under `apps/core-api/src/lib/ai/skills/`. |

---

## 3. Supabase & RLS Security Rules

1. **Mandatory RLS on Every New Table in `public`:**
   ```sql
   alter table public.<table_name> enable row level security;
   revoke all on table public.<table_name> from public, anon, authenticated;
   grant all on table public.<table_name> to service_role;
   ```
   Add explicit `service_role`-only policies where required; never expose internal ops/social tables to `anon` or `authenticated`.
2. **Mandatory Security Definer Hardening on RPCs:**
   - Every `security definer` function **MUST** set `set search_path = public`, `revoke all ... from public, anon, authenticated`, and `grant execute ... to service_role`.
3. **Secrets & Auth Hygiene:**
   - Never log or commit `.env`, tokens, webhook secrets, or bank credentials. Always read from `process.env.*`.
   - Webhook and cron auth checks should fail closed in production (`NODE_ENV === "production"`) if required secrets (`CRON_SECRET`, `MONITORING_WEBHOOK_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `META_APP_SECRET`, `BANK_WEBHOOK_HMAC_SECRET`) are missing.
   - Any external skill added to `.agents/skills/` must pass security review before use.

---

## 4. AI Routing, Telemetry & Skill Injection Rules

1. **Single Gateway (`apps/core-api/src/lib/ai/router.ts`):**
   - Route ALL text, JSON, and tool-calling LLM requests through `lib/ai/router.ts` (`routeAI`, `routeFastJson<T>()`, `routeFastText()`) and `lib/ai/providers.ts`.
   - **NEVER** implement raw provider `fetch` calls inside feature modules (`lib/social/*`, `lib/ops/*`, route handlers).
2. **Mandatory Telemetry (`lib/ai/usage.ts`):**
   - Every LLM/TTS/Whisper call in `apps/core-api` **MUST** record latency, tokens, and status via `logAiUsage()`.
   - In serverless routes, `await` usage logging (or schedule inside `after()`) so Vercel does not drop unawaited promises when the invocation ends.
3. **Timeout & Deduplication Discipline:**
   - Never place identical `provider:model` pairs consecutively in a fallback plan.
   - Bound cumulative fallback chain timeouts to `<= 45s` so every invocation finishes comfortably within Vercel Hobby's `60s` ceiling.
   - Truncate/sanitize large HTML, logs, or transcripts before passing to LLMs.
4. **Tiered Routing Strategy:**
   - **Fast / Classify / Structured JSON (`classify`, `fast_json`):** Gemini Flash (`gemini-2.5-flash` / `gemini-2.5-flash-lite`) <-> Groq fast models (`llama-3.3-70b-versatile` / `qwen`).
   - **Standard CS & Tool Calling (`chat_primary`, `agent_tools`):** Primary fast tool-capable models (NVIDIA NIM / Groq) with Gemini Flash fallback.
   - **Complex Strategy & Marketing (`chat_complex`, `marketing`, `heavy_analysis`):** High-reasoning models with bounded timeout fallback.
5. **Dynamic Runtime Skills (`apps/core-api/src/lib/ai/skills/`):**
   - Each runtime TS skill module **MUST** remain compact (`<= 400` words) and brand-parameterized (no hardcoded single-brand assumptions once Phase 3 Brand Registry lands).
   - Inject only the **1–2 relevant skills** per command or customer intent via the skill router to preserve token efficiency and accuracy.
   - Enforce humanizer rules: zero AI tells (`"هل تبحث عن..."`, `"تجربة استثنائية"`, `"الموضوع مش مجرد X ده Y"`, raw `**`/`#` markdown in WhatsApp/Telegram replies).

---

## 5. Coding Conventions (`apps/core-api`)

- **Strict TypeScript:** Zero `any`, zero `@ts-ignore`, explicit return types on exported functions.
- **Single Telegram Client:** All Telegram Bot API calls (`sendMessage` with automatic `<= 4000` char chunking, `sendPhoto` multipart, `sendMediaGroup` multipart, `answerCallbackQuery`, `downloadFile`) belong in `apps/core-api/src/lib/telegram.ts`—never duplicate `tgCall`/`sendText` in handlers or routes.
- **Modular Telegram Handlers:** Keep `webhooks/telegram/route.ts` as a thin verified dispatcher; organize commands in focused modules (`commands/ops.ts`, `commands/social.ts`, `commands/meta.ts`, `commands/store.ts`).
- **Idempotency & Concurrency:**
  - Deduplicate incoming Meta DMs and comments before calling LLMs or posting public/private replies.
  - Guard publish actions (`social:pub`, cron `publish-social`) with status transitions (`publishing` lock) to prevent double-publishing on double-clicks or overlapping crons.
- **Multi-Tenancy Readiness:** Accept `clientId` explicitly across social, media, AI, and shipping helpers; load brand identity, tone, shipping rules, and CTA defaults from the Brand Registry (`studio/clients/{client_id}/brand-profile.json`).

---

## 6. Mandatory Verification Gate

Before **every** commit or deployment, both commands **MUST** pass with **0 errors**:

```bash
pnpm typecheck
pnpm build:api
```

Additional targeted gates when relevant:
- **CS Agent / Prompt / Tool changes:** Run `node packages/evals/run-evals.mjs` (must achieve `>= 80%` pass rate, target `>= 90%`).
- **Video Engine (`apps/video-engine`) changes:** Run `npx tsc --noEmit` inside `apps/video-engine` and verify `qc-report.json` status is `"PASS"`.
- **SQL Migration changes (`studio/sql/`):** Verify RLS is enabled, `anon`/`authenticated` are revoked, and idempotent (`if not exists` / `create or replace`) clauses are used.
