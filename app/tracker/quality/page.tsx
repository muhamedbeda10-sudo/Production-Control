import { redirect } from "next/navigation";

// One Data quality page (#716, Beda 14-12): Log › Data quality holds what the Plan Tracker's review listed.
export default function QualityPage() {
  redirect("/log/quality?view=issues");
}
