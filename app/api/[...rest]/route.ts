import { NextResponse } from "next/server";

/** An API address that does not exist answers 404 to every method: without this one the pages' own "Page not found"
 *  (app/(app)/[...rest]) would take it and answer 200. */
const none = () => NextResponse.json({ error: "There is nothing at this address." }, { status: 404 });
export { none as GET, none as POST, none as PUT, none as PATCH, none as DELETE };
