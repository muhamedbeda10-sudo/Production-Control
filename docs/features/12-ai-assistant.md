# AI assistant (removed)

The app has no assistant of its own since 13-12 (ADR 0077, #589): the chat (`/ai`, its window on every page, Ask AI on a right-click or a chart's ⓘ) and its settings page (`/admin/ai`) are gone (#590), and so are Record papers' photo reader and the plan files' AI readers (#591). `/` opens the first screen the person sees and the menu is Tracking, Planning, Setup (ADR 0078).

The project's Claude does that work through the app's API (ADR 0076, [API](api.md)): the same tools, the same `propose_*` cards decided through the screens' own writes (ADR 0061), as the account its token works as. The token is the only gate: the account's screens and rights decide which tools are open to it.

What stays in the app:
- **The tools and the cards** (`lib/server/ai/tools`, `lib/server/ai/actions.ts`, `AiAction`), `runViaAi` and the AI mark in Change history: they are the API.
- **The inbox** (`/inbox`, the bell): the morning alert and the week's summary, and what Claude sends.
- **WhatsApp** ([WhatsApp](whatsapp.md)): until #592 a registered number's message still reaches the old chat turn on the server; with #592 a photo is kept as a waiting paper that Claude records through the API.

The chat's tables (`AiConversation`, `AiMessage`, `AiUsage`, `AiFeedback`, `AiSettings`, `AiAccess`) and the Anthropic SDK go with #593. How the assistant worked before: `git log -- docs/features/12-ai-assistant.md`.
