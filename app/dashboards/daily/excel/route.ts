import { redirect } from "next/navigation";

// The daily report's workbook went with the Daily log screens (Beda 09-12 16:04): the report file is the Plan
// Tracker's Excel button.
export function GET(): never {
  redirect("/tracker");
}
