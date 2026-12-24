import { Empty, Link, Page } from "@/components/pages/kit";

/** An address of the new pages that is not there. */
export default function NotFound() {
  return (
    <Page><Empty title="Page not found" action={<Link href="/">Go to your first page</Link>}>
      There is no page at this address. It may have been typed wrong, or the page has moved.
    </Empty></Page>
  );
}
