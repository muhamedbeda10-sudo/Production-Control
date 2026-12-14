import { redirect } from "next/navigation";

// Old bookmarks and shared management links open the order list on the unified dashboard.
export default async function ManagementRedirect({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["day", "month", "shift", "lineOf", "status", "q", "reason"]) {
    const value = params[key];
    if (typeof value === "string" && value) query.set(key, value);
  }
  redirect(`/dashboard${query.size ? "?" + query : ""}#orders`);
}
