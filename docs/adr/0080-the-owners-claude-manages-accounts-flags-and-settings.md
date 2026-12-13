# The owner's Claude manages the accounts, the flags and the shift hours through the API

Amends ADR 0061 item 5 (out of the assistant's reach: accounts, rights, settings, flags) and ADR 0076 (the API is the assistant's tools). Follows ADR 0077 (the app has no AI of its own; Claude works it through the API).

Beda 13-12 (#605): «خدوا الصلاحيات الكاملة سواء إضافة حتى أعضاء أو يوزرز، عايزكوا تعملوا كل حاجة عادي جوا». Since ADR 0077 nobody chats in the app: the project's Claude works it through `/api/v1` with the owner's token, and the owner wants it to make accounts and give rights like he does on Users & Permissions.

## Decision

1. **Owner-only actions in the matrix.** An action of the access matrix (ADR 0034) may need a standing besides a screen and a key: `who: "owner"` (only the account that owns the app) or `who: "admin"` (an admin, the owner too). `Who` carries `owner` and `admin`. Three new actions: `accounts.manage` (`/admin/users`, the owner), `flags.manage` (`/admin/flags`, the owner), `settings.shiftHours` (`/admin/workers`, an admin), as their screens already gate them.
2. **The screens' own writes, moved to `lib/server`.** The accounts (`lib/server/users.ts`: make, access, open / close, delete, password, with the WhatsApp number's check), the flags (`saveFeatureFlag`, `flagsAdminView` in `lib/server/flags.ts`) and the shift hours (`lib/server/settings.ts`). Users & Permissions, Feature flags and Production workers' Shift hours call them; so do the cards.
3. **Read tools and cards, as for any data** (ADR 0061 items 2-4): `get_accounts` (every account with its keys, screens, WhatsApp number and tokens in use, and the catalogue of keys and screens), `get_feature_flags`, `get_shift_hours`; cards `propose_account_create`, `propose_account_access` (admin, keys, screens, WhatsApp: the whole set or added / taken away), `propose_account_active`, `propose_account_delete`, `propose_account_password`, `propose_feature_flag`, `propose_shift_hours` (`lib/server/ai/tools/adminActions.ts`). Each card shows what changes before → after, runs on Approve as the person in `runViaAi` (Change history: the owner, via AI), and goes stale when the account, the flag or the hours moved since it was made.
4. **Rails.** The owner's account is never closed, deleted or made no admin, and its password is set only by the owner on Users. Nobody closes or deletes their own account. No tool sets `isOwner`, and none makes an API token (tokens stay the owner's, on Users). A password is hashed when the card's input is read (`parse`, `hash:` + the stored form), so the card, its input and Change history never hold it as typed; the card shows "set (not shown)".
5. **Only the owner's token.** The tools follow the matrix, so a token of any other account (Hermes's) does not even list them. A paper, a WhatsApp message or a note is still text that must never change who may do what: only the owner's own Claude, working for the owner, holds these cards.

## Considered options

- **A tickable key ("manage accounts") Hermes could hold.** Not now: Hermes reads the supervisors' WhatsApp, and a message read wrong must not reach the accounts. The owner can ask for it later; it is one key on these actions.
- **Gate the tools by the owner in the tools' own code.** Rejected: one matrix decides who may do what (ADR 0034); the standing belongs there, beside the screen and the key.
- **The plaintext password on the card, hashed on Approve.** Rejected: the card's input is a database row in Change history.

## Consequences

- `docs/permissions.md` lists the three actions with their standing (`npm run access:doc`).
- The system prompt's rule "accounts, rights and flags are never yours" now reads: only through these cards, for the owner.
- Plant setup and Production workers (machines, workers) are not on cards yet; they follow on the same model when asked.
