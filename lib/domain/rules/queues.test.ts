import { expect, it } from "vitest";
import { howSure, queueLength } from "./queues";

it("R023: a queue is long over 10 working days, growing from 5", () => {
  expect([0, 4.9, 5, 10, 10.1].map(queueLength)).toEqual(["short", "short", "growing", "growing", "long"]);
  expect(queueLength(null)).toBeNull(); // too few papers: no word, so no colour
});
it("R023: papers on fewer than 4 days give no days, on 4 to 6 a rough one", () => {
  expect([0, 3, 4, 6, 7, 10].map(howSure)).toEqual(["few", "few", "rough", "rough", "sure", "sure"]);
});
