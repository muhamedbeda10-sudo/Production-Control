# A part's welding closes at the last welding step on its route

Beda (15-12): a meter box main door's (M. D.) welding is finished at its stud bolts, not at grinding; every other part's (the inner doors too) stays at grinding. The engine had Grinding (or a plain `Welding`, the MB summary total) as the one welding step that moves the plan's Weld column. Now the step is read from Routing (ADR 0097): the last meter-box welding step on a component's route closes its welding (`Routing.recorded` in `lib/domain/rules/routing.ts`; Grinding when the route has none). The main door's route puts Stud Welding last, so its Stud Welding rows move Welding and its Grinding rows, and a plain `Welding` row of it (the summary total = its grinding), are steps that move no plan column. Recorded rows are kept as they are; the figures change on the next run.

## Considered Options
- A list of such components in the engine: a second source of a part's stages beside Routing.
- Re-recording the main door's summary rows as Stud Welding: changes past papers and still double counts the stud rows.

## Consequences
- Reordering a route's welding steps on Factory settings › Routing moves where a part's welding closes, with no release.
- The MB Production Report's summary total of the main door is recorded as Grinding from now (the paper reading rule).
