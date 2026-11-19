import { describe, expect, it } from "vitest";
import { reportStudioQuestion, AI_QUICK_ACTIONS, composeQuickQuestion, periodText, quickActionsFor, quickDefaults, quickFieldsFor, SAVE_FORM_QUESTION, SUGGEST_REPORTS_QUESTION, editReportQuestion, runReportQuestion, scheduleReportQuestion, tailorIdeaQuestion,
} from "./aiQuickActions";

describe("the assistant's quick actions", () => {
  it("each has a unique id, and every select's default is one of its options", () => {
    const ids = AI_QUICK_ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of AI_QUICK_ACTIONS) {
      for (const f of a.fields) {
        if (f.type === "select") expect(f.options?.map((o) => o.value)).toContain(f.defaultValue);
      }
    }
  });

  it("shows the automation tile only to whoever may make automations", () => {
    expect(quickActionsFor({ automations: false }).some((a) => a.id === "automation")).toBe(false);
    expect(quickActionsFor({ automations: true }).some((a) => a.id === "automation")).toBe(true);
  });

  it("offers the saved reports' tile after the report tile, only when there are any, and asks for the one picked", () => {
    expect(quickActionsFor({ automations: false }).some((a) => a.id === "saved")).toBe(false);
    const tiles = quickActionsFor({ automations: false, reports: [{ id: 3, name: "Monthly material" }, { id: 5, name: "Plant pack" }] });
    expect(tiles.map((a) => a.id).slice(0, 2)).toEqual(["report", "saved"]);
    const saved = tiles[1];
    expect(saved.fields[0]).toMatchObject({ name: "report", type: "select", defaultValue: "3", options: [{ value: "3", label: "Monthly material" }, { value: "5", label: "Plant pack" }] });
    const q = composeQuickQuestion("saved", { report: "5", period: "lastMonth", notes: "in English" });
    expect(q).toContain("#5");
    expect(q).toContain("الشهر اللي فات");
    expect(q).toContain("run_report");
    expect(q).toContain("in English");
    expect(composeQuickQuestion("saved", { report: "5", period: "saved" })).not.toContain("عن ");
    expect(composeQuickQuestion("saved", { report: "abc" })).toBeNull();
  });

  it("writes a question for every tile but scan, from its form's defaults", () => {
    for (const a of AI_QUICK_ACTIONS) {
      const defaults = Object.fromEntries(a.fields.map((f) => [f.name, f.defaultValue ?? ""]));
      const q = composeQuickQuestion(a.id, { ...defaults, change: "عامل زيادة", by: "2026-11-15", what: "MOs من غير خامة", mo: "MO/123", kva: "1000", qty: "20", name: "Fab surplus", details: "BOM, unit, qty", month: "November 2026" });
      if (a.id === "scan") expect(q).toBeNull();
      else expect(q?.length).toBeGreaterThan(20);
    }
  });

  it("asks what looks wrong from the data guard first, then what the app still keeps", () => {
    const q = composeQuickQuestion("problems");
    expect(q).toContain("get_data_guard");
    expect(q).toContain("hold");
    expect(q).not.toContain("المراقبة");
  });

  it("writes the report from what was picked", () => {
    const q = composeQuickQuestion("report", { topic: "stops", period: "last7", dept: "Welding", line: "LV", compare: "plan", format: "excel", notes: "  by   shift " });
    expect(q).toContain("توقفات الماكينات");
    expect(q).toContain("آخر 7 أيام");
    expect(q).toContain("لقسم Welding");
    expect(q).toContain("الـ LV");
    expect(q).toContain("بالخطة");
    expect(q).toContain("ملف Excel");
    expect(q).toContain("ملاحظات: by shift");
  });

  it("leaves the line to the screen and every department when not picked", () => {
    const q = composeQuickQuestion("report", { topic: "output", period: "month", dept: "all", line: "screen", compare: "none", format: "summary" })!;
    expect(q).toContain("لكل الأقسام");
    expect(q).not.toContain("TR");
    expect(q).not.toContain("ملاحظات");
  });

  it("needs what a form cannot do without", () => {
    expect(composeQuickQuestion("whatif", { change: "   " })).toBeNull();
    expect(composeQuickQuestion("deadline", { by: "next week" })).toBeNull();
    expect(composeQuickQuestion("deadline", { by: "2026-02-30" })).toBeNull();
    expect(composeQuickQuestion("automation", {})).toBeNull();
    expect(composeQuickQuestion("table", { do: "new", name: "Fab surplus", details: "BOM, unit, qty" })).toContain('اعمل جدول جديد عندك اسمه "Fab surplus"');
    expect(composeQuickQuestion("table", { do: "add", name: "Fab surplus", details: "units of BOM 12345" })).toContain('ضيف على جدول "Fab surplus": units of BOM 12345');
    expect(composeQuickQuestion("table", { do: "ask", name: "Fab surplus", details: "how many?" })).toContain('من جدول "Fab surplus": how many?');
    expect(composeQuickQuestion("table", { do: "change", name: "Fab surplus", details: "" })).toBeNull();
    expect(composeQuickQuestion("deadline", { by: "2026-11-15" })).toContain("الأوردرات المتأخرة");
  });

});

describe("the planner's tiles", () => {
  it("asks for the station and rule picked", () => {
    const q = composeQuickQuestion("dispatch", { station: "finish", rule: "EDD" })!;
    expect(q).toContain("الدهان");
    expect(q).toContain("EDD");
    expect(composeQuickQuestion("dispatch", {})).toContain("النسبة الحرجة");
    expect(composeQuickQuestion("io", { station: "cut", weeks: "8" })).toContain("آخر 8 أسابيع");
    expect(composeQuickQuestion("load", { weeks: "2" })).toContain("الأسبوعين");
    expect(composeQuickQuestion("learn", { idea: "dbr" })).toContain("DBR");
    expect(composeQuickQuestion("stock", {})).toContain("Physical Material");
  });
  it("a rush order needs a rating, a whole quantity and a real date", () => {
    expect(composeQuickQuestion("rush", { kva: "1000", qty: "20", by: "2026-11-15" })).toContain("20 محول 1000 kVA");
    expect(composeQuickQuestion("rush", { kva: "1000", qty: "twenty", by: "2026-11-15" })).toBeNull();
    expect(composeQuickQuestion("rush", { kva: "1000", qty: "0", by: "2026-11-15" })).toBeNull();
    expect(composeQuickQuestion("rush", { kva: "", qty: "5", by: "2026-11-15" })).toBeNull();
    expect(composeQuickQuestion("rush", { kva: "1000", qty: "5", by: "soon" })).toBeNull();
  });
  it("tracing or releasing an order needs the order", () => {
    expect(composeQuickQuestion("late", { mo: "  " })).toBeNull();
    expect(composeQuickQuestion("release", {})).toBeNull();
    expect(composeQuickQuestion("late", { mo: "MO/77" })).toContain("MO/77");
    expect(composeQuickQuestion("release", { mo: "MO/77" })).toContain("الـ nesting");
  });
});

describe("periodText", () => {
  it("reads the dates over the period, in order", () => {
    expect(periodText({ period: "week", from: "2026-10-26", to: "2026-10-01" })).toBe("من 2026-10-01 لـ 2026-10-26");
    expect(periodText({ period: "week", from: "2026-10-01" })).toBe("من 2026-10-01 لحد النهارده");
    expect(periodText({ to: "2026-10-01" })).toBe("لحد 2026-10-01");
  });
  it("reads the period picked, this month by default", () => {
    expect(periodText({ period: "yesterday" })).toBe("إمبارح");
    expect(periodText({ period: "bogus" })).toBe("الشهر ده");
    expect(periodText({ period: "week", from: "26/10/2026" })).toBe("الأسبوع ده");
  });
});

describe("a tile's form, worded for what was picked", () => {
  const fieldsOf = (id: string) => AI_QUICK_ACTIONS.find((a) => a.id === id)!.fields;

  it("opens on each field's default", () => {
    expect(quickDefaults(fieldsOf("table"))).toEqual({ do: "new", name: "", details: "" });
    expect(quickDefaults(fieldsOf("report")).period).toBe("month");
    // a list that names no default opens on its first choice, never on none
    expect(quickDefaults([{ name: "x", label: "X", type: "select", options: [{ value: "a", label: "A", ar: "" }] }, { name: "t", label: "T", type: "text" }])).toEqual({ x: "a", t: "" });
  });

  it("words the table's details for what was picked, each choice needing them", () => {
    const fields = fieldsOf("table");
    const details = (pick: string) => quickFieldsFor(fields, { do: pick }).find((f) => f.name === "details")!;
    expect(details("new").label).toBe("Its columns and rules");
    expect(details("ask").label).toBe("Your question");
    for (const pick of ["new", "add", "change", "ask"]) {
      expect(details(pick).required).toBe(true);
      // what the form requires is what the question cannot be written without
      expect(composeQuickQuestion("table", { do: pick, name: "Fab surplus", details: "" })).toBeNull();
    }
    expect(details("add").placeholder).not.toBe(details("ask").placeholder);
  });

  it("leaves a field as it is without a wording for the choice, and drops a hidden one", () => {
    const fields = [
      { name: "do", label: "Do", type: "select" as const },
      { name: "x", label: "X", type: "text" as const, per: { of: "do", choices: { a: { label: "A's X" }, b: { hidden: true } } } },
    ];
    expect(quickFieldsFor(fields, { do: "a" }).map((f) => f.label)).toEqual(["Do", "A's X"]);
    expect(quickFieldsFor(fields, { do: "b" }).map((f) => f.name)).toEqual(["do"]);
    expect(quickFieldsFor(fields, { do: "other" }).map((f) => f.label)).toEqual(["Do", "X"]);
    expect(quickFieldsFor(fields, {}).map((f) => f.label)).toEqual(["Do", "X"]);
  });

  it("words every choice of the field it follows", () => {
    for (const a of AI_QUICK_ACTIONS) {
      for (const f of a.fields) {
        if (!f.per) continue;
        const of = a.fields.find((x) => x.name === f.per!.of);
        expect(of?.options?.map((o) => o.value).sort()).toEqual(Object.keys(f.per.choices).sort());
      }
    }
  });
});

describe("the Reports pane's questions", () => {
  it("names the report by its name and id, and tells the assistant to change it in part", () => {
    const q = editReportQuestion({ id: 3, name: "Monthly  material", kind: "file" });
    expect(q).toContain("«Monthly material» (#3)");
    expect(q).toContain("get_report");
    expect(q).toContain("save_report");
    expect(q.endsWith("التعديل المطلوب: ")).toBe(true);
    expect(editReportQuestion({ id: 4, name: "ATC plan", kind: "format" })).toContain("الفورمات المحفوظ «ATC plan» (#4)");
    expect(tailorIdeaQuestion({ key: "daily-production-pack", name: "Daily production pack" })).toContain("المفتاح daily-production-pack");
    expect(SUGGEST_REPORTS_QUESTION).toContain("list_report_ideas");
  });

  it("asks for a form to be kept and for a report on a schedule", () => {
    expect(SAVE_FORM_QUESTION).toContain("save_report");
    expect(SAVE_FORM_QUESTION).toContain("read_excel_template");
    const q = scheduleReportQuestion({ id: 6, name: "Daily report form" });
    expect(q).toContain("«Daily report form» (#6)");
    expect(q).toContain("create_automation");
    // a form runs like any saved report
    expect(runReportQuestion({ id: 6, name: "Daily report form", kind: "form" })).toBe(composeQuickQuestion("saved", { report: "6", period: "saved" }));
  });

  it("starts the work on a report open beside the chat, naming it for the assistant", () => {
    const q = reportStudioQuestion({ id: 6, name: "Daily  report form", form: "Daily.xlsx" });
    expect(q).toContain("«Daily report form» (#6)");
    expect(q).toContain("edit_form");
    expect(q).toContain("reportId 6");
    expect(q.endsWith("أول تعديل: ")).toBe(true);
    // any other report is run first, so the person sees it, then changed in part and run again
    const r = reportStudioQuestion({ id: 2, name: "Daily Production Report", form: null });
    expect(r).toContain("«Daily Production Report» (#2)");
    expect(r).toContain("run_report");
    expect(r).toContain("save_report بالـ id 2");
    expect(r).not.toContain("edit_form");
  });

  it("runs a report as the chat's tile does, and makes a file in a format", () => {
    expect(runReportQuestion({ id: 3, name: "Monthly material", kind: "both" })).toBe(composeQuickQuestion("saved", { report: "3", period: "saved" }));
    expect(runReportQuestion({ id: 4, name: "ATC plan", kind: "format" })).toContain("like {report}");
  });
});
