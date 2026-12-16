# The facts: the engine's figures stored per day

Beda, 16-12 (#974; design left to Claude: "I'll tell you what I need and you handle it"). Reports, drills, Hermes and Claude need the engine's figures at a fine grain and over periods; a query over the stored rows gives other numbers (the engine places, caps, closes and groups), and repeating its rules in SQL or in a report would put each rule in two places. So each recorded day's engine run (whole day, the screens' own) is flattened into **facts** and stored: `FactStage` (MO x component x stage: plan, units to date, left, next unit, made by shift, the MO's done and achievement), `FactPart` (x Parts #: pieces a unit, needed, done, left, short for the next unit, missing, loose), `FactPaper` (each Log row of the day x the MO it was placed on: its paper's fields, pieces, the engine's check, units given, where it went or why not, its `rowNo`), and `FactDay` (the inputs' stamp each day was built from). The flattening (`lib/tracking/facts.ts`) holds no rule: every value is the run's (`orderPartsOf`, `logChecks`, `engineAllocation`, `logRowsOf`).

Past days are built with today's inputs, as every screen shows a past day, so the facts equal the app on every day. A day is current when its `FactDay.ver` is `TrackMeta.importedAt` and its engine is this one. After a write (the warm-up after `inputsChanged`, and the server's start) a background pass rebuilds the newest 45 days once the writes settle (15 s), newest first, one at a time with a pause (a run holds the server about half a second), stopping when a newer write lands; a reader of a period builds a stale day first, so a report never reads an old figure. SQL readers check `FactDay`.

Report sources `factStages`, `factParts`, `factPapers` read them for a period (one query instead of a run per day); `query_database` reads them through `ai_reader`. A new view over the facts (a ratio, a ranking, another grouping) is a report definition or a query, no release; a new rule is still an engine change (RULE PR, number lock). The facts are derived, so they are not audited (`NOT_AUDITED`, the inputs they come from are).

## Considered Options

- Each reader repeats the rules in SQL: rejected, two places per rule.
- Facts kept in memory per run only (no table): rejected, no SQL for Hermes / Claude and a period needs a run per day on every read.
- Rebuild only the days a write touches: rejected for now, a plan, a parts map or a no-MO paper moves earlier days' placements too; to revisit when the eager window (45 days) is too slow.
- `moStages` / `moParts` moved onto the stored facts: left for later, they also read a shift's own run (Day / Night), which the whole-day facts do not hold.
