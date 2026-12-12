# The assistant answers on WhatsApp as the number's owner

Beda 12-12 (epic #509, spec #535; three cards: an official number in one-to-one chats, the whole assistant, voice notes later). Builds on ADR 0034 (one access matrix), ADR 0035 (server actions), ADR 0031 (feature flags) and the assistant's cards (#520: every change is a card the person approves, run as them).

Shift supervisors already photograph their papers and pass them on WhatsApp. Recording them meant opening the Plan Tracker's Read papers on a phone, signing in and uploading again; papers came in late, and a shift with production and no paper counts 0 people (ADR 0042).

## Decision

1. **WhatsApp is another way into the same assistant**, never a second one. A message runs the app chat's own turn (`lib/server/ai/turn.ts`: the access and the month's caps checked first, one question at a time per person, the same tools, the question, answer and cost kept); a card it proposes is the same `AiAction`, decided by the same `decideAiAction`. Nothing about a figure, a row or a check is written for WhatsApp.
2. **The factory has one official number on Meta's WhatsApp Cloud API**, and people write to it one to one. Groups are out: the official Groups API needs an Official Business Account and holds 8 people; an unofficial bridge breaks WhatsApp's terms and the number can be banned. The app only answers (free service messages inside the 24-hour window a person's message opens); it never starts a conversation (templates, paid) in this version.
3. **A number is a person.** The owner writes an account's WhatsApp number on Users (`User.whatsapp`, digits with the country code, one account per number). A message from a number on no account, a deactivated one, or one the `whatsapp` flag is not open to gets nothing and keeps nothing. A known number's message runs **as that person** (`actingAs`, `lib/server/auth.ts`): `getCurrentUser`, `requireCan`, the tools' access and the audit log all see them; no session cookie is read. Only the webhook's handler may enter `actingAs`, after Meta's signature (`tests/actingAs.test.ts`).
4. **The webhook's one gate is Meta's signature** (`X-Hub-Signature-256`, HMAC-SHA256 of the raw body with the app's secret, checked before the body is read). It answers 200 at once and handles each message after the answer, one after another. Its four settings are server secrets (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, Coolify only); without them the route is a 404. The access ratchet names this route as gated by the signature (`META_ONLY`), as the planner's routes are by its key.
5. **A card on WhatsApp** is a message with its title, what it changes and two reply buttons, Confirm / Reject (ids `ai:approve:<card>` / `ai:reject:<card>`). A tap decides the card as the person (their own cards only, once; stale and expired as in the app) and the outcome is answered in short Egyptian Arabic.
6. **A photo** is fetched from Meta with the token (Meta's media host only, 5 MB at most, JPEG / PNG / WebP / GIF), kept as the chat's `AiFile`, and shown to the model with that question only; the kept chat names the file instead of carrying the picture. A voice note gets "send a photo or type it" (later, with a speech-to-text service).
7. **Where it is kept:** one WhatsApp chat per person per factory day (`AiConversation.channel = whatsapp`), visible on the person's assistant page; each message taken is a `WhatsAppMessage` (Meta's id unique, so a repeated delivery is answered once), audited by the trigger, private to the assistant's SQL login.
8. **The answer's shape:** the model is told the question came from WhatsApp (short, plain text, Egyptian Arabic, no tables or links, date and shift defaulted to now and said); Markdown is made plain and a long answer split at WhatsApp's 4,096 characters.

## Considered Options

- **An unofficial WhatsApp Web bridge in the supervisors' group** (Evolution API, Baileys): reads the group they already use, costs nothing. Rejected: against WhatsApp's terms, the number can be banned without warning and recording stops with it.
- **A reseller (Twilio, 360dialog):** the same Cloud API with a mark-up and one more account. Rejected: Meta's own API is free for replies.
- **The webhook signing in as a service account and passing the person along:** every gate would see the service account, not the person. Rejected: the person's own rights must decide, as in the app.
- **Recording only on WhatsApp:** a second, narrower assistant to keep. Rejected (Beda's card): the whole assistant, the person's rights decide.

## Consequences

- Beda creates the Meta app, the number and the token himself and puts the secrets in Coolify (`docs/features/whatsapp.md`); the channel stays off until then, and for each account until the flag is opened to it.
- WhatsApp's questions count in the same AI usage and caps as the app's.
- Change history shows each message taken (by the person) and each card's write (by the person, by the assistant).
- Messages the app starts (alerts #117, the morning brief #118) need approved templates and are paid: a later decision.
