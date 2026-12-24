# The app's own errors are kept in a table Claude reads

Beda 24-12 (#1292). A release goes out by itself and somebody has to see whether the new version throws errors the one before did not. They stood only in the container's log, inside Coolify, which Claude cannot open.

## Decision

1. **One helper, `logError(place, error)`** (`lib/server/errorLog.ts`): the whole error to the container's log as before, and its few words to the table `ErrorLog`. `userMessage` calls it for every failure that is not a refusal written for the person, and Next's `onRequestError` (`instrumentation.ts`) for a page, action or route nobody caught.
2. **One row per error and version, counted** (`mark`, `times`, `lastAt`), so the question after a release is one query: the rows of the new version that the old one did not have. The version is the one `/api/version` answers.
3. **Cleaned before it is stored** (`lib/domain/errorWords.ts`): no address, email, key, row's value or Prisma call with its values, and nothing of what a parser was sent (anyone may send it); the page's address without its values; no account.
4. **It never changes what failed:** not waited for, never throws, at most 60 writes a minute and 5 of one error (so `times` is a floor), the newest 5,000 rows, gone 90 days after their last time.
5. **Read with `query_database`** (`ai_reader` has a grant on it): no new right, tool or screen.

## Considered Options

- **A Coolify token that reads the log.** Rejected: the right that reads a container's log also reads the server's secrets.
- **An outside error service.** Rejected: a new cost or account, and the factory's errors on someone else's server.

## Consequences

- Not seen here: an error only the browser met, one while the database is down (both leave this table empty, so an empty table alone does not prove the app is up: `/api/version` and the pages are opened too), and what the MTR sync refuses (`MtrSyncRun` has it).
- The table is add-only: the version before runs beside it.
