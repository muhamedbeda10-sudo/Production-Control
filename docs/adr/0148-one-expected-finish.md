# One expected finish for an order

Beda 27-12, on the review of the pages: the same order had one expected day on Orders and another on Plans, because two calculations answered the same question, each on its own terms. He chose one day everywhere.

## Decision

1. **One calculation (R035), read by every page**: Orders, an order's page and panel, Plans' week, the cards, the assistant and the report sources `componentFinish` and `weekPlan`. `lib/tracking/finishFlow.ts` walks a line's open work through its stations a working day at a time; `lib/domain/orderEnd.ts` puts an order's components together and says the day in words.
2. **What goes first is what the floor does**: orders with a paper in the last 3 recorded days, then the begun, then the rest, in each the least left first and then the plan's rank. The rule before took the plan's order alone and put the slowest station's whole queue before each order.
3. **No day where the papers cannot say it**: fewer than 4 of the last 10 recorded days with papers goes by the component's target when one is set; without one the day reads "Not before" the latest known, never a guess.
4. **The week's line shows its order's own day** (R030). The delay the plant has with the sheet (R028) is still said beside the week and moves no day.
5. **The engine's projection stays** for the KPIs, the report `atRisk` and its morning alert (R015): those have their own history and are compared month with month. The morning alert of late components always read this calculation and moves with it; it now says how many components have no day.
6. **A transformer's bending is no station of its own**: it is written on the cutting paper and the two always stand equal. Giving it a day of its own made the forecasts worse (within a day 40% against 43%, three working days ahead).
7. **No day says why**: too few papers, finished on its order already, a part its order does not list, an order on no month plan. Only the first is about papers.

## Tried on what happened

Forecasts of each recorded day of two weeks against the day the transformers' components really finished (3,176 forecasts, 1,264 of components that finished since): the mean error went from 2.97 to 1.92 working days, within a day from 17% to 34%, kept with two days' grace from 49% to 67%. Panels and meter boxes about as before.

## Consequences

- No engine figure moves and no number lock is re-taken. Expected days on Orders, and with them who stands under Will be late, change on the day it goes out.
- `get_forecast_accuracy` and the source `forecastChecks` judge the new rule, rebuilt from each day's facts.

## Considered

- *The plan's order alone*: what the floor does not follow; an order nearly done waited behind those not begun.
- *Adding the plant's usual delay to each day*: a late sheet is not a slow station; it hid what holds the order.
