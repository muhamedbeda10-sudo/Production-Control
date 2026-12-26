import { Loading, Page } from "@/components/pages/kit";

/** What stands in a new page's place while it is read; the frame stays. */
export default function PageLoading() {
  return <Page><Loading rows={12} /></Page>;
}
