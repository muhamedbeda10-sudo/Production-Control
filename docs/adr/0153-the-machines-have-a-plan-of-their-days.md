# 0153 · The machines have a plan of their days

The owner, 2027-01-02: a production plan for each machine and its crew. He agreed that the app proposes a day and he approves it, that he puts the jobs in their turn by hand, and that the crew is a number for now.

## Decision

1. **The plan is worked out, never kept.** `machinePlanOf` (`lib/tracking/machinePlan.ts`, pure) spreads what Orders, By station says is ready now at a cutting, pressing or bending machine, or at welding, blasting or painting, over the next 5 working days. It starts on the first day no paper has touched. It adds no figure of production and changes none.
2. **What is kept is what a person decided**, in two tables: `MachineQueue` (a machine's jobs put in order by hand, its crew, a version) and `MachineDayPlan` (an approved day of a machine, as it was approved). Both are in Change history.
3. **The rules** are R043 to R047 in `docs/system.md`: how fast a machine goes, which machine a part goes to, the turn proposed, what an approval holds, and how an approved day is read beside its papers.
4. **Two hands at once:** every change waits for one lock and meets what the one before it left. A queue is saved on the version the page showed, a day is approved on a stamp of the work the page showed; either one moved is refused with a word to refresh.
5. **One read and one write** (`lib/server/machinePlan.ts`) for Plans › Machines, the API's cards (`get_machine_plan`, `propose_machine_queue`, `_move`, `_crew`, `_day`), the report source `machinePlan` and the assistant. Changing it is the action `plans.machines`, an admin's.

## Consequences

- Approving is in the order of the days, and the last one is taken back first. A day whose papers are in stays as it was approved.
- What an approved day whose papers are still out holds counts as made, so nothing is given twice; once they are in, what is left is planned again by itself.
- A speed is in pieces a day, a small part like a large one, so a day is a good guess and no promise. One that rests on fewer than 5 days says so, and work with no speed stands on no day.
- The transformers' bending is written with their cutting, so the press brakes have no queue for it. Sheet and steel are not in the app.

## Considered

- *Keeping the whole plan and moving it by rules when papers come*: every way a row can change would have to remember it.
- *Cutting minutes off the nesting planner*: it is a separate application (ADR 0110) and knows the transformers alone.
- *A plan that approves itself*: the owner wants the last word on a day.
