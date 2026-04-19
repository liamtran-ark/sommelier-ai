# Nhà Chát AI Sommelier

## What this is

AI wine consultant chatbot for **Nhà Chát** (Vietnamese wine retailer at nha-chat.com). Deployed on Vercel at **thechathouse.vn**. Current version: **V2.7**.

## Tech stack

- **Next.js 16.2.0** (Turbopack) / React 19 / TypeScript / Tailwind CSS 4
- **AI backend**: Google Gemini (`gemini-3-flash-preview`) via `@google/generative-ai` SDK
- **Database**: Neon Postgres via `@neondatabase/serverless` (question logging)
- **Deployment**: Vercel (manual `vercel --prod` from `nhachat-dify-web/`)

> **Next.js 16 has breaking changes.** Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Do not assume Next.js conventions from training data are current.

> **Tailwind CSS 4 is installed but `@tailwindcss/typography` is NOT.** The `prose` class and all `prose-*` modifiers do nothing. Markdown content is styled via `.markdown-content` in `globals.css`.

## Project structure

```
sommelier-ai/                        # Git repo root
├── nhachat-dify-web/                 # The Next.js app (Vercel project root)
│   ├── src/
│   │   ├── app/
│   │   │   ├── api/chat/route.ts     # POST handler — Gemini streaming, function calling, question logging
│   │   │   ├── dev/elicitation-preview/page.tsx  # Dev-only UI preview for ElicitationCard
│   │   │   ├── page.tsx              # Main page — multi-session chat, localStorage persistence
│   │   │   └── layout.tsx
│   │   ├── components/chat/
│   │   │   ├── ChatArea.tsx          # Core chat UI — streaming, SSE parsing, elicitation wiring
│   │   │   ├── ElicitationCard.tsx   # Elicitation card: options, freeform row, skip. Renders in bottom input slot.
│   │   │   ├── MessageInput.tsx      # Text input + send/stop. Hidden while elicitation is pending.
│   │   │   ├── WineCard.tsx          # Product card renderer (supports optional `reasoning` field)
│   │   │   ├── FeedbackCollector.tsx # Thumbs up/down (UI only, callback is console.log)
│   │   │   ├── SuggestedQuestions.tsx
│   │   │   ├── ProfileWizard.tsx
│   │   │   └── PairingWizard.tsx
│   │   ├── lib/
│   │   │   ├── db.ts                 # Neon client (exports sql tagged template)
│   │   │   ├── log-question.ts       # Fire-and-forget INSERT to questions table
│   │   │   └── utils.ts
│   │   └── types/chat.ts             # Message discriminated union (TextMessage | ElicitationMessage)
│   ├── scripts/
│   │   ├── db-init.mjs              # One-shot schema applier
│   │   └── migrations/001_init.sql  # questions table DDL
│   ├── docs/ANALYTICS.md            # SQL cheatsheet for campaign + elicitation analysis
│   ├── .env.example                 # Committed template for required env vars
│   └── .env.local                   # Local env (gitignored) — pull via `vercel env pull`
```

## Key architecture decisions

### API route (`route.ts`)
Uses the Gemini SDK unconditionally. The env var `NEXT_PUBLIC_DIFY_API_KEY` is a legacy name — it holds the Gemini key. Rename is a follow-up coordinated with deploy.

### System prompt (hardcoded in `route.ts`)
`SOMMELIER_SYSTEM_PROMPT` contains, in priority order:
- **Language rule (highest priority):** Always respond in the user's language for the entire session — including after elicitation option taps. Never switch mid-conversation.
- **Signal taxonomy (V2.6):** HIGH/MEDIUM/LOW classification on every message drives immediate response vs. elicitation
- **Product surfacing law:** Whenever a catalog wine name is mentioned, a `<product_card>` tag must immediately follow — no exceptions, no section headers before the card
- **Full 24-wine catalog** with IDs, prices, links, images, tasting notes
- **Elicitation rules (V2.7):** `ask_elicitation_question` instructions, 2/3/0 question budget, signal-priority ordering (occasion/pairing → budget → taste), language matching for question and option labels, allowed on Turn 1 for LOW/MEDIUM signal

### Gemini config
- Model: `gemini-3-flash-preview`
- Thinking disabled: `thinkingConfig: { thinkingBudget: 0 }` (latency optimization)
- Output cap: `maxOutputTokens: 4096`
- Both set via `generationConfig` with `as any` cast (SDK types don't cover these fields yet)

### Elicitation (V2.7 — feature-flagged)
- Controlled by `ENABLE_FUNCTION_CALL_ELICITATION=true` env var (default off in prod)
- When enabled: `ELICITATION_TOOL` (`ask_elicitation_question`) registered with Gemini; streaming loop detects `chunk.functionCalls()` and emits `event: "elicitation_question"` SSE events
- `ElicitationQuestion` payload: `question`, `question_type`, `options[]`, `allow_freeform`, `skippable`
- **ElicitationCard renders in the bottom input slot** (replaces MessageInput while pending). Not rendered inline in the chat stream.
- `pendingElicitation` = last unanswered `ElicitationMessage` in state — derived in the render, drives the bottom-slot swap
- `onSelect` passes both `value` (internal) and `label` (display text). The `label` is what gets shown in the user bubble and sent to Gemini — not the `value`.
- Submit handlers: `handleElicitationSelect` (source: `elicitation_option`), `handleElicitationFreeform` (source: `elicitation_freeform`), `handleElicitationSkip` (source: `elicitation_skip`, sends `"[Quý khách bỏ qua câu hỏi này]"` to model, stores `"[skipped]"` locally)
- ElicitationMessage entries are UI-only — filtered out of history sent to Gemini
- Mid-interrupt: unanswered cards auto-dismiss when a new user message is sent

### Message type system (`types/chat.ts`)
Discriminated union: `Message = TextMessage | ElicitationMessage`
- `TextMessage`: `role: "user" | "assistant"`, `content`, optional `productCards`, `suggestedQuestions`
- `ElicitationMessage`: `role: "elicitation"`, `payload: ElicitationQuestion`, `answered`, `answer?`
- Type guards: `isElicitation(msg)`, `isText(msg)` in ChatArea

### Streaming + product card parsing
- SSE streaming: Gemini → Vercel function → browser
- `parseAssistantResponse` in ChatArea strips `<product_card>` JSON tags → renders as WineCard components below the message bubble
- Unclosed tags suppressed during streaming to prevent raw JSON leaks
- `reasoning` field in product card is optional — included only on final BƯỚC 3 recommendations, not mid-elicitation previews

### Markdown rendering
- ReactMarkdown renders assistant message content
- Styled via `.markdown-content` CSS class in `globals.css` — explicit CSS for `p`, `ul`, `li`, `strong`, `a`, headings
- Do NOT use `prose` or `prose-*` Tailwind classes — the typography plugin is not installed

### Session persistence
- Chat sessions stored in browser `localStorage`
- Writes skipped while streaming (`isLoading`), committed on stream end
- ElicitationMessage entries persist (answered cards re-render locked after reload)

### Question logging (Neon Postgres)
- Every user message INSERT'd fire-and-forget
- Captures: question, source, session_id, msg_num, profile fields, user_agent, referrer
- Sources: `direct`, `shortcut`, `suggested_question`, `pairing_wizard`, `profile_welcome`, `elicitation_option`, `elicitation_freeform`, `elicitation_skip`
- Analysis queries in `docs/ANALYTICS.md` (includes elicitation analytics section)

## Environment variables

```
NEXT_PUBLIC_DIFY_API_KEY=          # Gemini API key (legacy name, rename pending)
DATABASE_URL=                      # Neon Postgres (pooled)
DATABASE_URL_UNPOOLED=             # Neon Postgres (for migrations)
ENABLE_FUNCTION_CALL_ELICITATION=  # true to enable elicitation cards (default: false)
```

Pull from Vercel: `vercel env pull .env.local`

## Commands

```bash
cd nhachat-dify-web
npm run dev -- -p 4000                              # Local dev (elicitation off)
ENABLE_FUNCTION_CALL_ELICITATION=true npm run dev -- -p 4000  # With elicitation enabled
npm run build                                       # Production build
vercel --prod --yes                                 # Deploy to production
node --env-file=.env.local scripts/db-init.mjs      # Apply DB schema
```

## Deployment notes

- Vercel project root is `nhachat-dify-web/`, not the repo root
- GitHub auto-deploy is broken (Root Directory not configured on Vercel dashboard). Deploy manually via `vercel --prod`
- To fix auto-deploy: Vercel Settings → General → Root Directory → `nhachat-dify-web`

## Known limitations / follow-up items

- `ENABLE_FUNCTION_CALL_ELICITATION` not yet set to `true` in Vercel prod — add to Vercel env vars before enabling
- `NEXT_PUBLIC_DIFY_API_KEY` rename → `GEMINI_API_KEY` pending (coordinated with Vercel env vars)
- `FeedbackCollector` thumbs up/down is UI-only — `handleFeedback` only does `console.log`
- Product catalog is hardcoded in the system prompt — no dynamic catalog API
- No auth on the chat endpoint
- `elicitation_question_type` not logged to Neon — skip-rate-by-type queries need a schema migration (see `docs/ANALYTICS.md`)
