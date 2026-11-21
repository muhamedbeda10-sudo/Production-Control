import { describe, expect, it } from "vitest";
import { PHOTO_READ_FORMAT, matchMo, ordersOfBom, photoDept, photoItem, photoQty, photoReadOutput, photoReadPrompt, photoRowIssue, photoRows, photoSheetDate, photoReadFailure, type PhotoOrder } from "./photoOutput";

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

describe("photoRowIssue", () => {
  const ok = { mo: "MO-26001", item: "TN" as const, dept: "Welding" as const, qty: 3 };
  it("passes a full row", () => expect(photoRowIssue(ok, orders, all)).toBeNull());
  it("asks for what is missing", () => {
    expect(photoRowIssue({ ...ok, mo: "" }, orders, all)).toMatch(/MO/);
    expect(photoRowIssue({ ...ok, item: "" }, orders, all)).toMatch(/component/);
    expect(photoRowIssue({ ...ok, dept: "" }, orders, all)).toMatch(/department/);
    expect(photoRowIssue({ ...ok, qty: 0 }, orders, all)).toMatch(/pieces/);
  });
  it("refuses an order on hold, a department not the person's, the core frame painted", () => {
    expect(photoRowIssue({ ...ok, mo: "MO-26113" }, orders, all)).toMatch(/on hold/);
    expect(photoRowIssue(ok, orders, ["Cut"])).toMatch(/do not record/);
    expect(photoRowIssue({ ...ok, item: "CF", dept: "Painting" }, orders, all)).toMatch(/shot blasted/);
  });
});

describe("photoRows", () => {
  it("turns the model's lines into rows to check", () => {
    const rows = photoRows([
      { mo: "mo-26002", item: "tn", dept: "Weld", qty: 4, text: "26002 TN 4", sure: true },
      { bom: "14002E13M13", item: "CB", dept: "Welding", qty: 2, sure: false },
      { mo: "MO-99999", item: "TC", dept: "Cut", qty: 1, sure: true },
      { item: "TC", dept: "", qty: 1, sure: true },
    ], orders, all);
    expect(rows[0]).toMatchObject({ mo: "MO-26002", bom: "14002E13M13", item: "TN", dept: "Welding", qty: 4, issue: null, unsure: false });
    // a BOM alone goes on its first open order — changed in the popup if need be
    expect(rows[1]).toMatchObject({ mo: "MO-26001", unsure: true, issue: null });
    expect(rows[2].mo).toBe("");
    expect(rows[2].issue).toMatch(/MO-99999 matches no open order/);
    expect(rows[3].issue).toMatch(/MO/);
    expect(new Set(rows.map((r) => r.key)).size).toBe(4);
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
