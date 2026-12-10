# Recorded rows are voided, never deleted

Formerly D223 (with D133's "never deleted" for production on a closed order).

A recorded production or attendance row is the factory's evidence, so it is never deleted. A wrong row is fixed or voided on the Log page; a voided row stays (struck through) and the engine reads blank cells in its place (`voidedCells` in `lib/tracking/inputs.ts`). Every Confirm keeps the paper photo (`uploads/papers/<sha256>.<ext>`) and one `TrackRecording`, and every change writes a Change history row. A fix or void shows every MO whose figures move before Confirm and runs under the tracking lock with a stale check.

## Considered Options

- Hard delete with an audit row: rejected, the engine could no longer replay a past day as it was shown.
