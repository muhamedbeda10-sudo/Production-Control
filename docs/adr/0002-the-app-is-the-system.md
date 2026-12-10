# The app is the system; the Google Sheet is a sandbox

Formerly D208 (and Beda's 09-12 ruling "source = app only").

The tracking rules were worked out in the Google Sheet "planning" (Apps Script engine, report tabs) because it was fast to change while the rules were still moving. Once they settled, the app became the only source: nothing syncs from the sheet, and the sheet is a sandbox. The app keeps the old app's screens, menu, look and speed; the sheet's rules and numbers live *inside* those screens. We do not build sheet- or Excel-style screens, and every figure opens an app screen (the Plan Tracker filtered, Trace, Shifts).

## Considered Options

- Keep the sheet as the engine and the app as a viewer (D093 "hybrid", then D142 "all code" in the sheet): rejected, two places to change a rule and no typed tests.
- Sheet-style `/report/<view>` screens in the app: built, then removed (old addresses redirect to `/dashboard`), because users work faster in the old app's screens.

_No rule test: a process or hosting decision, nothing in the code computes it._
