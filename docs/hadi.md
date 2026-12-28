# Hadi in Production Control

Newest seen and used: 0.26.3 (2026-12-27, #1415). Its check before `master` is done (#1312).

Hadi 0.26.3 for every page; the check `hadi-gate` was taken out on 2026-12-26 (0.18.0 asks for it no longer). Way: existing. Station now: 10, the remarks; every page is on Hadi (releases 83 to 87). Waiting for: nothing.
Faults looked at: H004 (24-12: none of the four is here: H001 one person uses the app and the reviewed writes refuse a stale one, H002 a name with a slash or a leading dot is refused, H003 no CSV, and Excel files hold text as text, H004 ADR 0051 compares the tree).
Product: `docs/product.md`. Pages: `docs/design-system.md`. System: `docs/system.md`. What must not be lost: `docs/checklist.md`. Asks: `docs/asks.md`. Releases: `docs/release.md`. The old check's record, closed: `docs/line/`.

## Decisions

| Date | Decided | Refused | Why |
|---|---|---|---|
| 2026-12-24 | The check stands before `master` only; commits to `dev` stay plain and are never joined into one | Gates on `dev` | `dev` is where the work gathers and does not reach the factory |
| 2026-12-24 | It runs on `pull_request` (`--public`) | `pull_request_target` | GitHub blocks that event in public repositories; a change under `.github/` is looked at by hand |
| 2026-12-24 | No stop in Claude Code (`--stop`) | An entry in `.claude/` | Nothing of that kind goes into this repository |
| 2026-12-24 | No standing rule in the check (`goOn` is false) | `--go-on` | Releases go by themselves; the plan of large work still waits for the owner |
| 2026-12-24 | All the checking before a release; after it only the deployment's result and `/api/version` | Station 9's walk of the live pages | The owner's word for all applications |
| 2026-12-26 | `hadi-gate` is taken out (#1312); `master` asks for the job `Lint, types and tests` in its place. Way back: a PR that reverts the merge, and the rule on `master` set to `hadi-gate` again | Keeping it beside the tests | The owner's answer on 26-12: agreed once in the conversation, the work goes on to the merge. The rows of 24-12 on the check are past |
| 2026-12-24 | The papers keep their names here: pages in `docs/design-system.md`, tests in `docs/testing.md` and the release notes, tasks as GitHub Issues | A second set (`docs/design.md`, `docs/tests.md`, `docs/tasks/`) | One place for each thing |
| 2026-12-27 | One expected finish for an order, read by every page (R035); the plan's need a day beside the target, which stays; one queue limit (R023) | Two calculations for one question; the plan's need in the target's place | The owner's yes to the review of the pages (A047) |
| 2026-12-28 | An LV project with a list of cutting programs counts its cut units from their runs alone (R038, ADR 0150) | Counting the whole-unit cutting message beside them: it is compared, and a difference is said | The owner's own rule and his yes to the plan (A061). Even sharing of runs written with no program number is assumed |

## Its own remarks

- 2026-12-24: a double press on the answer of a question on a phone landed its second press on the menu under it. Repaired in Hadi 0.17.4, tried here by touch: one press counts and the page stays. It also dropped the second press on a records row whose photo opened over it (fix form) (told to Hadi).
- 2026-12-24, 0.17.5, not repaired in Hadi yet: a list drawn as cards on a phone shows no total (Orders by station and by order, Records, the Handover's steps); printing a list of over 80 rows gives the rows in view and then empty pages where the page does not use `usePrinting` (seen in Setup's paper codes and Change history).
- 2026-12-27, 0.19.0: every component is a file of its own but `hadi-ui/templates` is still one: a page that takes `Page` or `DataPage` from it brings the wizard and the sign-in along (30 to 50 kB), so the app draws `Page` itself (`components/pages/Page.tsx`). A `PageBar` drawn inside a page's section takes the frame's day and shift away from the head of the page: a section that also stands in another page draws a plain row there (`Bar` in `components/pages/setup/PartsMap.tsx`).
- Phones are tried with touch on (`isMobile`, `hasTouch`): a small window alone shows the mouse's sizes.

## Hadi's rules here (24-12-2026, at release 87)

| Part | State | What was seen, and why |
|---|---|---|
| The flow and the story of each page | Applied | Five pages, each with its story in `docs/product.md`; Today opens on what to decide |
| Calculations and rules | Applied | Kept apart from the look: 20 days, 36,321 figures the same at each release. Changes to a rule wait for the owner one by one |
| The shape and what is always in sight | Applied | One bar: the pages, the day, the shift, the search |
| Tables and entry | Applied | Hadi's `DataTable` everywhere, corrected in place, looks kept on the account. Hadi's check still counts 5 tables drawn by hand (print and typing) |
| Reports and exports | Partly | The frame is Hadi's; what is inside the Production report, its widths and its Excel are the owner's own layout and stay |
| The style | Partly | Hadi's, light and dark. 7 colours in `charts.css` are the app's own: the component colours the owner knows |
| The assistant | Partly | On its way since 27-12 (ADR 0142): the part behind the pages stands, no figure and no name of its own; and since 27-12 the panel (#1330), `Assistant` whole but for files, sound and sharing |
| The phone and the floor | Partly | Orders and Records are cards, no page moves sideways. The weekly plan, the parts maps and a report's sheet still move inside their frame; buttons are 44 px on touch, links in a line, the tick boxes and the heads of those three tables are smaller; a real phone was not tried |
| After the release | Applied | The tests stand before `master`; errors are kept in `ErrorLog` |
| The papers | Partly | Asks, product, system and checklist are kept. The old check's line is closed since 26-12; its first pieces were written after the work, not during it |
| The four reviews by another reader | Applied | Once for each piece |

The list S01 to S24, measured on the trial copy: `docs/release.md`.
