# WhatsApp papers wait for Hermes, who records them through the API

Supersedes ADR 0064 (the assistant answers on WhatsApp as the number's owner). Follows ADR 0077 (the app has no AI of its own; Claude works it through the API) and ADR 0076 (API tokens work the app as an account).

Beda 13-12 (#592, epic #589; cards "Keep WhatsApp, I pick them up" and "Record clear rows, notify me"): no model runs in the app any more, but the supervisors keep sending their papers on WhatsApp. Hermes, on the server beside the app, already relays Beda's WhatsApp (ADR 0064 item 9) and has its own scheduler and its own account; it goes over the papers every 5 minutes, day and night (Beda 13-12: automatic; was every hour), and records them through the API, as any program with a token does.

## Decision

1. **A number is a person** (kept from ADR 0064). The owner writes an account's WhatsApp number on Users (`User.whatsapp`, digits with the country code, one account per number). A message from a number on no account, a deactivated one, or one the `whatsapp` flag is not open to gets nothing and keeps nothing. A known number's message is kept **as that person** (`actingAs`, `lib/server/auth.ts`), so Change history names who sent it; only the WhatsApp channel and the API may enter `actingAs` (`tests/actingAs.test.ts`).
2. **Two ways in, one handler** (kept from ADR 0064): Meta's webhook for the factory's official number (`app/api/whatsapp`, gated by Meta's signature over the raw body; its four `WHATSAPP_*` secrets in Coolify, else 404) and, until the factory has its own SIM, the relay of Beda's own number by Hermes (`app/api/whatsapp/relay`, gated by `WHATSAPP_INBOUND_KEY`; `relay/senders` lists the numbers it passes on). Both reach `receive` in `lib/server/whatsapp/inbound.ts`. Each message is a `WhatsAppMessage` (its id unique: a repeat is taken once, and the relay is handed the same replies).
3. **A message is kept, never read, in the app:**
   - a **photo** (or a photo sent as a file) is fetched (Meta's media host only, at most 3.9 MB), its type read from its bytes (JPEG, PNG, WebP, GIF), and kept as a **waiting paper** (`WaitingPaper`: the sender, the caption, the photo's bytes, type, hash and size). The sender is told at once: «✅ استلمت الورقة رقم N، هتتسجل في التطبيق خلال دقايق.»
   - **words sent to the factory's number** (rows typed in the message) are kept the same way, as a waiting paper of kind `text`, and the sender told «✅ استلمت رسالتك رقم N…». **Words on the relay** (Beda's own number) are neither kept nor answered: they may be a personal chat, and Hermes sees Beda's chats itself.
   - a voice note, a file that is no photo, a sticker or a tap on an old card's button is answered with what to send instead; nothing is kept.
   No cards go to WhatsApp and none is decided there any more: the cards are the API's (ADR 0076).
4. **Hermes works the waiting papers through the API** as its own account (its token, its rights), every 5 minutes:
   - `GET /api/v1/papers[?state=waiting,question&after=<id>]`: the papers in those states (default both), oldest first, 100 a page (`more`: ask again after the last id), with the sender, the words and the photo's address; never the bytes.
   - `GET /api/v1/papers/<id>/image`: the photo as it came.
   - `propose_record_papers` with `waiting_paper_id` (`POST /api/v1/tools/propose_record_papers`, then `POST /api/v1/cards/<id>`): the rows Hermes read, checked as Record papers checks them; a photo is kept as the recording's paper (under its hash, so a paper recorded twice is flagged; a paper of words has none, its rows say "WhatsApp paper #N") and, once the card is approved, the recording is linked to the waiting paper (`recordingIds`). A paper still waiting or with a question takes a card, and is checked again when the card is approved; a recorded one or one marked not a paper does not.
   - `POST /api/v1/papers/<id>` `{ state, note? }`: `question` (its words in `note`: what is unclear), `recorded` (only once a recording is linked), `not-a-paper` (the photo and the words are cleared at once and the paper is closed for good; nothing personal is kept), or back to `waiting`. A note sent replaces the paper's; none keeps it.
   All four need `papers.record` on some line; each row is still checked on its own line by the card.
5. **Clear rows are recorded at once, unclear rows wait** (Beda's card): Hermes records what it reads clearly, marks the paper `question` with what it could not read and tells Beda; a wrong row is fixed or voided on the Log, as any recorded row.
6. `WaitingPaper` is audited by the trigger with the photo and the words left out (named only), and is private to the assistant's SQL login.

## Considered Options

- **The app keeps reading the photo with a model** (ADR 0064): rejected by Beda 13-12, no AI in the app.
- **A Claude scheduled task picks the papers up** instead of Hermes: rejected (coordinator 13-12): Hermes is already on the server with its own scheduler and the relay; one more agent would only duplicate it.
- **The photo kept as an `AiFile`** (as the chat kept its photos): those are the chat's, cleared after a fortnight and owned by the sender, so a card made by Hermes's account could not take them. The waiting paper keeps its own bytes.
- **The photo kept in `uploads/papers` at once:** a photo marked not a paper (a personal one, on the relay) would stay among the papers. It goes there only when a card is made on it.
- **No reply at all:** the supervisor would not know the paper came; the ack is one fixed line, no model.

## Consequences

- The WhatsApp chat turn (`lib/server/ai/turn.ts`, its model calls, caps and chats) had no caller left; its code and tables went with #593.
- A paper's figures land within the hour, not at once; the sender knows its number.
- Hermes needs an account with `papers.record` on the lines it records (and the screens those rows' lines need) and a token made on Users.
- The app has no screen of the waiting papers yet: Hermes and the API are the only way to see them.
