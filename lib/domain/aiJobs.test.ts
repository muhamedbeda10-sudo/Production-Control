import { describe, expect, it } from "vitest";
import { JOB_DONE_MARK, JOB_LIMITS, cleanJobInput, jobContext, legBudgetMs, legQuestion, readLegAnswer } from "./aiJobs";

// Background jobs: what each leg is asked and told, how a leg says the job
// is finished, and the room a leg gets inside a tick.

describe("a job's legs", () => {
  it("asks the job itself first, then to carry on, then to finish with what it has", () => {
    expect(legQuestion({ instruction: "Go through the late orders.", leg: 1, last: false })).toBe("Go through the late orders.");
    expect(legQuestion({ instruction: "x", leg: 2, last: false })).toContain("Carry on");
    expect(legQuestion({ instruction: "x", leg: 6, last: true })).toContain("last leg");
  });

  it("reads the done mark off a leg's answer, wherever the leg put it", () => {
    expect(readLegAnswer(`# Report\n\nAll fine.\n\n${JOB_DONE_MARK}\n`)).toEqual({ done: true, text: "# Report\n\nAll fine." });
    expect(readLegAnswer(`Half way: read 12 of 30 orders.`)).toEqual({ done: false, text: "Half way: read 12 of 30 orders." });
    // a mark quoted in a note of what is still to do is no end
    expect(readLegAnswer(`Read 12 of 30. Next leg: the rest, then end with ${JOB_DONE_MARK}.`)).toMatchObject({ done: false });
    expect(readLegAnswer(`${JOB_DONE_MARK} Report follows`)).toMatchObject({ done: false });
  });

  it("tells a leg where it stands, that nobody reads live, and what it may change", () => {
    const clock = () => "Tue 3 Nov, 09:00";
    const text = jobContext({ title: "Late orders", owner: "Sara", leg: 2, legs: 6, now: new Date(), areas: [], clock });
    expect(text).toContain('background job "Late orders"');
    expect(text).toContain("leg 2 of at most 6");
    expect(text).toContain("do not ask one");
    expect(text).toContain(JOB_DONE_MARK);
    expect(text).toContain("Read only");
    expect(jobContext({ title: "x", owner: "Sara", leg: 1, legs: 6, now: new Date(), areas: ["The Plan Tracker"], clock })).toContain("waits in Sara's inbox");
    // the sheets of the chat it was queued from are named, to read with the tool
    expect(text).not.toContain("read_attached_file");
    const withFiles = jobContext({ title: "x", owner: "Sara", leg: 1, legs: 6, now: new Date(), areas: [], clock, files: [{ id: 102, name: 'MOs "Nov".xlsx', kind: "Excel workbook", size: "1.2 MB" }] });
    expect(withFiles).toContain("read_attached_file");
    expect(withFiles).toContain(`file #102 "MOs 'Nov'.xlsx" (Excel workbook, 1.2 MB)`);
  });

  it("gives a leg the tick's room, within its bounds, or none", () => {
    expect(legBudgetMs(0, 30_000)).toBe(0);
    expect(legBudgetMs(0, 90_000)).toBe(90_000);
    expect(legBudgetMs(0, 10 * 60_000)).toBe(JOB_LIMITS.legMaxMs);
  });

  it("cleans a job's head within its limits", () => {
    expect(cleanJobInput({ title: "  Late   orders ", instruction: " Go through them. " })).toEqual({ title: "Late orders", instruction: "Go through them." });
    expect(cleanJobInput({ title: "", instruction: "x" })).toEqual({ error: expect.stringContaining("title") });
    expect(cleanJobInput({ title: "x", instruction: "" })).toEqual({ error: expect.stringContaining("what the job") });
    expect(cleanJobInput({ title: "x", instruction: "y".repeat(JOB_LIMITS.instruction + 1) })).toEqual({ error: expect.stringContaining("split") });
  });
});
