# The engine runs on worker threads beside the server

Beda 26-12 (#1314): make the app two to three times faster. A run of the engine takes most of a second of pure calculation, and after a write several are needed (the newest day, the to-date run, Today's last days, the facts). On the server's one thread every page waited for them, also the pages that needed none.

## Decision

1. **The runs are jobs on a few worker threads** (`lib/server/enginePool.ts`, the thread `scripts/engine-worker.ts`): two on the factory's server. The server's own thread draws pages and reads the database.
2. **A job works from the inputs alone** (`lib/tracking/engineJobs.ts`): the run itself, a day's few figures, a day's facts, its shifts' facts. The big ones stay in the thread and only what is read of them comes back.
3. **A page's job goes first**, then what a page shows after it, then the background, which never holds more than one thread. A job already asked for keeps the turn it was asked with.
4. **The same code runs in the server when there is no thread**: no built worker (development, scripts, tests), another version, or a thread that ended. Slower, the same figures, and the error is kept (ADR 0136).
5. **What several pages read is worked out once per change of the inputs** (`oncePerInputs`, `storedRead`): the Log with its reviews, the MTR rows, the finish of the components. Every write of a recorded row moves the inputs' stamp, so nothing old is shown.

## Considered Options

- **Keep a past day's run when only a newer day was written.** Rejected: a later paper can move where an earlier one counts, and the facts of old days did change in the trial.
- **Make the engine itself quicker.** Its time is spread evenly; the trials gave a tenth, at a risk to the figures.
- **A second server or a cache beside the app.** Rejected: a new cost and one more thing to keep, for one user.

## Consequences

- The image holds one more built file (`npm run build:worker`, part of `npm run build`), and each thread keeps two sets of inputs in memory.
- A run now crosses between threads as a copy: what it carries beside its result goes with it by name (`packRun`, `unpackRun`); a new such thing is added there, and `tests/enginePool.test.ts` compares the two ways.

## A report's Excel file too (#1423, 28-12)

A long report's file is seconds of writing (the Production report of a day holds 27,000 cells), and every page stood still for them. `lib/server/reports/bookThread.ts` gives the writer (`reportWorkbookOf`) a thread of its own for the one file (`scripts/book-worker.ts`), ended with it; one file at a time. What the writer is given (`ReportBook`) is plain values, so it crosses as a copy. With no built worker or a failed one the server writes it, as before (`tests/bookThread.test.ts` holds the two to the same file).
