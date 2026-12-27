# The Dashboard is a sixth page

Beda 26-12, after seeing it drawn: a Dashboard for the three lines together, with the departments and the machines followed in it (#1320). It adds a page to ADR 0130's five; it does not bring back the Dashboard that left on 16-12 (a report with every figure of the app).

## Decision

1. **One question:** will the month's plan finish, and what holds it. Top to bottom: each line's plan as a road (finished, needed by each day, expected at this pace), the days of work waiting at each station, then for a period (this week, last week, the month) the units a day against the target, the late orders by day, the departments' share of their target, and the machines (days worked, pieces, their usual day, hours stood).
2. **It stands after Today.** Today says what to decide first on the day; the Dashboard says how the month goes. The day's own figures are Today's, their course over days and the month's end are the Dashboard's, and neither draws the other's: Today's table of the last seven days, and the needed / made a day on its "plan will not finish" row, moved here. That row opens the Dashboard.
3. **No rule and no figure of its own.** Pace = R016's; queues = the component flow's (ADR 0125); late, units and departments = the facts tables (ADR 0119); machines = the feed of Records, Machines. New are three readings for the drawing only: R022 to R025 in `docs/system.md`. Pure in `lib/tracking/monthDashboard.ts`, read by `lib/server/dashboardPage.ts`; `npm run compare:pages` holds them against the pages they open.
4. **Every figure opens its rows** in Orders, Records or Handover. Records' stops open over a period too (`?from=&to=`).
5. **A phone's bar** holds five: Today, Dashboard, Orders, Report and More (`/more`: Records, Handover, Setup; the account stays on top). The menu at the side holds the six.
6. **The right** is the one of Today and Report (`report.production`): nobody sees a figure they did not see.

## Consequences

- The first opening after a change of the inputs waits for the stored days (seconds on the trial copy); the frame shows at once and each half when it is ready. Later openings read what is stored.
- `/dashboard` is a page again, so its redirect to Today is out; the old report's saved links open the new page.
- The dotted part of a plan's line is a style of the app until the library's chart draws an expected series (Hadi 0.19.0); then the style leaves.
