import { describe, expect, it } from "vitest";
import { fromPlannerFrame, parsePlannerBar, plannerBarHeard, plannerBarPress, withPick } from "./plannerBar";

const bar = (...items: unknown[]) => ({ type: "planning:bar", items });
/** The items this app draws of a message. */
const drawn = (data: unknown) => parsePlannerBar(data)?.items;

describe("parsePlannerBar: what the frame may ask this app to draw", () => {
  it("reads a button, a choice and a status pill", () => {
    expect(drawn(bar(
      { kind: "choice", id: "0:Plan sections", look: "tabs", label: "Plan sections", value: "days", options: [{ value: "overview", label: "Overview", icon: "layout-grid" }, { value: "days", label: "Days", count: "5" }] },
      { kind: "text", id: "1:RELEASE OK 13/13", label: "RELEASE OK 13/13", tone: "ok", icon: "shield-check" },
      { kind: "button", id: "2:Excel", label: "Excel", tone: "primary", icon: "download", end: true },
      { kind: "button", id: "3:Sync now", label: "Sync now", tone: "secondary", busy: true, disabled: true, title: "Take in the CSV files" },
      { kind: "button", id: "4:BLOCKED 12/13", label: "BLOCKED 12/13", tone: "secondary", status: "bad", icon: "shield-alert" },
      { kind: "button", id: "5:Open folder", label: "Open folder", tone: "secondary", icon: "folder-open", compact: true, end: true },
    ))).toEqual([
      { kind: "choice", id: "0:Plan sections", look: "tabs", label: "Plan sections", value: "days", end: false, options: [{ value: "overview", label: "Overview", icon: "layout-grid" }, { value: "days", label: "Days", count: "5" }] },
      { kind: "text", id: "1:RELEASE OK 13/13", label: "RELEASE OK 13/13", tone: "ok", icon: "shield-check", busy: false, title: undefined, end: false },
      { kind: "button", id: "2:Excel", label: "Excel", tone: "primary", icon: "download", compact: false, disabled: false, busy: false, title: undefined, end: true },
      { kind: "button", id: "3:Sync now", label: "Sync now", tone: "secondary", icon: undefined, compact: false, disabled: true, busy: true, title: "Take in the CSV files", end: false },
      { kind: "button", id: "4:BLOCKED 12/13", label: "BLOCKED 12/13", tone: "secondary", status: "bad", icon: "shield-alert", compact: false, disabled: false, busy: false, end: false },
      { kind: "button", id: "5:Open folder", label: "Open folder", tone: "secondary", icon: "folder-open", compact: true, disabled: false, busy: false, end: true },
    ]);
  });

  it("an empty bar is a bar: the page has none", () => {
    expect(parsePlannerBar(bar())).toEqual({ items: [], locked: false });
  });

  it("is null for anything that is not a bar", () => {
    for (const data of [null, undefined, "planning:bar", 7, [], { type: "planning:location", href: "/planning/" }, { type: "planning:bar" }, { type: "planning:bar", items: "x" }, bar(...Array.from({ length: 25 }, (_, i) => ({ kind: "button", id: `${i}`, label: "x", tone: "ghost" })))]) {
      expect(parsePlannerBar(data)).toBeNull();
    }
  });

  it("leaves out an item it does not know or that is malformed, and draws the rest", () => {
    const ok = { kind: "button", id: "ok", label: "Refresh", tone: "ghost" };
    const got = drawn(bar(
      { kind: "html", id: "a", label: "<b>x</b>", html: "<img onerror=alert(1)>" },
      { kind: "button", id: "b", label: "No tone" },
      { kind: "button", id: "c".repeat(161), label: "Id too long", tone: "primary" },
      { kind: "button", id: "d", label: "", tone: "primary" },
      { kind: "button", label: "No id", tone: "primary" },
      { kind: "choice", id: "e", label: "Empty", look: "seg", value: "0", options: [] },
      { kind: "choice", id: "f", label: "Bad option", look: "seg", value: "0", options: [{ value: 1, label: "x" }] },
      { kind: "choice", id: "g", label: "Bad look", look: "menu", value: "0", options: [{ value: "0", label: "x" }] },
      { kind: "text", id: "h", label: "x", tone: "loud" },
      "button", null, ok,
    ));
    expect(got?.map((i) => i.id)).toEqual(["ok"]);
  });

  it("takes an icon by a plain name only, and never a link or markup with an item", () => {
    const [b] = drawn(bar({ kind: "button", id: "a", label: "Go", tone: "primary", icon: "<svg onload=x>", href: "https://elsewhere.example/", html: "<a>" }))!;
    expect(b).toEqual({ kind: "button", id: "a", label: "Go", tone: "primary", icon: undefined, compact: false, disabled: false, busy: false, title: undefined, end: false });
  });

  it("cuts a label that is too long instead of losing its control", () => {
    const long = "Delete " + "x".repeat(200);
    const [b] = drawn(bar({ kind: "button", id: "0:Delete", label: long, tone: "danger", title: "t".repeat(400) }))!;
    expect(b.label).toHaveLength(120);
    expect(b.label.endsWith("…")).toBe(true);
    expect(b.kind === "button" && b.title).toHaveLength(300);
  });

  it("reads the bar's number and whether a dialog is open in the frame, and answers with the number and what is drawn", () => {
    const told = parsePlannerBar({ ...bar({ kind: "button", id: "0:Refresh", label: "Refresh", tone: "ghost" }, { kind: "html", id: "1:x", label: "x" }), locked: true, n: 7 })!;
    expect(told).toMatchObject({ locked: true, n: 7 });
    expect(plannerBarHeard(told)).toEqual({ type: "planning:bar-heard", drawn: 1, n: 7 });
    const plain = parsePlannerBar({ ...bar(), locked: "yes", n: "7" })!;
    expect(plain).toEqual({ items: [], locked: false });
    expect(plannerBarHeard(plain)).toEqual({ type: "planning:bar-heard", drawn: 0 });
  });

  it("shows a pick at once, only an option the choice has", () => {
    const items = drawn(bar(
      { kind: "choice", id: "0:Source", look: "select", label: "Source", value: "all", options: [{ value: "all", label: "All" }, { value: "app", label: "From the app" }] },
      { kind: "button", id: "1:Refresh", label: "Refresh", tone: "ghost" },
    ))!;
    expect(withPick(items, "0:Source", "app")[0]).toMatchObject({ value: "app" });
    expect(withPick(items, "0:Source", "nope")).toEqual(items);
    expect(withPick(items, "1:Refresh", "app")).toEqual(items);
  });

  it("keeps the first of two items with one id", () => {
    expect(drawn(bar({ kind: "button", id: "a", label: "One", tone: "ghost" }, { kind: "button", id: "a", label: "Two", tone: "ghost" }))?.map((i) => i.label)).toEqual(["One"]);
  });
});

describe("the press and whose message it is", () => {
  it("names the item, and the option of a choice", () => {
    expect(plannerBarPress("2:Excel")).toEqual({ type: "planning:bar-press", id: "2:Excel" });
    expect(plannerBarPress("0:Plan sections", "days")).toEqual({ type: "planning:bar-press", id: "0:Plan sections", value: "days" });
  });

  it("hears only the frame's own window on this app's origin", () => {
    const frame = {}, other = {};
    expect(fromPlannerFrame(frame, "https://atc.example", frame, "https://atc.example")).toBe(true);
    expect(fromPlannerFrame(other, "https://atc.example", frame, "https://atc.example")).toBe(false);
    expect(fromPlannerFrame(frame, "https://elsewhere.example", frame, "https://atc.example")).toBe(false);
    expect(fromPlannerFrame(null, "https://atc.example", null, "https://atc.example")).toBe(false);
  });
});

it("accepts bounded plan searches and updates the field immediately on input", () => {
  const search = { kind: "search", id: "q", label: "Plan or folder…", value: "" };
  const items = drawn(bar(search))!;
  expect(withPick(items, "q", "Week 50")).toEqual([{ ...search, end: false, value: "Week 50" }]);
  expect(drawn(bar({ ...search, value: "x".repeat(257) }))).toEqual([]);
  expect(drawn(bar({ ...search, value: 42 }))).toEqual([]);
  expect(drawn(bar({ ...search, label: "" }))).toEqual([]);
});
