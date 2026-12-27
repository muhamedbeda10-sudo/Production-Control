# A request to a department is followed by the papers

Beda 27-12: he asks a department for a number of a component of an order by a day, on WhatsApp, and has nothing that tells him whether it came. He is the app's one user, so the departments do not open it and are not told by it.

## Decision

1. **A new table, `DeptAsk`.** Two kinds: units of a component at a station of an order by a day, or a plain sentence with a day about an order or for a department. The old `Request` rows (management's emails) are another thing and stay untouched.
2. **What it keeps is what was asked**: the units, the day, and what the station had done of that component when it was asked. **How it stands is never kept**: `standsOf` (`lib/domain/deptAsks.ts`, R032) works it out each time off the figure Orders shows for that order, component and station.
   - *Done* once that figure reaches what it was and what was asked, or all the order needs now (a plan lowered since).
   - *Missed* only when the day is over (its night shift too), the department's papers from the day it was asked to its day are in (a week back at most), and it is short: an earlier paper still out may hold the units. While one is not in, it *waits for a paper* and says which. Delivery waits for the MTR read after that day.
3. A person ends one with *cancelled*, or *done* for a sentence, and can take that back. *Ask again* ends the missed one and makes a new one from what is done now, in one write.
4. **One read, one review, one write** (`lib/server/deptAsks.ts`) for Orders, the API's cards (`get_asks`, `propose_ask`, `propose_ask_end`) and the assistant. The report source `asks` gives the same rows.
5. The app sends nothing: the request comes with its words to paste.

## Consequences

- No figure of production, plan or report moves.
- A paper put right or voided moves a request by itself, back to open too.
- No second request of the same thing while one waits.
- The day it came is read off the stored facts of the last 45 days; blasting has no row there, so it is said to be done with no day.

## Considered

- *Keeping the state and closing it when a paper is recorded*: every way a row can change would have to remember it, and a voided paper would leave it closed.
- *Counting only pieces recorded after the asking*: a second way to count beside the engine's.
