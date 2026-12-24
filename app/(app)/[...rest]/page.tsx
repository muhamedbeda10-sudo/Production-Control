import { notFound } from "next/navigation";

/** An address with no page: "Page not found" stands in the app's own frame. */
export default function NoSuchPage() {
  notFound();
}
