# The week stands beside what the plant really does

> Points 2 to 4 changed by ADR 0148: the day beside a line is its order's one expected finish, and the delay moves no day.

Beda 27-12: plan from the data we have. Tried on the past nine weekly sheets, the sheet picks the right orders and its days run about a week ahead of the days things leave. So the first step (his choice the same day) changes no plan: beside each line of the transformers' week stands the day it is likely to leave and whether it fits.

## Decision

1. **The delay is learned, never typed** (R028): what the sheets dated is filled by what the MTR shows left, first in first out, per project, model and component; the middle unit's delay over the last 28 days. In calendar days, as both sheets are. On the nine weeks tried it brings the mean error of the day from 7.1 to 4.6 days.
2. **The pace is the papers'** (ADR 0125): the mean of the line's last 10 recorded days, per component and station, the component's own target where the papers give none. The core frame's last station is its shot blast, which the facts keep no made of, so it is paced by the shot blast papers over the same days (`corePace`).
3. **What fits** (R029): the units ready before a station go first, then the sheet's order; cutting keeps the sheet's order. A unit fits when every station it still needs reaches it by the last working day of the week that is running, written on the page as its date: from the newest recorded day the count starts at the factory's today, on an older day at that day. With Thursday's papers in, that is the Thursday after.
4. **The likely day** (R030) is the later of the sheet's day with the delay and the day the stations reach it: a day already gone, or one its station cannot reach, is never shown as likely.
5. Everything is in `lib/tracking/weekReality.ts` (pure) over the engine's one reading of the MTR (`mtrOutOf`) and the stored facts; the page shows it once it is read, and the sheet stands without it when it cannot be. It is shown for the week in work alone.

## Consequences

- No engine figure, no order and no date on the sheet moves; no number lock is re-taken.
- The panels and the meter boxes have no weekly sheet, so nothing stands beside them until the app proposes a week for the three lines (the next step).
- The likely day and the fit are of the whole component, whatever departments are picked.
- It needs the older days to be right (ADR 0143): the pace of a day that finished a component is read off the day before.

## Considered

- *One delay a component or a station*: too few units left of some of them in four weeks to learn from.
- *Moving the sheet's days by themselves*: the sheet is the plant's word to others; the app says what is likely and he decides.
