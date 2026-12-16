# Dated targets: a line, stage, component or machine, valid from a day to a day

Beda 16-12 (#1011): "can I set a target for certain things for a certain period, so the reports say this period's target was X, then Y". His card: any thing with a period, not only the line.

## Decision

1. **One table `Target`** replaces `LineTarget` (ADR 0088): line (TX, MB, USS, PSS), stage, component, machine ('' = any), target a day, from and to ('' = no bound, "YYYY-MM-DD"), note. Factory settings › Targets with the library's one editor (a new cell kind `date`), card `propose_library_change`; trigger-audited, `ai_reader` granted, a change moves the inputs' stamp. The migration copies the line targets undated (no figure moves) and drops `LineTarget`.
2. **One rule** `lib/domain/rules/targets.ts` (`targetOn`): of the rows of the line valid on the day, a row matches when every field it fills equals the asked one; the most specific wins, then the latest from. Read by the engine and everything outside it.
3. **Engine (RULE):** the targets are read on the report day. The Daily Report's department cells take their component's own target at the stage (else the stage's, else the line's) for the capped Achieved; the row's Target / day is the stage's (else the line's). The summary, the line pivot and the projected finish / at risk take the line's target on the report day. With only undated line targets every number is the same (number lock unchanged).
4. **Outside the engine:** the KPIs' period target = the sum of each working day's own line target (no longer the target × working days); the 7-day trend judges each day by its own; machine output (report source `machineOutput`) has the machine's target on the period's last day and pieces a day vs it; report source `targets` lists every row with its state (in force, ended, future); Report readiness names a line with no target valid on the day.

## Consequences

A past period keeps the target it had: change a target from a day on by adding a dated row (or giving the old one a To), never by overwriting it. Change history keeps every edit.
