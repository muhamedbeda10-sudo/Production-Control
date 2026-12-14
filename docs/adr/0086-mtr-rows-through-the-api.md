# The MTR rows come in through the API too (Hermes), with the sync's own run

Phase 1 of the one-source-of-truth programme (#628, Beda 13-12). Issue #632. Builds on ADR 0008 (the hourly MTR sync).

## Context

The MTR rows reach the engine only through n8n's hourly call to `/api/tracking/mtr-sync` (its own token, `MTR_SYNC_TOKEN`): the app reads the MTR sheet itself, or takes the rows n8n read. Beda wants Hermes (the factory's agent, its own account and API token, no approve rights) to do the factory's data entry through the API, and n8n to go once Hermes is verified. The rows must be taken with the very checks and Change history of the sync: the row key, the text dates, the guards, the stale-read refusal, the run log.

## Decision

1. One run, two doors: the run (read the body, parse, `saveMtrRows`, the answer, the log) moves out of the n8n route into `runMtrSync` (`lib/server/mtrSyncRun.ts`); the n8n route and the new `POST /api/v1/mtr` both call it. Nothing about the sync's rules changes.
2. `POST /api/v1/mtr` is gated by the API token (`apiCall`, acting as the account) and the access action `mtr.sync` (a new tickable key, `mtr.sync`, held by nobody at first; the owner ticks it for Hermes). Same body as n8n's (`{ readAt, rows }`, or none = the app reads the sheet), same 20 MB cap, same answer. `GET /api/v1/mtr` gives the last runs.
3. No card: the sync is an automatic intake whose safety is its rules (by key, never a delete, a stale read refused, every run logged), as n8n's is; Hermes has no approve rights and a card each hour would wait for a person.
4. A run says who sent its rows: `MtrSyncRun.by` (migration `20261226090000_mtr_run_by`, expand only), source `api`; Log › MTR shows "the API (<account>)".
5. n8n's call stays until Hermes's runs have matched it for some days; turning n8n off (and `MTR_SYNC_TOKEN`) is then an owner step, no code change.

## Consequences

- Owner steps: tick `mtr.sync` on Hermes's account and let it see the Log (the action's screen; Users, or the `propose_user_access` card); Hermes sends the sheet's rows (or an empty POST) on its schedule; later, turn n8n's call off.
- Two callers can run in the same hour: the sync's lock and its watermark already make the second a `busy` or a `stale` refusal, logged, nothing written.
