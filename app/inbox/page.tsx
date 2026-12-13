import { redirect } from "next/navigation";

// Old bookmarks and installed shortcuts may still point to the retired inbox.
export default function Inbox() {
  redirect("/");
}
