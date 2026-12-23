import { redirect } from "next/navigation";
import { NEW_PAGES, newHref } from "@/lib/domain/newPages";

/** /new opens the first page made anew. */
export default function NewHome() {
  redirect(newHref(NEW_PAGES[0]));
}
