import { notFound } from "next/navigation";

/** An address the app does not have. With two root layouts (ADR 0134) no document is everyone's, so this one is named:
 *  today's, with its menu and its "Page not found". */
export default function NoSuchPage() {
  notFound();
}
