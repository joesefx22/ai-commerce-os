# AI Commerce OS — Master Orchestration Rules

## 1. Core Architectural Law
- **Deterministic Code First:** Inventory, order totals, InstaPay verification, Bosta shipping, and financial calculations MUST run via strict TypeScript/SQL code—never rely on LLM math or guesswork.
- **Read Context First:** Before generating any customer reply, script, UI, or design, always read `brand-context.md`.

## 2. Monorepo Boundaries
- `apps/core-api`: Next.js App Router (Webhooks, Model Router, Admin Dashboard). Keep fast (serverless-safe).
- `apps/android-bank-listener`: Minimal Kotlin app (`NotificationListenerService` + `WorkManager` + HMAC).
- `apps/video-engine`: Remotion + FFmpeg video templates (rendered via GitHub Actions).
- `packages/db`: Supabase SQL migrations, atomic stock RPCs, and read-only financial views.
- `workspace/`: Shared structured handoff folder between agents.

## 3. Inter-Agent Communication Protocol
- **Structured Handoffs Only:** Agents pass outputs via files in `workspace/` containing: (1) Objective, (2) Data/Evidence, (3) Constraints, (4) Output Artifact path.
- **Bounded Critic Loops:** Maximum **2 revision rounds** between Producer and Critic agents. If unresolved, stop and escalate to Admin via Telegram.
- **Context Isolation:** Customer-service agents ONLY access 4 tools (`search_products`, `create_order`, `track_order`, `escalate_to_human`). Financial agent is strictly **Read-Only**.

## 4. Security & Token Hygiene
- Never log or commit `.env` secrets or bank credentials.
- Any external skill added to `.agents/skills/` must pass security review before use.
- Filter large logs/HTML inputs before sending to LLMs; route simple tasks to Tier 1 (Groq), standard tasks to Tier 2 (Gemini Flash), and complex reasoning to Tier 3 (Gemini Pro / OpenRouter).
