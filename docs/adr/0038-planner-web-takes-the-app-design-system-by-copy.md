# The planner's web UI takes the app's design system by a guarded copy

Supersedes ADR 0036. #286 (the 10-12 review: "the planner web UI has a forked stylesheet and its own copies of the kit"). The planner's screens (`planner/97_App/web`, shown in Production Control's Planning frame) kept their own design tokens and their own copies of the kit components (`Badge`, `Modal`, `primitives`, the table states) with their own styles, so a change to the app's look drifted away from the planner. The planner's image is built from `planner/` alone (ADR 0004), so its web app cannot import files outside it. Beda chose on a card (10-12): one source and a guarded copy.

The app is the one source. `scripts/planner-copy.mjs` (`npm run planner:copy`) writes three copies into the planner's web app, never edited there:

- `app/tokens.css`: the app's `:root`, `html.dark` and `@theme inline` blocks;
- `kit/`: the kit components (`components/Badge`, `Modal`, `primitives`, `TableSkeleton`) and every app file they import, with `@/` read as `@kit/` (a tsconfig path); the copy stops on any package the planner lacks, so no server code can come along;
- `app/kit.css`: the app's rules whose selectors name only classes the kit draws with (in the app's order, inside their `@media` / `@layer`), the `@keyframes` they run, and the page's quiet uppercase `main h2`.

The planner's `components/primitives`, `Badge`, `Modal` and `DataTable` re-export the kit and keep only the planner's own pieces (Alert, PageTitle with its lifted bar, PageSection, Ltr, the plan and run badges, DataGrid). `tests/guards/plannerCopy.test.ts` fails in `check:premerge` when any copy is stale. A change to a kit component or its style is then: change the app, run `npm run planner:copy`, rebuild the planner's `out/` (its source hash covers `kit/`).

## Considered Options

- Copy the tokens only (ADR 0036): the components and their styles still drifted.
- Move the planner's pages into the app (one Next app; the planner keeps its API): the cleanest end state, a much larger job that changes the deploy; not chosen now.
- A shared package (`packages/ui`) both apps install: the planner image's build context is `planner/`, and a workspace package outside it would change both Dockerfiles.

## Consequences

- The planner's screens look like the app's: a card's head carries its icon tile and the uppercase title, its description is the tooltip (as on every app page), switches are the app's `Segmented`, popups the app's `Modal` (with the popups' stack: the page bar in Production Control's top bar is held while one is open, `POPUP_EVENT`).
- The app's kit gained what the planner needed: `Field` shows a `note` under its control (`stack` gave way to `layout="stack"`), and the popups' stack tells `POPUP_EVENT`. The planner's tabs lost their arrow-key moves (the app's `Tabs` have none; adding them costs the shared bundle 0.1 kB that `/ai` has no room for): a later change can add them to the app's `Tabs` once the budget allows.
- The planner's `DataGrid` stays its own (the app's table kit pulls in the whole app); its states (`TableSkeleton`) come from the kit.
