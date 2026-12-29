import { describe, expect, it } from "vitest";
import { targetSaid } from "./dayTargets";

describe("what the dashed line over the days is", () => {
  it.each([[[300, 300], "target 300"], [[300, null, 600], "the day's target, now 600"], [[null, 600], "target 600"], [[300, null], ""], [[], ""]])("%j", (targets, said) => expect(targetSaid(targets)).toBe(said));
});
