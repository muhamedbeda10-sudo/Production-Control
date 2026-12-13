# The assistant on WhatsApp

ADR 0064, issue #535. A supervisor sends the shift paper (a photo, or typed) or a question to the factory's WhatsApp number; the assistant answers as them, with their rights, and every change comes as a card with **Confirm / Reject** buttons.

## How it works
- `app/api/whatsapp/route.ts`: Meta's webhook (GET = set-up check, POST = messages; Meta's signature checked first; 200 at once, the work after).
- `lib/server/whatsapp/inbound.ts`: one message: number → account (`User.whatsapp`), the `whatsapp` flag, then as that person (`actingAs`): a button decides its card (`decideAiAction`); a text or photo runs the assistant's turn (`lib/server/ai/turn.ts`) on today's WhatsApp chat and sends the answer and each card.
- `lib/server/whatsapp/client.ts`: settings, signature, Graph API calls (send, read + typing, fetch a photo).
- `lib/domain/whatsapp.ts`: the webhook's messages, the outgoing messages, numbers, button ids, the Arabic texts.
- `app/api/whatsapp/relay/route.ts` + `relay/senders/route.ts`, `lib/server/whatsapp/relay.ts`: the relay of a linked WhatsApp (Hermes on Beda's own number, below).
- `WhatsAppMessage`: each message taken (answered once; `via` meta / relay; status received / answered / ignored / failed; the relay's replies); in Change history.

## Now: Beda's own number through Hermes (the relay, ADR 0064 item 9)
Until the factory has its own SIM. Hermes on the server holds Beda's WhatsApp as a linked device; its bridge (patched on the server, `/srv/atc-ops`) passes on one-to-one messages from the numbers the app lists and sends back the app's replies. Hermes's own agent never sees them; every other chat stays Beda's.
1. **Coolify** → `atc-app` → Environment variables: `WHATSAPP_INBOUND_KEY` = a secret of 32+ letters, digits, `-` or `_`; Redeploy. The same value in Hermes's `.env`. Never in a chat.
2. The bridge, inside the server's network (`http://atc-app:3000`), header `X-WhatsApp-Key`:
   - `GET /api/whatsapp/relay/senders` → `{"numbers": ["9665…", …]}` every few minutes; only these are passed on.
   - `POST /api/whatsapp/relay` with `{"messageId", "from", "text", "timestamp", "media": [{"mimeType", "filename", "dataBase64"}], "quotedMessageId"}` → `{"replies": [{"text"}]}`, sent back in order; an empty list = send nothing. Wait up to 600 s (an answer with look-ups takes minutes); retry only on a network error, with the same `messageId` (a retry gets the same replies).
3. Step 10 below (the number on Users, the flag).
- A card comes as text ending «اكتب تأكيد N أو إلغاء N»; the person writes «تأكيد» (or «تأكيد N» when two are open).
- Not about the factory's work (Beda's personal chats with the same people): nothing is sent.
- Risk: a personal number as a linked device is WhatsApp Web, not the Business API; WhatsApp may block it if used heavily. Move to the factory number (below) once there is a SIM: remove `WHATSAPP_INBOUND_KEY` then.

## Later: the factory's own number (Meta's Cloud API)
1. A **new SIM number** that is not on WhatsApp or WhatsApp Business, able to get an SMS or a call.
2. **business.facebook.com**: a Business portfolio for the factory.
3. **developers.facebook.com** → Create app → type *Business* → add the **WhatsApp** product, linked to the portfolio.
4. WhatsApp → **API Setup** → *Add phone number*: the SIM's number, confirmed by its code. Note its **Phone number ID**.
5. Business settings → **System users** → add one (Admin), give it the app and the WhatsApp account, **Generate token** with `whatsapp_business_messaging` and `whatsapp_business_management` (never expires).
6. App settings → Basic → **App secret**.
7. **Coolify** → `atc-app` → Environment variables, then Redeploy:

| Variable | What |
|---|---|
| `WHATSAPP_ACCESS_TOKEN` | the system user's token (step 5) |
| `WHATSAPP_APP_SECRET` | the app secret (step 6), 32 hex characters |
| `WHATSAPP_PHONE_NUMBER_ID` | the Phone number ID (step 4) |
| `WHATSAPP_VERIFY_TOKEN` | a word you make up: 32+ letters, digits, `-` or `_` |

8. WhatsApp → **Configuration** → Webhook: Callback URL `https://atc.bedaaps.tech/api/whatsapp`, Verify token = `WHATSAPP_VERIFY_TOKEN`; *Verify and save*; subscribe the **messages** field.
9. Put the app **Live** (App mode; Meta asks for a privacy policy address).
10. In the app: Setup › **Users** › Permissions of each supervisor → **WhatsApp number** (with the country code) → Save; Setup › Users › **Feature flags** → *Assistant on WhatsApp*: Owner only first, then chosen accounts, then everyone. Until #592 the person also needs the assistant on in the database (an `AiAccess` row; the owner always has it): the AI settings screen left the app with #590 (ADR 0077).

Meta may ask for a payment card: replies to people's messages are free; only messages the app starts (templates) are charged, and this version sends none.

## Limits
- One to one only (no groups). Voice notes: "send a photo or type it". A photo up to 5 MB (JPEG / PNG / WebP / GIF).
- A card is valid until the end of the factory day; a tap on an older one says it expired.
- One question at a time per person, as in the app: a message while the last is being answered gets "wait for the answer".
- Graph API version: `GRAPH` in `lib/server/whatsapp/client.ts` (v23.0); move it before Meta retires that version.
