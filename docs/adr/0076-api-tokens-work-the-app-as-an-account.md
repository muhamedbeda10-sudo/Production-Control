# API tokens: a program works the app as an account, through the assistant's tools

Builds on ADR 0061 (the assistant changes data on cards, with the person's own rights) and `actingAs` (the token acts as its account; the WhatsApp door that shared it left, ADR 0112).

Beda 13-12: Claude sessions did everything through his Chrome (signed in as him). "اعمل API للابلكيشن واديله كل الصلاحيات": they should read and write the app directly.

## Decision

1. **An API token belongs to one account** (`ApiToken`). The owner makes it on Users (the account's plug button: a name, valid 30 / 90 / 365 days), sees it once, and revokes it there; each is listed with its last use. Only its sha256 is kept, with its last four characters. It stops at its end date, when revoked, or while its account is deactivated. Made and revoked are in Change history (by hand: its last use moves every minute and would flood a trigger's log).
2. **A request carries it as `Authorization: Bearer atc_…`** to `/api/v1`, and runs as its account (`actingAs`, as WhatsApp does): every gate, every tool's access and the audit log see that account. "All the rights" = the token of an account the owner ticked with all of them; a token never holds more than its account.
3. **The API is the assistant's tools, nothing of its own**: `GET /api/v1/me`, `GET /api/v1/tools` (the tools open to the account, with each input's JSON Schema), `POST /api/v1/tools/<name>` (a read answers the screens' own figures; a `propose_*` answers its card), `POST /api/v1/cards/<id>` (`approve` true / false: the card's own decision, the screen's own write), `POST /api/v1/files` (a paper's photo, kept as the assistant keeps a chat's photo, for `propose_record_papers`). The account must have the assistant on, as in the chat. So the API grows with the assistant, one access matrix decides both, and no write path exists twice. As in ADR 0061: never accounts, rights, settings or flags (amended by ADR 0080: the owner's token reaches them on cards).
4. **The program decides its own cards.** A card is the review the screen would show; Beda wants the session to act without him, so the token's caller may approve the cards it made (marked `api_` on the card's call id). A card made in the app's chat or on WhatsApp waits for the person's own tap there. Each change is in Change history under the account, marked AI, with the card (`AiAction`).
5. **Limits**: 120 calls a minute per token (in the app's memory: one container), a 1 MB body (a photo: the chat's photo limit); a failure answers a fixed sentence, never the error.
6. **The token is a secret of the caller's environment**, never in the repository or a chat: for a Claude cloud session, a network secret of its cloud environment on `atc.bedaaps.tech` (header `Authorization`), which the session's proxy adds and the session never sees. The environment must allow `atc.bedaaps.tech` (the Built-in one refuses it). How: `docs/features/api.md`.

## Considered Options

- **A REST endpoint per screen action**: a second way into every write, kept in step by hand with the screens and the assistant. Rejected.
- **The session cookie of a person, copied into the session**: no end, no revoke apart from signing out, and Change history could not tell the program from the person. Rejected.
- **Approval by a person for every API card**: safer, but Beda asked for the session to act directly; the card, its snapshot check and Change history stay.

## Consequences

The routes are gated by the token alone (`apiCall`, in the access ratchet's channel gates); the account meets the matrix in each tool. `proxy.ts` lets `/api/v1/` through without a session cookie. A token leaked works until it ends or is revoked: keep the valid days short for an account with many rights.
