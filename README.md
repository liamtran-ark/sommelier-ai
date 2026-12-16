# Nhà Chát AI Sommelier

An AI wine consultant chatbot for **Nhà Chát**, a Vietnamese wine retailer ([nha-chat.com](https://www.nha-chat.com)). It runs in production at **thechathouse.vn**.

A customer opens the chat and describes what they need — a bottle for a steak dinner, a gift, something easy for a beginner. The bot replies in the customer's own language, asks a couple of targeted questions when the request is vague, and eventually recommends specific bottles from a fixed 24-wine catalog, rendered as clickable product cards that link back to the store. Every conversation is logged to Postgres so the team can read transcripts and analyze what customers actually ask for.

The whole product is one Next.js app plus one Gemini API call per turn. There is no vector store, no RAG, no separate backend. **The catalog and all consulting behavior live inside a single hardcoded Vietnamese system prompt** in `src/app/api/chat/route.ts` — if you want to change what the bot does, that file is almost always where you go.

---

## Table of contents

- [Feature tour](#feature-tour)
- [Tech stack](#tech-stack)
- [Repo layout](#repo-layout)
- [Setup from scratch](#setup-from-scratch)
- [Environment variables](#environment-variables)
- [How a message flows end to end](#how-a-message-flows-end-to-end)
- [Prompt & conversation design](#prompt--conversation-design)
- [Frontend architecture](#frontend-architecture)
- [Data model & analytics](#data-model--analytics)
- [Admin transcript viewer](#admin-transcript-viewer)
- [Deployment](#deployment)
- [Local testing](#local-testing)
- [Historical artifacts in the repo root](#historical-artifacts-in-the-repo-root)

---

## Feature tour

| Feature | Where it lives | Notes |
|---|---|---|
| Landing page | `app/page.tsx` + `components/landing/` | `/`. Scroll scene in three.js; every button opens the Zalo OA (`ZaloLink.tsx`). Without WebGL2 it falls back to a plain page. The AI chat lives at `/chat` and nothing links to it for now. |
| Streaming chat | `ChatArea.tsx` + `api/chat/route.ts` | Server-Sent Events, token by token. Stop button aborts mid-stream. |
| Product cards | `WineCard.tsx` | The model emits `<product_card>{...json...}</product_card>` inline; the client strips the tags and renders cards below the bubble. |
| Elicitation cards | `ElicitationCard.tsx` | Tappable multiple-choice question cards, driven by a Gemini **function call**. Behind a feature flag. |
| Multi-session history | `chat/page.tsx` + `Sidebar.tsx` | Sessions persist in `localStorage`. No accounts, no server-side session store. |
| Taste profile wizard | `ProfileWizard.tsx` | 3 questions (intensity / sweetness / occasion). Answers get sent as `inputs` on every subsequent request. |
| Food pairing wizard | `PairingWizard.tsx` | Builds a "what wine goes with X" message from a category + cooking method. |
| Suggested shortcuts | `ChatArea.tsx` (`HARDCODED_QUESTIONS`) | Five canned opener questions on the empty state. |
| Transcript logging | `lib/log-message.ts` | Both sides of every conversation → Neon Postgres. |
| Admin viewer | `/admin`, `/admin/[id]` | Bearer-token gated. Browse conversations, read transcripts, copy as markdown. |
| Session replay | `layout.tsx` | Microsoft Clarity (project `x02vw7q5iy`), loaded via `next/script`. |
| Thumbs up/down | `FeedbackCollector.tsx` | **UI only.** `handleFeedback` just does `console.log` — nothing is persisted. |

The entire customer-facing UI is in Vietnamese, but the bot mirrors whatever language the customer writes in (an English message gets an English answer, including the elicitation card labels).

---

## Tech stack

| Layer | Choice | Version |
|---|---|---|
| Framework | Next.js (App Router, Turbopack) | `16.2.0` |
| UI | React + TypeScript | `19.2.4` / `5.x` |
| Styling | Tailwind CSS | `4.x` (via `@tailwindcss/postcss`) |
| Animation | framer-motion | `12.x` |
| 3D (landing page only) | three | `0.180.0` |
| Icons | lucide-react | `0.577.x` |
| Markdown | react-markdown | `10.x` |
| LLM | Google Gemini `gemini-2.5-flash` via `@google/genai` | `2.7.x` |
| Database | Neon Postgres via `@neondatabase/serverless` | `1.0.x` |
| Hosting | Vercel (function region pinned to `sin1`) | — |

Two things that will trip you up if you assume otherwise:

> **Next.js 16 is not the Next.js in your muscle memory.** Dynamic route params are `Promise`-wrapped (`params: Promise<{id: string}>`), among other breaking changes. When in doubt, read `node_modules/next/dist/docs/`.

> **`@tailwindcss/typography` is NOT installed.** The `prose` and `prose-*` classes do nothing. Markdown is styled by the hand-written `.markdown-content` rules in `src/app/globals.css`. Adding `prose` to fix spacing will silently do nothing.

---

## Repo layout

The git repo root is **not** the app root. The Next.js app lives one level down in `nhachat-dify-web/`, and Vercel's "Root Directory" setting points at it. (The `dify` in the name is a fossil — an early version used [Dify](https://dify.ai) as the AI backend. That code path was ripped out; only the name and one env var name survive.)

```
sommelier-ai/                    # git repo root — you deploy from HERE
├── README.md                    # this file
├── nhachat-dify-web/            # the Next.js app — you run npm commands HERE
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx                     # landing page (/)
│   │   │   ├── chat/page.tsx                # AI chat (/chat): session state, localStorage, device-id bootstrap
│   │   │   ├── layout.tsx                   # fonts (Inter + Playfair), MS Clarity script
│   │   │   ├── globals.css                  # brand design tokens + .markdown-content styles
│   │   │   ├── api/chat/route.ts            # ★ THE BRAIN: system prompt, catalog, Gemini call, SSE, logging
│   │   │   ├── api/admin/conversations/     # admin JSON API (list + single transcript)
│   │   │   ├── admin/                       # admin UI (list page + transcript page)
│   │   │   └── dev/elicitation-preview/     # dev-only sandbox for the ElicitationCard
│   │   ├── components/
│   │   │   ├── landing/                     # landing page: styles, Zalo button, three.js scene (scene/)
│   │   │   ├── Sidebar.tsx                  # session list, new-chat, health disclaimer
│   │   │   ├── chat/ChatArea.tsx            # ★ THE UI CORE: SSE parsing, streaming, elicitation wiring
│   │   │   ├── chat/WineCard.tsx            # product card
│   │   │   ├── chat/ElicitationCard.tsx     # question card (options / freeform / skip)
│   │   │   ├── chat/MessageInput.tsx        # textarea + send/stop
│   │   │   ├── chat/ProfileWizard.tsx       # taste profile modal
│   │   │   ├── chat/PairingWizard.tsx       # food pairing modal
│   │   │   ├── chat/SuggestedQuestions.tsx  # chip row (currently unused by ChatArea)
│   │   │   ├── chat/FeedbackCollector.tsx   # thumbs up/down (no-op)
│   │   │   └── admin/                       # admin layout + toolbar (search, date range, device filter)
│   │   ├── lib/
│   │   │   ├── db.ts                        # Neon client — exports `sql` (null if DATABASE_URL unset)
│   │   │   ├── log-message.ts               # INSERT into `messages` (all 4 roles)
│   │   │   ├── log-question.ts              # INSERT into `questions` (legacy, still active)
│   │   │   ├── device-id.ts                 # anonymous per-browser UUID
│   │   │   ├── admin-auth.ts                # Bearer token check
│   │   │   ├── transcript-export.ts         # transcript → markdown (admin copy button)
│   │   │   ├── format-time.ts               # "3m ago" helpers for admin
│   │   │   ├── fetch-json.ts                # fetch wrapper that survives HTML error pages
│   │   │   └── utils.ts                     # cn() — clsx + tailwind-merge
│   │   └── types/chat.ts                    # Message discriminated union
│   ├── scripts/
│   │   ├── db-init.mjs                      # applies migrations/*.sql in order (idempotent)
│   │   ├── migrations/001_init.sql          # `questions` table
│   │   ├── migrations/002_messages.sql      # `messages` table
│   │   └── latency-test.sh                  # curl-based TTFT / total latency benchmark
│   ├── docs/ANALYTICS.md                    # SQL cheatsheet for the logged data
│   ├── vercel.json                          # pins the function to sin1 (Singapore)
│   └── .env.example                         # env var template
└── (assorted historical artifacts — see the last section)
```

Two files carry almost all the complexity: **`api/chat/route.ts`** (684 lines, ~60% of which is the Vietnamese system prompt) and **`chat/ChatArea.tsx`** (637 lines). Read those two and you understand the product.

---

## Setup from scratch

This assumes you're standing up your own instance with your own accounts — no access to the existing Vercel project or Neon database needed.

### Prerequisites

- Node.js 20+ (Next 16 requires it)
- A **Google Gemini API key** — free tier is fine to start: https://aistudio.google.com/apikey
- A **Neon Postgres database** (free tier is fine): https://neon.tech — optional, but without it nothing gets logged

### 1. Clone and install

```bash
git clone https://github.com/markus-404/sommelier-ai.git
cd sommelier-ai/nhachat-dify-web
npm install
```

### 2. Create `.env.local`

Copy the template and fill it in:

```bash
cp .env.example .env.local
```

```bash
# .env.local
DIFY_API_KEY=your-gemini-api-key-here      # yes, "DIFY" — see the note below
DATABASE_URL=postgresql://...              # Neon pooled connection string
DATABASE_URL_UNPOOLED=postgresql://...     # Neon direct connection string (for migrations)
ENABLE_FUNCTION_CALL_ELICITATION=true      # elicitation cards on/off
ADMIN_TOKEN=some-long-random-string        # anything you like; you'll type it into /admin
```

> **About the key name.** The route reads `process.env.DIFY_API_KEY || process.env.NEXT_PUBLIC_DIFY_API_KEY` (`route.ts:506`). Production still uses the `NEXT_PUBLIC_` variant for historical reasons. **Use `DIFY_API_KEY` (no prefix) for anything new** — `NEXT_PUBLIC_*` vars are inlined into the browser bundle by Next.js, and an API key has no business being there. The key is only ever used server-side, so the plain name is strictly safer. Renaming the production var to `GEMINI_API_KEY` is an open cleanup task.

The app degrades gracefully without a database: `lib/db.ts` exports `sql = null` when `DATABASE_URL` is missing, and every logger no-ops. Chat works; nothing is recorded; `/admin` returns a 500 explaining the DB isn't configured.

### 3. Create the database schema

```bash
node --env-file=.env.local scripts/db-init.mjs
```

This applies every file in `scripts/migrations/` in sorted order. It's idempotent (all DDL is `IF NOT EXISTS`), so re-running is safe. To add a migration later, drop a `003_*.sql` file in that directory and re-run.

> A comment inside `001_init.sql` refers to `npm run db:init`. **That script doesn't exist** — the only npm scripts are `dev`, `build`, `start`, `lint`. Use the `node --env-file=` command above.

### 4. Run it

```bash
npm run dev -- -p 4000
```

Open http://localhost:4000 for the landing page and http://localhost:4000/chat for the AI chat. The admin viewer is at http://localhost:4000/admin (it will prompt for the `ADMIN_TOKEN` you set).

---

## Environment variables

| Variable | Required | What it does |
|---|---|---|
| `DIFY_API_KEY` | **Yes** | Google Gemini API key. Misleading legacy name; checked first. |
| `NEXT_PUBLIC_DIFY_API_KEY` | Fallback | Same key, older name. Still what production uses. Prefer the one above. |
| `DATABASE_URL` | No | Neon pooled connection string. Without it, all logging silently no-ops. |
| `DATABASE_URL_UNPOOLED` | No | Neon direct connection. Only used by `scripts/db-init.mjs`. |
| `ENABLE_FUNCTION_CALL_ELICITATION` | No | `"true"` enables elicitation cards. Anything else = prose-only mode. Default off. |
| `ADMIN_TOKEN` | For `/admin` | Bearer token for the admin UI + API. `/admin` 500s without it. |
| `SITE_URL` | No | Address used in the link previews on Zalo and Facebook. Read at build time. Default `https://thechathouse.vn`; set it on a preview site. |

Without `DIFY_API_KEY` the chat endpoint returns a 500 with a polite Vietnamese maintenance message.

---

## How a message flows end to end

This is the wiring you'll want in your head before changing anything.

```mermaid
sequenceDiagram
    participant U as User
    participant CA as ChatArea.tsx
    participant API as /api/chat/route.ts
    participant G as Gemini (@google/genai)
    participant DB as Neon Postgres

    U->>CA: types a message / taps a card
    CA->>API: POST {message, history, conversationId, deviceId, source, inputs}
    API->>DB: logQuestion() + logMessage(role:user)   [fire-and-forget]
    API->>G: generateContentStream(systemInstruction + catalog, history, tools?)
    loop each streamed chunk
        G-->>API: text token  -or-  functionCall
        API-->>CA: SSE  data: {event:"message", answer}
        API-->>CA: SSE  data: {event:"elicitation_question", payload}
        CA->>CA: coalesce into one render per animation frame
    end
    API->>DB: logMessage(role:assistant) + one row per product_card
    CA->>U: renders markdown bubble + WineCards + (maybe) an ElicitationCard
```

**Request body** (`ChatArea.handleSendMessage`):

```jsonc
{
  "message": "tư vấn vang cho bò bít tết tối nay 800k",
  "source": "direct",            // provenance tag — see the sources table below
  "history": [...],              // prior user/assistant turns; server keeps only the last 10
  "conversationId": "gemini",    // ⚠️ literally this string after turn 1 — see the bug note
  "deviceId": "uuid-v4",         // anonymous per-browser id
  "user": "webapp-user",         // vestigial, unused
  "inputs": { "user_intensity": "bold", "user_sweetness": "dry", "user_occasion": "party" }
}
```

**Response**: a `text/event-stream` of `data: {...}\n\n` lines. Three event types:

| Event | Payload | Client behavior |
|---|---|---|
| `message` | `{answer: "...token..."}` | Appended to the assistant buffer, re-parsed, re-rendered. |
| `elicitation_question` | `{payload: ElicitationQuestion}` | Commits the prose so far, then appends a card to the message list. |
| `error` | `{message: "..."}` | Replaces the assistant bubble with a friendly Vietnamese apology. |

**Gemini call configuration** (`route.ts`):

- `thinkingConfig: { thinkingBudget: 0 }` — reasoning disabled. This is the single biggest latency lever; turning it on will noticeably slow first-token time.
- `maxOutputTokens: 4096`
- `export const maxDuration = 60` — route segment config, so a long recommendation can't get killed mid-stream.
- Transient failures (503 / 429 / "overloaded") retry up to twice with a short backoff **before** any tokens are sent, then fall back to a friendly message. Raw SDK errors are never shown to the customer.

**Two performance mechanisms you should not accidentally break:**

1. **Context caching** (`getCachedContentName`). The ~6.5K-token prompt+catalog is byte-identical on every request, so it's cached via `ai.caches.create` with a 1-hour TTL. The invariant: **cache creation is never on the request's critical path.** On a miss it returns `null`, the caller sends the prompt inline for that turn, and creation kicks off in the background. No user ever waits on it. When the cache *is* warm, `systemInstruction` and `tools` come from `cachedContent` and must **not** also be passed inline.

2. **rAF render throttle** (`ChatArea.scheduleFlush`). Token-by-token SSE updates are coalesced into one React commit per animation frame. Without it, every single token re-ran the product-card regex parse and a full ReactMarkdown re-render — O(n²) over the response, and the main cause of mid-stream jank on cheap Android phones. A final synchronous flush runs on stream end, because rAF is paused when the tab is backgrounded.

**Client disconnect** is handled deliberately: when the user closes the tab mid-stream, `req.signal` aborts, a `clientGone` flag stops consuming the Gemini stream (saving tokens), and the `finally` block still persists whatever partial transcript arrived.

---

## Prompt & conversation design

Everything the bot "knows" and every rule it follows is the `SOMMELIER_SYSTEM_PROMPT` template literal in `route.ts` (lines ~95–330), written in Vietnamese. **This is the product.** Most feature work here is prompt work, not code.

### The 3-step consulting flow (BƯỚC 1 → 2 → 3)

The prompt models a real sommelier's conversation and forbids skipping steps:

- **BƯỚC 1 — Discovery.** Classify the customer's signal strength, then respond accordingly. Product cards only on a HIGH signal.
- **BƯỚC 2 — Style direction.** Educate: name 1–2 *styles* of wine that suit them, each with one representative product card. Deliberately not an exhaustive list.
- **BƯỚC 3 — Detailed recommendation.** At most 3 specific bottles, **sorted by price high → low**, with tasting notes, food pairing, serving tips, and an upsell (crystal glasses / decanter).

### The signal taxonomy

Every incoming message is classified, and the classification decides whether the bot answers immediately or asks a question first:

| Signal | Example | Behavior |
|---|---|---|
| **HIGH** | Names a specific bottle, grape, or occasion ("Barolo", "steak dinner, 800k") | Answer directly. Render product cards. Never ask an elicitation question. |
| **MEDIUM** | General knowledge question ("what's the difference between red and white?") | Answer warmly and briefly. **No** product cards. |
| **LOW** | Greeting, small talk ("hi") | Short warm reply. No cards, no lecture, no forms. |

There's also an **interrupt rule**: if the customer names a bottle at any point, the bot drops whatever step it was on and answers about that bottle.

### The product surfacing law

The single most load-bearing formatting rule: **any time the model mentions a wine that exists in the catalog, it must immediately emit a `<product_card>` tag for it** — no section headers in between, no exceptions. This is what makes the chat feel like a store rather than a chatbot. Generic phrases ("red wine", "Italian wine") don't trigger it; only a direct catalog-name match does.

Card syntax:

```
<product_card>{"name":"...","price":"...","image":"...","type":"...","description":"...","origin":"...","link":"...","reasoning":"..."}</product_card>
```

`reasoning` is **optional** — a one-sentence personalized justification, included only on final (BƯỚC 3) recommendation cards, omitted on preview cards.

### The catalog

24 wines, stored as a pipe-delimited table inside the prompt (`Id|Name|Price|Origin|Type|Link|Image|Key Profile`). Italy, France, and Chile; 250,000 ₫ to 2,320,000 ₫.

**To change the catalog, you edit the prompt.** There is no catalog API, no database of products, no CMS. Prices, links, and image URLs are all literal strings in `route.ts`, scraped from the live store. They can and do go stale — a past commit was literally "correct all 24 product catalog entries against live nha-chat.com".

### Elicitation (Gemini function calling)

Instead of asking "what's your budget?" in prose and hoping for a parseable answer, the model calls a function — `ask_elicitation_question` — and the UI renders a tappable card.

- **Feature-flagged** on `ENABLE_FUNCTION_CALL_ELICITATION`. Off = prose-only. When the flag is off, `buildSystemInstruction(false)` *slices the elicitation block out of the prompt* (marker-based, using the `BƯỚC 2 MỞ RỘNG` / `BƯỚC 2: PHÂN TÍCH` headers as bounds), so the model doesn't try to call a tool that isn't bound. Belt and suspenders: both the client and the server strip any `ask_elicitation_question{...}` text that leaks into prose anyway.
- **Payload** (`ElicitationQuestion` in `types/chat.ts`): `question`, `question_type` (`occasion | pairing | budget | taste | other`), 2–5 `options` (each `{label, value}`), `allow_freeform`, `skippable`. Both server (`validateElicitationPayload`) and client validate it independently; malformed payloads are dropped, not rendered.
- **The 2/3/0 budget rule**: aim for exactly **2** questions per session; hard ceiling of **3**; floor of **0** if the customer already gave enough to recommend confidently.
- **Priority order**: food or occasion (at least one is mandatory) > budget > taste (usually skippable).
- **Language matching**: the question text *and* every option label must be in the customer's language. Mixing languages within one card is explicitly forbidden.

> ⚠️ **Known inconsistency, worth fixing.** Three places disagree about whether the bot may ask a question on turn 1: the tool declaration says *"Never call on turn 1"* (`route.ts:~40`), the prompt says *"from turn 2 onward"* (line 191), and eight lines later the same prompt says *"on turn 1, only call if the signal is LOW or MEDIUM"* (line 205). The model resolves this nondeterministically, which is why turn-1 behavior looks inconsistent in testing. Pick one rule and make all three agree.

### Editing the prompt safely

- It's one giant template literal — **backticks and `${` inside it will break the build.** Vietnamese text is safe; be careful pasting anything containing code.
- Changing the prompt invalidates nothing automatically: the context cache keys on content, so a new prompt just creates a new cache entry on the next cold request.
- The `ELICITATION_BLOCK_START` / `ELICITATION_BLOCK_END` string constants must keep matching the actual headers in the prompt, or the flag-off slicing silently stops working.
- Prompt changes have no tests. Verify by hand against the signal taxonomy: a greeting, a knowledge question, and a "steak + budget" request should produce three visibly different response shapes.

---

## Frontend architecture

### The message type union

`types/chat.ts` defines a discriminated union — this is the backbone of the chat state:

```ts
type Message = TextMessage | ElicitationMessage

TextMessage       = { id, role: "user" | "assistant", content, productCards?, suggestedQuestions? }
ElicitationMessage = { id, role: "elicitation", payload, answered, answer? }
```

`ChatArea` narrows with the `isText()` / `isElicitation()` type guards. Two rules that matter:

- **Elicitation messages are UI-only.** They are filtered out of the `history` sent to Gemini. The customer's *answer* goes back to the model as an ordinary user turn.
- **The `label` is what travels, not the `value`.** When a customer taps an option, the human-readable label is what appears in their chat bubble and what's sent to the model.

### Where the elicitation card renders

Not inline in the message stream — **in the bottom input slot, replacing `MessageInput` while a question is pending.** `pendingElicitation` is derived during render as "the last unanswered elicitation message". If the customer ignores the card and types a message instead, the card auto-dismisses (marked answered with `"[user responded via chat instead]"`).

Three submit paths, each tagged with a different `source` for analytics: tapping an option (`elicitation_option`), typing in the freeform row (`elicitation_freeform`), and skipping (`elicitation_skip` — which sends the literal sentinel `"[Quý khách bỏ qua câu hỏi này]"` to the model and stores `"[skipped]"` locally).

### Parsing the assistant stream

`parseAssistantResponse` runs on every flush and does four things: extract `<product_card>` JSON blocks into `productCards[]`, strip those tags from the prose, **hide any unclosed `<product_card>` tail** (so half-streamed JSON never flashes on screen), and strip leaked function-call text. The same regex is duplicated server-side in `route.ts`'s `finally` block so that what gets logged matches what gets rendered — **if you change one, change both.**

### State & storage

| Key | Store | Contents |
|---|---|---|
| `nha-chat-sessions` | localStorage | All chat sessions (id, title, messages, conversationId) |
| `nhat-chat-user-profile` | localStorage | Taste profile. Note the typo — `nhat`, not `nha`. It's load-bearing; don't "fix" it without a migration. |
| `nha-chat-device-id` | localStorage | Anonymous UUID, minted on first load |
| `admin-token` | sessionStorage | Admin bearer token |

Session writes are **skipped while streaming** (`isLoading`) and committed when the stream ends — otherwise every token would trigger a `JSON.stringify` of the entire history.

There is no server-side session store and no auth on the chat endpoint. `conversationId` is a client-managed opaque string — and it is currently **broken**; see the warning in the data model section below.

### Styling

Brand tokens are defined in the Tailwind 4 `@theme` block in `globals.css` — `--color-brand-red: #4A0E17`, `--color-brand-gold: #DAB86D`, `--color-brand-cream: #FCF6EB`, plus `wine-gradient` and `wine-card-shadow` utility classes. Fonts are Playfair Display (serif, headings) and Inter (sans, body), both loaded with the `vietnamese` subset — necessary for correct diacritics.

---

## Data model & analytics

Two tables, both append-only, both written **fire-and-forget** (a failed insert logs to console and never breaks the chat).

### `messages` — the full transcript (the one you want)

```sql
messages (
  id BIGSERIAL PK,
  created_at TIMESTAMPTZ,
  conversation_id TEXT NOT NULL,
  device_id TEXT,
  msg_num INT NOT NULL,
  role TEXT CHECK (role IN ('user','assistant','elicitation','product_card')),
  content TEXT,
  metadata JSONB,
  UNIQUE (conversation_id, msg_num)
)
```

Four row types per conversation: the customer's message, the assistant's cleaned prose, one row per elicitation card shown (full payload in `metadata.payload`), and one row per product card rendered (full card JSON in `metadata.card`).

Details worth knowing:

- **`msg_num` is assigned inside the INSERT** via `COALESCE((SELECT MAX(msg_num)+1 ...), 1)`. On a unique violation (`23505`) the logger retries once. Neon's HTTP driver is stateless, so advisory locks aren't available — this is the pragmatic substitute, and races are rare *provided* a conversation maps to one browser tab (but see the bug below, which breaks that assumption).
- **Conversations without an id are bucketed as `pending:${deviceId}`**, so turn-1 rows don't all collapse into one empty key.
- **Partial streams still get logged.** If the customer closes the tab mid-answer, the `finally` block persists whatever arrived. It is *not* flagged as partial — a `metadata.partial = true` flag is an open improvement.

> 🐛 **Known bug: `conversation_id` collides across all users from turn 2 onward.** This is the highest-value thing to fix in the logging path.
>
> The chain: on turn 1 the client sends an empty `conversationId`, so the server correctly logs under `pending:<deviceId>` — but the SSE payload echoes back `conversation_id: conversationId || "gemini"` (`route.ts:613`), i.e. the literal string `"gemini"`. The client stores that as the session's id (`ChatArea.tsx:318`) and sends it on every later turn. The server then takes it at face value (`route.ts:473`), so **every conversation from every device writes its turn-2-and-later rows under the single shared key `"gemini"`.**
>
> Two consequences: (1) `/admin` groups by `conversation_id`, so it shows one enormous `"gemini"` "conversation" with every user's messages interleaved, and per-conversation transcripts are only correct for turn 1. (2) `UNIQUE(conversation_id, msg_num)` now contends across *all concurrent users* instead of one tab, so the retry-once logic gives up and silently drops rows under load.
>
> The `"gemini"` literal appears to be a leftover from the Dify era, where the backend really did return a conversation id. **Gemini never assigns one** — `generateContentStream` is stateless. The fix is to mint a real conversation id client-side (a UUID, like `device-id.ts` does) and stop echoing a placeholder from the server.

### `questions` — the legacy log

Predates `messages` and still runs on every user turn. Only records the customer's side, plus provenance: `source`, `msg_num`, profile fields, `user_agent`, `referrer`. Kept for back-compat with existing analytics queries. New work should read `messages`.

The `source` column is how you tell where a message came from:

| `source` | Meaning |
|---|---|
| `direct` | Typed into the text box |
| `shortcut` | Tapped one of the 5 canned opener chips |
| `suggested_question` | Tapped a suggested follow-up |
| `pairing_wizard` | Came out of the food-pairing modal |
| `profile_welcome` | Auto-sent after completing the taste profile |
| `elicitation_option` / `elicitation_freeform` / `elicitation_skip` | The three ways to answer a question card |

### Querying it

**`nhachat-dify-web/docs/ANALYTICS.md` is the SQL cheatsheet** — ready-made queries for top organic questions, opening questions, traffic by referrer, funnel depth per session, profile-completion lift, daily volume, and elicitation engagement (skip vs. answer rate, freeform vs. option split, completion rate). Start there rather than writing queries from scratch.

Indexes exist on `(conversation_id, msg_num)`, `(device_id, created_at DESC)`, and `(created_at DESC)`.

> **There is no staging database.** Local development writes to whatever `DATABASE_URL` points at. If you point it at production, your test chats land in the production analytics table. Use your own Neon branch/database for development.

---

## Admin transcript viewer

Read real customer conversations at `/admin`. Auth is a single shared bearer token (`ADMIN_TOKEN`), typed once and held in `sessionStorage`. It's an internal tool — there's no link to it from the app, and it would need real per-user auth before you gave it to anyone outside the team.

- **`/admin`** — the 250 most recent conversations, with client-side search, a date-range filter (today / 7d / all), and a device filter (click a device id to see everything from that browser; it's a `?device=` query param, so the filtered view is linkable).

> Until the `conversation_id` bug above is fixed, this list is misleading: most real conversation content is piled into one giant `"gemini"` row. **Filter by `device_id` instead** — that field is still correct on every row, so it's currently the only reliable way to reconstruct a single customer's journey.
- **`/admin/[id]`** — the full transcript. User bubbles right-aligned in brand red, assistant bubbles left, elicitation cards as amber dashed boxes, product cards rendered as real `WineCard`s. There's a **copy-as-markdown** button (`lib/transcript-export.ts`) for pasting a conversation into Slack or a ticket.

Both admin API routes are `force-dynamic` with `Cache-Control: no-store` — they must never be cached.

---

## Deployment

Vercel, deployed manually. **There is no CI/CD — pushing to `master` does not deploy anything.**

```bash
# from the REPO ROOT (sommelier-ai/), not from nhachat-dify-web/
vercel --prod --yes
```

> **The most common deploy mistake.** The Vercel project has Root Directory set to `nhachat-dify-web`, and Vercel *appends* that to your current working directory. Run `vercel --prod` from inside `nhachat-dify-web/` and it fails with `The provided path … does not exist`, because it's looking for `nhachat-dify-web/nhachat-dify-web`. Always deploy from the repo root.

**Region.** `vercel.json` pins functions to `sin1` (Singapore). This matters more than any code optimization: the audience is in Vietnam, and the function previously ran in `iad1` (US East), so every request *and every individual SSE token* crossed the Pacific. Note that single-region pinning requires a Vercel Pro plan — if a deploy rejects the `regions` key, set the project's `serverlessFunctionRegion` in the dashboard instead.

**Environment variables** must be set in the Vercel dashboard (Project → Settings → Environment Variables) for each environment. At minimum: the Gemini key, `DATABASE_URL`, and `ADMIN_TOKEN`. Env changes only take effect on the next deploy.

---

## Local testing

There is **no test suite** — no unit tests, no integration tests, no E2E. Verification is manual. Budget for that.

```bash
npm run dev -- -p 4000    # dev server (port 3000 is usually taken)
npm run build             # production build — the closest thing to a correctness gate
npm run lint              # eslint
```

Useful tools that do exist:

- **`scripts/latency-test.sh`** — measures time-to-first-token and total response time with `curl`, across three representative prompts (one per signal level). Run it against production before and after any latency change: `./scripts/latency-test.sh https://thechathouse.vn`, or `RUNS=5 ./scripts/latency-test.sh` for averages. Ignore the first run — it pays a cold start.
- **`/dev/elicitation-preview`** — a sandbox page for iterating on `ElicitationCard` without having to coax the model into emitting a real function call.

A sensible manual smoke test after any prompt change, exercising all three signal levels:

1. `"chào em"` → short warm greeting, **no** product cards.
2. `"vang đỏ khác vang trắng thế nào?"` → an educational answer, **no** product cards.
3. `"tư vấn vang cho bò bít tết tối nay 800k"` → style direction and/or specific bottles **with** product cards.
4. Write in English → the entire reply, including any question card, should come back in English.

---

## Historical artifacts in the repo root

These sit next to the app and are **not part of the build**. They're kept for reference:

- **`Kich_ban_AI_Sommelier_V1.xlsx` / `V2.xlsx`** — the original conversation-design scripts ("kịch bản" = scenario). Business-analyst spreadsheets mapping customer intents to model answers and the rules behind them. These are the source material the system prompt was written from, and still the best artifact for understanding *why* the bot behaves as it does. `create_excel.py` / `create_excel_v2.py` are the throwaway scripts that generated them.
- **`test_gemini_key.py`, `test_openai_key.py`, `check_models.py`, `list_gemini_models.py`** — one-off scripts from the original provider bake-off (OpenAI vs. Gemini). Gemini won.
- **`html_dump.html`** (1.2 MB) — a raw scrape of the nha-chat.com storefront, used to build the 24-wine catalog by hand.

None of it is imported by the app; deleting it would break nothing.

---

## Quick orientation for your first change

| I want to… | Go to |
|---|---|
| Change what the bot says or how it consults | `src/app/api/chat/route.ts` → `SOMMELIER_SYSTEM_PROMPT` |
| Add/edit/fix a wine, price, or link | The `CATALOG SẢN PHẨM NHÀ CHÁT` table in the same prompt |
| Change the model, temperature, token limits | The `config` object in `generateContentStream`, same file |
| Change how messages render | `src/components/chat/ChatArea.tsx` |
| Restyle the product card | `src/components/chat/WineCard.tsx` |
| Change colors/fonts | The `@theme` block in `src/app/globals.css` |
| Log something new | `src/lib/log-message.ts` + a new `scripts/migrations/003_*.sql` |
| Read what customers are actually asking | `/admin`, or the queries in `docs/ANALYTICS.md` |
