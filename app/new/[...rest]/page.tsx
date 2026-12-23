import { notFound } from "next/navigation";

/** An address of /new with no page: the new document has its own "Page not found". */
export default function NoSuchPage() {
  notFound();
}
