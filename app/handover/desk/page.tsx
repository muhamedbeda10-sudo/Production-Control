import { redirect } from "next/navigation";

// The Daily log screens (Record, Opening, Entries, Report) are out of the app (Beda 09-12 16:04): recording is Read
// papers on the Plan Tracker. An old link lands there. The data they wrote stays in the database.
export default function Gone(): never {
  redirect("/tracker");
}
