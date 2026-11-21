import { redirect } from "next/navigation";

// The plan import lives on the Orders Registry now (components/PlanImport.tsx);
// an old link or bookmark lands there.
export default function ImportPage() {
  redirect("/orders");
}
