# AI assistant (removed)

The app has no assistant of its own since 13-12 (ADR 0077, #589): the chat (`/ai`, its window on every page, Ask AI on a right-click or a chart's ⓘ) and its settings page (`/admin/ai`) are gone (#590), and so are Record papers' photo reader and the plan files' AI readers (#591). `/` opens the first screen the person sees and the menu is Tracking, Planning, Setup (ADR 0078).

The project's Claude does that work through the app's API (ADR 0076, [API](api.md)): the same tools, the same `propose_*` cards decided through the screens' own writes (ADR 0061), as the account its token works as. The token is the only gate: the account's screens and rights decide which tools are open to it.

What stays in the app:
- **The tools and the cards** (`lib/server/ai/tools`, `lib/server/ai/actions.ts`, `AiAction`), `runViaAi` and the AI mark in Change history: they are the API.
- **The inbox** (`/inbox`, the bell): the morning alert and the week's summary, and what Claude sends.
- **WhatsApp** ([WhatsApp](whatsapp.md)): a registered number's photo is kept as a waiting paper that Hermes records through the API (ADR 0079, #592).

The chat's tables (`AiConversation`, `AiMessage`, `AiUsage`, `AiFeedback`, `AiAccess`) were dropped and `AiSettings` became `AppState` (the clock's minute, the morning alert's day, `ai_reader`'s password), with the Anthropic SDK and the model evaluations (#593, migration `20261223090000_drop_chat_tables`); their past changes stay in Change history. How the assistant worked before: `git log -- docs/features/12-ai-assistant.md`.
