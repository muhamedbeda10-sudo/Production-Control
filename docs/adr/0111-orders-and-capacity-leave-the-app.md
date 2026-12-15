# The Orders Registry and Capacity leave the app; plans and orders come in through the API

Beda 15-12 (#838): "شيل كابسيتى ... وخلي orders ارفعها من عندك ... واتابعها من البلان تراكر". Changes ADR 0078 (the menu's Planning section is gone: Tracking, then Setup) and ADR 0110 §2 (the app no longer keeps Orders, Capacity or the fin rates).

## Decision

1. **No Orders screen.** Plan files, one order by hand, its correction, cancel (quantity 0) and move to another month, and the TR weekly plan come in only through the API's cards (`propose_plan_file`, `propose_plan_order`, `propose_weekly_plan`), as the person, with their rights; Beda follows the orders on the Plan Tracker. `get_orders` with no MO and no BoM gives a line's whole order list (the registry's list, by plan month); `get_week_plan_check` reads a weekly plan as stored. `/orders`, `/capacity` and `/import` open the Plan Tracker.
2. **No Capacity.** Its screen, its two tools (`get_capacity_day`, `simulate_order_load`), its setup tables (`CapItem`, `CapStep`, `CapLabour`, `CapScenario`), the fin machine's rates (`LibFinRate`, read only by it; the planner keeps its own copy) and the machine fields only it edited (`units`, `shiftsPerDay`, `shiftHours`, `otHours`, `availPct`) are dropped (approved-destructive, backup first); key `capacity.manage` and the `capacity` screen leave the catalogue. Nothing the engine reads changes: plan orders, weekly plans, `LineTarget`, the due day and at risk stay.

## Considered Options

- Keep Capacity's tables dormant: rejected, one user and no screen to keep them true; their past changes stay in Change history.
