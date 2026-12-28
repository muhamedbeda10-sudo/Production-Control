import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";

type Has = { type: string; key: string; value?: string };
type Rule = { source: string; destination: string; has?: Has[] };

/** Where the first rule that fits sends an address, its own query passed on as Next does. */
async function sentTo(address: string): Promise<string | null> {
  const [path, query = ""] = address.split("?"), q = new URLSearchParams(query);
  for (const r of (await nextConfig.redirects!()) as Rule[]) {
    const base = r.source.replace("/:path*", "");
    if (!(path === base || (r.source.endsWith("/:path*") && path.startsWith(`${base}/`)))) continue;
    const named: Record<string, string> = {};
    if (!(r.has ?? []).every((h) => {
      const v = q.get(h.key);
      if (v === null) return false;
      const m = h.value ? new RegExp(`^${h.value}$`).exec(v) : [];
      Object.assign(named, m && "groups" in m ? m.groups : {});
      return !!m;
    })) continue;
    named.path = path.slice(base.length + 1);
    const [to, own = ""] = r.destination.replace(/:(\w+)\*?/g, (_, k: string) => named[k] ?? "").split("?");
    const out = new URLSearchParams(own);
    for (const [k, v] of q) if (!out.has(k)) out.set(k, v);
    return `${to}${out.size ? `?${out}` : ""}`;
  }
  return null;
}

describe("ADR 0130: an old address opens its new place, with its day, line and search", () => {
  it.each([
    ["/new", "/"],
    ["/dashboard?day=2026-12-08", "/today?day=2026-12-08"],
    ["/tracker?line=LV&q=14003", "/orders?line=LV&q=14003"],
    ["/tracker?view=weekly&plan=49", "/plans?view=week&plan=49"],
    ["/tracker?family=MB", "/orders?line=MB&family=MB"],
    ["/tracker?family=USS", "/orders?line=LV&family=USS"],
    ["/tracker?line=TR&status=delayed", "/orders?view=order&only=late&status=&line=TR"],
    ["/tracker?mo=PF01%2FMO%2F1&line=TR", "/trace?mo=PF01%2FMO%2F1&line=TR"],
    ["/tracker/find?mo=PF01%2FMO%2F1", "/orders/find?mo=PF01%2FMO%2F1"],
    ["/log?day=2026-12-08&q=tank", "/records?day=2026-12-08&q=tank"],
    ["/log/delays?q=1", "/orders?view=delays&q=1"],
    ["/orders/weekly?plan=49", "/plans?view=week&plan=49"],
    ["/orders/delays?line=TR", "/orders?view=delays&line=TR"],
    ["/log/mtr?from=2026-12-01&to=2026-12-08", "/orders?view=handover&step=mtr&from=2026-12-01&to=2026-12-08"],
    ["/handover?day=2026-12-08", "/orders?view=handover&day=2026-12-08"],
    ["/handover?step=closed", "/orders?view=handover&step=closed"],
    ["/log/quality?view=reconcile", "/reports/checks?view=reconcile"],
    ["/shifts?day=2026-12-08", "/records?view=attendance&day=2026-12-08"],
    ["/shifts?view=downtime&day=2026-12-08", "/records?view=downtime&day=2026-12-08"],
    ["/closeout?day=all", "/orders?view=handover&step=logged&log=all&day=all"],
    ["/closeout", "/orders?view=handover&step=logged"],
    ["/dashboards/closeout?range=custom", "/orders?view=handover&step=closed&range=custom"],
  ])("%s", async (from, to) => { expect(await sentTo(from)).toBe(to); });

  it("ADR 0137: a kept /new address opens the page that took its place", async () => {
    expect(await sentTo("/new/records?view=stops&day=2026-12-08")).toBe("/records?view=stops&day=2026-12-08");
    expect(await sentTo("/new/admin/library")).toBe("/admin/library");
  });

  it("no page stands at an address that is sent on, and every place it is sent to has one", async () => {
    for (const r of ((await nextConfig.redirects!()) as Rule[]).filter((x) => !x.source.startsWith("/new") && !x.source.startsWith("/ask"))) {
      expect(existsSync(`app/(app)${r.source.replace("/:path*", "")}/page.tsx`), r.source).toBe(false);
      expect(existsSync(`app/(app)${r.destination.split("?")[0]}/page.tsx`), r.destination).toBe(true);
    }
  });
});
