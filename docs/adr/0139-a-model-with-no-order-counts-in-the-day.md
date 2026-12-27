# A transformer model with no order yet counts in the day's production

Beda (27-12): what the floor makes of a model whose order is not on the plan yet shows in the transformers' figures now, and he adds the order later. Until now a paper row that named only a BoM the plans do not hold was read as a standard part: its pieces were in no department figure.

Such a row (no FG, no order found, a BoM, a part transformers are planned by) is work of the TX line under the BoM's own name. It counts in the Daily Report's cells, their Achieved and the day's pieces like any other row, and goes on no order: no order's stage, status or achievement moves. The row's Check says "no order for <BoM> yet", Records asks for its order and lists it outside the orders, and the Data checks name each such model once.

Once the plan holds the BoM, the same row finds its FG and its order as every row that names only a BoM does. The rule here no longer meets it, so its units count once: the same day's figure, now on the order.

## Considered Options
- Recording it as extra work (ADR 0090): extra work is in no figure, and it would have to be recorded again when the order comes.
- An order made up for the model: a planned quantity nobody asked for, in the week plan and the late list.

## Consequences
- A department cell names these units apart (`DeptCell.noOrder`, stored `FactDept.noOrder`): in the units table behind the figure they are the rows "No order yet", beside "Over plan".
- A model with no parts map makes no units at Cutting: its cut pieces show as pieces, and the parts that are not key do not show, as for any model with no map.
- A mistyped BoM on a transformer part counts in the day too, until it is corrected: before, it was in no figure and named nowhere. Records and the Data checks now ask about it by name.
- A BoM the plans do hold is never met by this rule, not even when all its orders are finished.
- Only the TX plans name a BoM, so LV and MB rows are read as before: they name their FG.
- Days already recorded are read the same way: 13-12's painting (tank and top cover, 3 each) and 26-12 change; no other recorded day up to 26-12 does.
