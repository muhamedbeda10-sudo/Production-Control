# The planner's web UI takes the app's design tokens by a guarded copy

#286 (the 10-12 review: "the planner web UI has a forked stylesheet"). The planner's screens (`planner/97_App/web`, shown in Production Control's Planning frame) kept their own copy of the design tokens in their `globals.css`: 85 of their 92 tokens matched the app's, but nothing tied them to `app/globals.css`, so a colour, type size or dark value changed in the app drifted away from the planner. The planner's image is built from `planner/` alone (ADR 0004), so the web app cannot `@import` a file outside it.

Now `app/globals.css` is the one source. `scripts/planner-tokens.mjs` (`npm run planner:tokens`) copies its `:root`, `html.dark` and `@theme inline` blocks into `planner/97_App/web/app/tokens.css`, a generated file that the planner's `globals.css` imports first; after it, the planner's stylesheet sets only its own page padding and page fill and the few tokens the app sets outside its token blocks (row hover, page accent, table head), which a later step can move into the copied blocks. `tests/guards/plannerTokens.test.ts` fails in `check:premerge` when the copy is stale. A token change in the app is then: edit `app/globals.css`, run `npm run planner:tokens`, rebuild the planner's `out/` (its source hash changes).

## Considered Options

- Move the planner's pages into the app (one Next app; the planner keeps its API): the cleanest end state, a much larger job that changes the deploy; left open for Beda (decision card, 10-12).
- A shared package (`packages/ui`) both apps install: rejected for now; the planner image's build context is `planner/`, and a workspace package outside it would change both Dockerfiles.
- Leave the copy by hand: rejected; it is what drifted.

## Consequences

- The planner's kit components (`components/Badge.tsx`, `Modal`, `DataTable`, `primitives`) are still its own: only the tokens are one source here. Bringing the components onto the app's kit waits for the decision above.
- The planner's rendering did not change: its screens were compared pixel by pixel before and after (desktop and phone, light and dark).
