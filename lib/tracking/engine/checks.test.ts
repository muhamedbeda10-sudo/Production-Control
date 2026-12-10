import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readInputsFile } from "../numberLock";
import { ENG } from "./index";

// The engine's 12 consistency checks (the sheet's Rules tab, Beda 07-12 12:17: the same number is the same wherever it
// shows) hold on every recorded day x shift of the repo fixture. The server logs a failed one on warm-up (warmTracking).
const inp = readInputsFile(fileURLToPath(new URL("../../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const NAMES = ["Tie-out per MO", "Done inside the plan", "Remaining per MO", "Tie-out per line", "Tiles: Planned - Done = Remaining",
  "Plan tabs = Dashboard tiles", "Delayed MOs tab = tiles", "Stage order", "TX bending = cutting", "Component progress = MO cells",
  "Paper gaps = Dashboard", "Log rows checked"];

describe("the engine's consistency checks", () => {
  it.each(ENG.logDays(inp).flatMap((rd) => ["Shift: Day + Night", "Shift: Day", "Shift: Night"].map((shift) => [rd, shift] as const)))(
    "day %i, %s: all 12 hold", (rd, shift) => {
      const { checks } = ENG.computeAll({ ...inp, rd, shift }).result;
      expect(checks.map((c) => c.name)).toEqual(NAMES);
      expect(checks.filter((c) => !c.ok)).toEqual([]);
    }, 30_000);
});
