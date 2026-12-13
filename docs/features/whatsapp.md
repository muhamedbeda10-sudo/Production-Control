# Papers on WhatsApp

ADR 0079, issues #535 and #592. A supervisor sends the shift paper (a photo) to the factory's WhatsApp number; the app keeps it as a **waiting paper** of theirs and tells them its number. No model reads it in the app: Hermes, on the server, goes over the waiting papers every 5 minutes, day and night, and records them through the API (`docs/features/api.md`), as its own account.

## How it works
- `app/api/whatsapp/route.ts`: Meta's webhook (GET = set-up check, POST = messages; Meta's signature checked first; 200 at once, the work after).
- `lib/server/whatsapp/inbound.ts`: one message: number → account (`User.whatsapp`), the `whatsapp` flag, then as that person (`actingAs`): a photo is kept as a waiting paper and the sender told «✅ استلمت الورقة رقم N، هتتسجل في التطبيق خلال دقايق.»; words sent to the factory's number are kept the same way («استلمت رسالتك رقم N»), words on the relay are not kept; a voice note, a file that is no photo or anything else is answered with what to send.
- `lib/server/whatsapp/client.ts`: settings, signature, Graph API calls (send, mark read, fetch a photo).
- `lib/domain/whatsapp.ts`: the webhook's messages, the outgoing text, numbers, the Arabic texts.
- `app/api/whatsapp/relay/route.ts` + `relay/senders/route.ts`, `lib/server/whatsapp/relay.ts`: the relay of a linked WhatsApp (Hermes on Beda's own number, below).
- `WhatsAppMessage`: each message taken (once; `via` meta / relay; status received / answered / ignored / failed; the relay's replies). `WaitingPaper` (`lib/server/waitingPapers.ts`): the paper kept from it (photo bytes, type, hash, size; the words; state waiting / question / recorded / not-a-paper; a note; the recordings linked). Both in Change history (the photo and the words left out).

## What Hermes does every 5 minutes (through the API, with its own token)
1. `GET /api/v1/papers` → the papers waiting or with a question, oldest first, 100 a page (`more`: `?after=<last id>`; `?state=recorded` etc. for others).
2. `GET /api/v1/papers/<id>/image` → the photo; read it with the factory's reading rules (`get_recording_lists` with `reading_rules`).
3. `POST /api/v1/tools/propose_record_papers` with the clear rows and `waiting_paper_id`: a card; `POST /api/v1/cards/<card>` `{"approve": true}` records them, keeps the photo as the recording's paper and links the recording to the waiting paper.
4. `POST /api/v1/papers/<id>`: `{"state": "recorded"}` when all its rows are in; `{"state": "question", "note": "…"}` with what is unclear (then tell Beda); `{"state": "not-a-paper"}` for a personal photo (its photo and words are cleared at once; final).
A paper of words (kind `text`) is recorded the same way with `waiting_paper_id`: its rows are typed, with no photo.
The account needs `papers.record` on the lines it records. Write each row's date and shift as the paper has them (a row with none takes the shift running now).

## Now: Beda's own number through Hermes (the relay)
Until the factory has its own SIM. Hermes on the server holds Beda's WhatsApp as a linked device; its bridge (patched on the server, `/srv/atc-ops`) passes on one-to-one messages from the numbers the app lists and sends back the app's replies; every other chat stays Beda's.
1. **Coolify** → `atc-app` → Environment variables: `WHATSAPP_INBOUND_KEY` = a secret of 32+ letters, digits, `-` or `_`; Redeploy. The same value in Hermes's `.env`. Never in a chat.
2. The bridge, inside the server's network (`http://atc-app:3000`), header `X-WhatsApp-Key`:
   - `GET /api/whatsapp/relay/senders` → `{"numbers": ["9665…", …]}` every few minutes; only these are passed on.
   - `POST /api/whatsapp/relay` with `{"messageId", "from", "text", "timestamp", "media": [{"mimeType", "filename", "dataBase64"}], "quotedMessageId"}` → `{"replies": [{"text"}]}`, sent back in order; an empty list = send nothing. It answers in a second or two; retry only on a network error, with the same `messageId` (a retry gets the same replies and keeps nothing twice).
3. Step 10 below (the number on Users, the flag).
- Words on the relay are neither kept nor answered (they may be a personal chat): a supervisor sends the paper's photo.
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
10. In the app: Setup › **Users** › Permissions of each supervisor → **WhatsApp number** (with the country code) → Save; Setup › Users › **Feature flags** → *Papers on WhatsApp*: Owner only first, then chosen accounts, then everyone.

Meta may ask for a payment card: replies to people's messages are free; only messages the app starts (templates) are charged, and this version sends none.

## Limits
- One to one only (no groups). Voice notes: "send a photo". A photo up to 3.9 MB (JPEG / PNG / WebP / GIF).
- No screen of the waiting papers in the app yet: the API is the way to see them.
- Graph API version: `GRAPH` in `lib/server/whatsapp/client.ts` (v23.0); move it before Meta retires that version.
