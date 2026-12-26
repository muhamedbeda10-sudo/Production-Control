import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

// A double press on a records row edits it, though its photo opens under the pointer in between. Hadi drops such a second
// press at the window, so the app's own listener has to be there first (#1310).

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe("the double press on a records row", () => {
  it("is heard before a listener that comes later and stops the press", async () => {
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const added = vi.spyOn(page, "addEventListener");
    const { onEarlyPress } = await import("@/components/pages/earlyPress");
    // on the way down, as the library listens: on the way up its guard has stopped the press already
    expect(added.mock.calls.map(([name, , how]) => [name, how])).toEqual([["click", true], ["dblclick", true]]);
    // the library's own guard, put there when its provider starts
    for (const name of ["click", "dblclick"]) page.addEventListener(name, (e) => e.stopImmediatePropagation(), true);
    const heard: string[] = [];
    const stop = onEarlyPress((e) => heard.push(e.type));
    page.dispatchEvent(new Event("click"));
    page.dispatchEvent(new Event("dblclick"));
    expect(heard).toEqual(["click", "dblclick"]);
    stop();
    page.dispatchEvent(new Event("click"));
    expect(heard).toHaveLength(2);
  });

  it("comes in with the frame, which holds Hadi's provider, and the rows use it", () => {
    expect(readFileSync("components/pages/Frame.tsx", "utf8")).toContain('import "@/components/pages/earlyPress";');
    const rows = readFileSync("components/pages/records/useRowWork.tsx", "utf8");
    expect(rows).toContain("onEarlyPress(");
    expect(rows).not.toMatch(/document\.addEventListener\("(click|dblclick)"/);
  });
});
