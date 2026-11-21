import { describe, expect, it } from "vitest";
import { PHOTO_READ_FORMAT, sheetDept, matchMo, photoMatch, photoReadFormat, resolvePhotoTarget, ordersOfBom, photoDept, photoItem, photoQty, photoReadOutput, photoReadPrompt, photoRowIssue, photoRows, photoSheetDate, photoReadFailure, type PhotoOrder } from "./photoOutput";

const orders: PhotoOrder[] = [
  { mo: "MO-26001", bom: "14002E13M13", kva: "500", required: 10, onHold: false },
  { mo: "MO-26002", bom: "14002E13M13", kva: "500", required: 5, onHold: false },
  { mo: "MO-26113", bom: "12011E14M12", kva: "250", required: 4, onHold: true },
];
const all = ["Cut", "Welding", "ShotBlast", "Painting"];

describe("photoDept / photoItem / photoQty", () => {
  it("reads the departments as the sheets name them", () => {
    expect(photoDept("Fab")).toBe("Cut");
    expect(photoDept("SHB")).toBe("ShotBlast");
    expect(photoDept("shot blast")).toBe("ShotBlast");
    expect(photoDept("لحام")).toBe("Welding");
    expect(photoDept("Painting")).toBe("Painting");
    expect(photoDept("")).toBe("");
    expect(photoDept("assembly")).toBe("");
  });
  it("reads the components by code or name", () => {
    expect(photoItem("tn")).toBe("TN");
    expect(photoItem("Top Cover")).toBe("TC");
    expect(photoItem("xx")).toBe("");
  });
  it("takes whole positive pieces only", () => {
    expect(photoQty(4)).toBe(4);
    expect(photoQty("12 pcs")).toBe(12);
    expect(photoQty(2.6)).toBe(3);
    expect(photoQty(0)).toBe(0);
    expect(photoQty(-3)).toBe(0);
    expect(photoQty("abc")).toBe(0);
  });
});

describe("matchMo / ordersOfBom", () => {
  it("matches the code in any case and spacing", () => {
    expect(matchMo("mo-26001", orders)?.mo).toBe("MO-26001");
    expect(matchMo(" MO 26002 ", orders)?.mo).toBe("MO-26002");
  });
  it("matches the last digits only when one order ends with them", () => {
    expect(matchMo("113", orders)?.mo).toBe("MO-26113");
    expect(matchMo("2600", orders)).toBeNull(); // no order ends with it
    expect(matchMo("01", orders)).toBeNull(); // too short to trust
  });
  it("lists a BOM's open orders in their order", () => {
    expect(ordersOfBom("14002e13m13", orders).map((o) => o.mo)).toEqual(["MO-26001", "MO-26002"]);
  });
});

describe("resolvePhotoTarget / photoMatch", () => {
  it("reads an MO as that order and a BOM as its open orders, in their order", () => {
    expect(resolvePhotoTarget("mo-26002", orders)).toEqual({ kind: "mo", code: "MO-26002", bom: "14002E13M13", mos: ["MO-26002"], held: [] });
    expect(resolvePhotoTarget("14002E13M13", orders)).toMatchObject({ kind: "bom", code: "14002E13M13", mos: ["MO-26001", "MO-26002"] });
  });
  it("finds the code among the words written beside it", () => {
    expect(resolvePhotoTarget("14002E13M13 400", orders)?.kind).toBe("bom");
  });
  it("names the orders on hold", () => {
    expect(resolvePhotoTarget("12011E14M12", orders)).toMatchObject({ mos: ["MO-26113"], held: ["MO-26113"] });
  });
  it("is null for nothing open", () => expect(resolvePhotoTarget("40013E11M11", orders)).toBeNull());
  it("colours green, yellow, red", () => {
    expect(photoMatch({ target: "MO-26001", unsure: false }, orders)).toBe("sure");
    expect(photoMatch({ target: "MO-26001", unsure: true }, orders)).toBe("unsure");
    expect(photoMatch({ target: "40013E11M11", unsure: false }, orders)).toBe("none");
  });
});

describe("photoRowIssue", () => {
  const ok = { target: "MO-26001", item: "TN" as const, dept: "Welding", qty: 3 };
  it("passes a full row, on an MO or on a BOM", () => {
    expect(photoRowIssue(ok, orders, all)).toBeNull();
    expect(photoRowIssue({ ...ok, target: "14002E13M13" }, orders, all)).toBeNull();
  });
  it("asks for what is missing", () => {
    expect(photoRowIssue({ ...ok, target: "" }, orders, all)).toMatch(/MO or the BOM/);
    expect(photoRowIssue({ ...ok, target: "40013E11M11" }, orders, all)).toMatch(/matches no open order or BOM/);
    expect(photoRowIssue({ ...ok, item: "" }, orders, all)).toMatch(/component/);
    expect(photoRowIssue({ ...ok, dept: "" }, orders, all)).toMatch(/department/);
    expect(photoRowIssue({ ...ok, qty: 0 }, orders, all)).toMatch(/pieces/);
  });
  it("refuses an order on hold, a department not the person's, the core frame painted", () => {
    expect(photoRowIssue({ ...ok, target: "MO-26113" }, orders, all)).toMatch(/on hold/);
    expect(photoRowIssue({ ...ok, target: "12011E14M12" }, orders, all)).toMatch(/Every open order .* on hold/);
    expect(photoRowIssue(ok, orders, ["Cut"])).toMatch(/do not record/);
    expect(photoRowIssue({ ...ok, item: "CF", dept: "Painting" }, orders, all)).toMatch(/shot blasted/);
  });
  it("needs no component on the LV line, and speaks of stages", () => {
    expect(photoRowIssue({ target: "MO-26001", item: "", dept: "Bending", qty: 2 }, orders, ["Punching", "Bending"], "LV")).toBeNull();
    expect(photoRowIssue({ target: "MO-26001", item: "", dept: "", qty: 2 }, orders, ["Bending"], "LV")).toMatch(/stage/);
  });
});

describe("photoRows", () => {
  it("keeps the code as read — matched or not — and its words", () => {
    const rows = photoRows([
      { mo: "mo-26002", item: "tn", dept: "Weld", qty: 4, text: "26002 TN 4", sure: true },
      { bom: "14002E13M13", item: "CB", dept: "Welding", qty: 2, sure: false },
      { mo: "", bom: "40013E11M11", item: "TC", dept: "Cut", qty: 1, sure: true },
      { mo: "MO-99999", item: "TC", dept: "Cut", qty: 1, sure: true },
    ], orders);
    expect(rows[0]).toMatchObject({ target: "MO-26002", item: "TN", dept: "Welding", qty: 4, unsure: false });
    expect(rows[1]).toMatchObject({ target: "14002E13M13", unsure: true });
    expect(rows[2].target).toBe("40013E11M11");
    expect(rows[3].target).toBe("MO-99999");
    expect(new Set(rows.map((r) => r.key)).size).toBe(4);
  });
  it("reads the panels' stages on the LV line, with no component", () => {
    const [r] = photoRows([{ mo: "MO-26001", item: "TN", dept: "ثني", qty: 3, sure: true }], orders, "LV");
    expect(r).toMatchObject({ item: "", dept: "Bending" });
    expect(photoDept("Punch", "LV")).toBe("Punching");
  });
});

describe("photoSheetDate / photoReadPrompt", () => {
  it("keeps a real date no later than today", () => {
    expect(photoSheetDate("2026-11-20", "2026-11-21")).toBe("2026-11-20");
    expect(photoSheetDate("2026-11-22", "2026-11-21")).toBeNull();
    expect(photoSheetDate("2026-02-30", "2026-11-21")).toBeNull();
    expect(photoSheetDate("", "2026-11-21")).toBeNull();
  });
  it("lists the open orders and the person's departments", () => {
    const p = photoReadPrompt({ orders, depts: ["Welding"], dayISO: "2026-11-21" });
    expect(p).toContain("MO-26001\t14002E13M13");
    expect(p).toContain("records: Welding");
    expect(p).toContain("2026-11-21");
    expect(photoReadPrompt({ orders, depts: ["Bending"], dayISO: "2026-11-21", line: "LV" })).toContain("Punching");
  });
  it("asks the LV read for its stages", () => {
    const f = photoReadFormat("LV") as { schema: { properties: { rows: { items: { properties: { dept: { enum: string[] } } } } } } };
    expect(f.schema.properties.rows.items.properties.dept.enum).toEqual(["Punching", "Bending", "Painting"]);
  });
});

describe("PHOTO_READ_FORMAT / photoReadOutput", () => {
  it("is a structured-output schema the API takes: every object closed, no numeric or length limits", () => {
    expect(PHOTO_READ_FORMAT.type).toBe("json_schema");
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      const o = node as Record<string, unknown>;
      if (o.type === "object") expect(o.additionalProperties).toBe(false);
      for (const k of ["minimum", "maximum", "multipleOf", "minLength", "maxLength", "minItems", "maxItems"]) expect(o[k]).toBeUndefined();
      for (const v of Object.values(o)) walk(v);
    };
    walk(PHOTO_READ_FORMAT.schema);
  });

  it("reads the JSON of the reply's text", () => {
    const r = photoReadOutput({ stop_reason: "end_turn", content: [{ type: "thinking" }, { type: "text", text: '{"rows":[{"item":"CF","dept":"Cut","qty":3,"sure":true}],"note":"ok"}' }] });
    expect(r).toEqual({ rows: [{ item: "CF", dept: "Cut", qty: 3, sure: true }], note: "ok" });
  });

  it("trusts nothing from a refusal, a cut-off reply, or text that is not a JSON object", () => {
    expect(photoReadOutput({ stop_reason: "refusal", content: [{ type: "text", text: '{"rows":[]}' }] })).toBeNull();
    expect(photoReadOutput({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"rows":[{"item":' }] })).toBeNull();
    expect(photoReadOutput({ stop_reason: "end_turn", content: [{ type: "text", text: "[1,2]" }] })).toBeNull();
    expect(photoReadOutput({ stop_reason: "end_turn", content: [] })).toBeNull();
  });
});

describe("photoReadFailure", () => {
  it("names the cause instead of always saying try again", () => {
    expect(photoReadFailure(400, '400 {"type":"error","error":{"type":"invalid_request_error","message":"tool_choice: type \\"tool\\" is not supported"}}')).toMatch(/refused the request \(tool_choice/);
    expect(photoReadFailure(401, "")).toMatch(/API key/);
    expect(photoReadFailure(529, "")).toMatch(/busy/);
    expect(photoReadFailure(500, "")).toMatch(/busy/);
    expect(photoReadFailure(undefined, "fetch failed")).toMatch(/could not be reached/);
    expect(photoReadFailure(404, "")).toMatch(/error 404/);
  });
});

describe("sheets", () => {
  it("keys each sheet's rows apart and keeps the sheet on the row", () => {
    const a = photoRows([{ mo: "MO-26001", item: "TN", dept: "Cut", qty: 1, sure: true }], orders, "TR", 0);
    const b = photoRows([{ mo: "MO-26001", item: "TN", dept: "Welding", qty: 1, sure: true }], orders, "TR", 1);
    expect(a[0]).toMatchObject({ sheet: 0, key: "s0r0" });
    expect(b[0]).toMatchObject({ sheet: 1, key: "s1r0" });
  });
  it("opens a sheet on the department most of its rows name, when the person records it", () => {
    expect(sheetDept([{ dept: "Welding" }, { dept: "Welding" }, { dept: "Cut" }], all)).toBe("Welding");
    expect(sheetDept([{ dept: "Welding" }], ["Cut"])).toBe("");
    expect(sheetDept([{ dept: "" }], ["Painting"])).toBe("Painting");
    expect(sheetDept([], all)).toBe("");
  });
});
