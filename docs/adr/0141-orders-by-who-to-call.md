# Orders opens on who to call, and the handover stands inside it

> "Will be late" and the expected days changed by ADR 0148: one calculation, one day on every page.

Beda 27-12: the application confuses more than it solves; asked for pages that each end in a decision, with the plan first. The plan was agreed the same day ("4 صفحات والقواعد"): four pages (Today, Orders, Plans, Report) and Setup, in place of five and a planned sixth. This is its first piece (#1324); Plans (#1325) and Today (#1326) follow. It changes point 1 of ADR 0130 (which pages) and what ADR 0132 opened Orders on.

## Decision

1. **Orders opens on one list of the three lines by who to call.** A late order stands once, under the department of the station that holds it; one with nothing cut yet is "Start or move its date"; one all made is Area 2's. Then, folded: what will be late, what Area 2 has to take, what is finished and not closed, the rest by station. `lib/domain/orderCalls.ts` groups; it makes no figure: the late list, the stages, the missing parts and the expected finish are the engine's and `lib/tracking`'s.
2. **One reason for a group.** The dialog writes one note an order (`saveDelayReasons`, all or none), with an optional line on what will be done; orders can be taken out of it.
3. **The handover is a view of Orders** (`/orders?view=handover`, its lists by `step`). `/handover` and the older addresses are sent on. The name `/handover` stays the name of the right, so no account changes.
4. **By order, By station and Delay record stay**, one press away. By order ("Sort and show") is where columns, saved views and every filter are; the groups keep no layout of their own.
5. **Will be late, for a transformer order, has no 3-day window** (R015): open, not late, and projected after its due day (`willBeLateOf`). Panels and meter boxes keep the window, since their whole plan is due on one day and nearly every order would be named; the page says in one line whether their plans finish. The engine's `atRisk` is untouched: the KPIs, the reports and the morning alert keep the 3 working days, and no number lock moves.
6. **An order is drawn as a map on its own page** ("As a map"). The other drawings of #1318 are not taken. (27-12, #1398: the map gave its place to the tree, which the page opens on.)
7. **Plans is a page of its own** (`/plans`, #1325), in place of the held Dashboard (#1320) and of Orders' Weekly plan and Plans. It opens on whether each line's month finishes (R016, R022), what is left by type, the queue of each station (R023), the late orders by day and the week. Every plan, the week and "Compare with a list" (R024: a pasted list is read in the browser and changes nothing) are its views. A line's Plans is seen by who sees its Orders: no new right. `/orders?view=week` and `?view=plans` are sent on. The week shows one cell a component, what is left of it and the station where most of it waits, with every station on a press (Beda 27-12: the 27 columns could not be read); All stations opens the whole table.
8. **Today takes Records in** (#1326). It opens on the machines of the day and four questions answered in place: the papers owed (by machine and shift, R025, in place of by department), the rows that need an answer, the shifts with no attendance, the work on no order. "Decide first" leaves: what is late is Orders', what will not finish is Plans'. The rows and the people keep their address, `/records`, and their right, so no account changes; they are Today's views.
9. **Orders has two more views in front, Working now and Finished** (Beda 27-12: "I cannot tell which order I am working on nor which is finished"). Both are read off the engine's states and the day's papers (`lib/server/ordersNow.ts`), one server read each giving plain rows, which the assistant reads too. "Finished" always says which one it is (R027).

## Consequences

- Two forecasts stand on the page, never on one row: "will be late" is named by, and shows, the line's queue over its target a day; the other rows show the floor's own pace, component by component.
- An old order whose dated units are made and whose last pieces are on no weekly sheet is named "will be late" too; the group stands by units left, so such an order stands low.
