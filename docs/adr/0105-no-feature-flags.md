# No feature flags: a change ships whole, and the app keeps no switch of its own

Supersedes ADR 0031 (and the flags part of ADR 0080). Beda, 15-12 ("remove the flags completely"). The app has one user (Beda; Hermes and Claude work it through the API), so nothing goes out step by step: a change is ready when it merges into `dev` and live when it is published. The `FeatureFlag` table, the registry (`lib/domain/flags.ts`), `flag()` / `useFlag`, the Feature flags screen and the API's `get_feature_flags` / `propose_feature_flag` are gone; the table's past changes stay in Change history. The one key left, `whatsapp` (owner only), is no gate any more: the WhatsApp number on an account (Users) is the channel's one gate, and only Beda's account and Hermes's exist, neither with a number. A part not ready stays on its branch; a lasting choice of the plant is a setting in the app's own tables (Factory settings), never an environment variable.

## Considered Options

- Keep the flags (ADR 0031: a `FeatureFlag` row per registered key, off → owner → chosen accounts → everyone, switched by the owner): rejected; with one user every state reads the same, and the screen and its cards were kept for nothing.
- Hide the screen and keep the switch on the API card: rejected by Beda (the card of 15-12).
