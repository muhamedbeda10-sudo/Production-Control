# Notices on a phone over the browser's push service, and one clock in the app

Beda 28-12, "اعمل الاربع اقتراحات": the phone tells him when an answer or a batch of papers is ready and when papers are late (#1429), and gives him the morning's summary (#1430). Changes ADR 0113, which left the app with no clock.

## Decision

1. **Web Push, over the browser's own service** (`lib/server/notices.ts`, the library `web-push`). The message is locked with the phone's own key: the service in between carries it and cannot read it. Only the known push services are ever sent to (`isPushAddress`), whatever address a phone gives.
2. **The app's pair of keys** is made by the app the first time a phone asks, and kept in `AppState` (closed to `ai_reader`, named and never shown in Change history). It is in no file, no environment and no log.
3. **A phone** is a row of `PushDevice`: it says yes on the phone itself, is dropped when it signs out, when the account signs out everywhere, changes its password or is closed, when its service says it is gone, and is left alone when the app was not opened on it for 30 days.
4. **One clock** (`lib/server/clock.ts`): once a minute, inside the server, `sendDue` sends what is due. It starts with the server's own first request. A day is taken in the database before anything is sent, so two servers in a change-over send it once. It does nothing else, and nothing of the factory's records is written by it.
5. **The words come from the app's own reads**, with no model and no cost: `papersNotice`, `morningNotice`. Which come and when is the person's setting (`new:notices`), on the phone or by asking (`propose_notices`).

A copy of the live database holds the real phones: delete the rows of `PushDevice` in the copy before the app starts on it, or the copy tells them too.

## Considered

- *Hermes or a scheduled Claude sends them*: a second system to keep running for what the app knows itself; and the phone would get a chat message, not a notice of the app.
- *A clock outside (Coolify, n8n)*: a secret and an open address for one call a minute.
- *Mail or WhatsApp*: the app sends nothing out in his name (ADR 0113).
