import { downloadWorkbook } from "@/components/downloadXlsx";
import { LINE_NAME } from "@/lib/domain/lines";
import type { TodayPage as Feed } from "@/lib/server/todayPage";
import { FINISHED, finishedWords, mostWords, outsideWords, shareWords, STATE } from "./dayWords";

/** Today's machines and departments as an Excel file; it comes with its press (docs/performance.md 3). */
export async function dayExcel(page: Feed, day: string) {
  await downloadWorkbook([
    { name: "Machines", rows: page.machines.map((m) => ({ Machine: m.machine, Group: m.station ? "Station" : m.centre, Day: m.day, Night: m.night, "Its usual day": m.usual === null ? null : Math.round(m.usual), "Difference %": m.diff === null ? null : Math.round(m.diff * 100), State: STATE[m.state].word, "Most of what it made": mostWords(m.most, 4), "Outside the orders": outsideWords(m), "Hours stopped, 7 days": Math.round(m.stood * 10) / 10 })) },
    { name: "Departments", rows: [...page.depts.map((x) => ({ Department: x.label, ...Object.fromEntries(page.lines.map((l) => [LINE_NAME[l.line], shareWords(x, l.line)])), "What held it": x.held })), ...(page.lines.length ? [{ Department: FINISHED.label, ...Object.fromEntries(page.lines.map((l) => [LINE_NAME[l.line], finishedWords(l)])), "What held it": "" }] : [])] },
  ], `Today ${day}`);
}
