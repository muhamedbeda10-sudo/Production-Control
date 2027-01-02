import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import "@/tests/in2026";
import { bookSeen } from "./bookSeen";
import { shownAs } from "./shownAs";

async function seen(fill: (ws: ExcelJS.Worksheet, book: ExcelJS.Workbook) => void) {
  const book = new ExcelJS.Workbook();
  fill(book.addWorksheet("One", { views: [{ rightToLeft: true }] }), book);
  return bookSeen(await book.xlsx.writeBuffer() as ArrayBuffer);
}

describe("an Excel file looked at in the chat", () => {
  it("shows each formula's result in its format, the colours, and the sheets that are not hidden", async () => {
    const [s, ...rest] = await seen((ws, book) => {
      ws.getCell("A1").value = { formula: "B1*2", result: 1234.5 };
      ws.getCell("A1").numFmt = "#,##0.0"; ws.getCell("A1").font = { bold: true, color: { argb: "FF112233" } };
      ws.getCell("B1").value = new Date(Date.UTC(2026, 11, 8)); ws.getCell("B1").numFmt = "dd mmm";
      ws.getCell("C1").value = "x"; ws.getCell("C1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFAABBCC" } };
      book.addWorksheet("Data", { state: "hidden" }).getCell("A1").value = 1;
    });
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ name: "One", rtl: true, more: false });
    expect(s.rows).toEqual([[{ t: "1,234.5", bold: true, ink: "112233", align: "right" }, { t: "Tue 8 Dec" }, { t: "x", fill: "AABBCC" }]]);
  });
  it("a merged cell stands once, as wide as it is, and a hidden column is not there", async () => {
    const [s] = await seen((ws) => {
      ws.mergeCells("A1:C1"); ws.getCell("A1").value = "Title";
      ["A2", "B2", "C2"].forEach((a, i) => { ws.getCell(a).value = i; });
      ws.getColumn(2).hidden = true;
    });
    expect(s.rows[0]).toEqual([{ t: "Title", wide: 2 }, null]);
    expect(s.rows[1].map((c) => c?.t)).toEqual(["0", "2"]);
  });
  it("a long text runs on over the empty cells beside it, and a formula that gives 0 says 0", async () => {
    const [s] = await seen((ws) => {
      ws.getCell("A1").value = "what to know before it is sent"; ws.getCell("D1").value = 1;
      ws.getCell("A2").value = { formula: "1-1", result: 0 }; ws.getCell("B2").value = "a text that is longer than its cell"; ws.getCell("C2").value = 7;
    });
    expect(s.rows[0]).toEqual([{ t: "what to know before it is sent", wide: 3 }, null, null, { t: "1", align: "right" }]);
    expect(s.rows[1].map((c) => c?.t)).toEqual(["0", "a text that is longer than its cell", "7", ""]);
  });
  it("the room under a chart is not walked through", async () => {
    const [s] = await seen((ws) => { ws.getCell("A1").value = "a"; ws.getCell("A30").value = "b"; });
    expect(s.rows.map((r) => r[0]?.t)).toEqual(["a", "", "", "b"]);
  });
  it("a zero with a word of its own reads as that word", () => expect([shownAs(0, '#,##0;-#,##0;"–"'), shownAs(5, '#,##0" pcs"'), shownAs("a", "")]).toEqual(["–", "5 pcs", "a"]));
  it.each([[2.5, "#,##0.##", "2.5"], [2, "#,##0.##", "2"], [1.5, "", "1.5"], [0.125, "0.0%", "12.5%"], [0.7, "0%", "70%"], [5, "+#,##0;-#,##0;0", "+5"], [-5, "+#,##0;-#,##0;0", "-5"], [-0.4, "#,##0", "0"], [7, ";;;", ""], [6, '0.0" h"', "6.0 h"], [1234567, "#,##0", "1,234,567"], [3, '[Red]"over "0', "over 3"]])("%s by %s reads %s", (v, f, said) => expect(shownAs(v, f)).toBe(said));
});
