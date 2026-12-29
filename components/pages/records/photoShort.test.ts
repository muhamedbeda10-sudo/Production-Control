import { describe, expect, it } from "vitest";
import { photoShort } from "./Photo";

describe("a paper's file name in a few words", () => {
  it.each([["MB_welding_final_report_28-12.jpg", "MB welding final report"], ["2026-12-28_TR_painting_night.jpg", "TR painting"], ["Laser 1-2.jpg", "Laser 1-2"], ["Form 45-13.jpg", "Form 45-13"]])("%s", (name, said) => expect(photoShort(name)).toBe(said));
});
