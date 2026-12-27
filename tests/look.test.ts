import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { lineColor } from "@/components/pages/report/look";

// ADR 0137: the look is Hadi's own stylesheet; the app adds what stands on its pages and the charts, in Hadi's tokens.

const own = ["app/(app)/pages.css", "components/charts/charts.css"].map((f) => readFileSync(f, "utf8")).join("\n");
const dist = "node_modules/hadi-ui/dist";
const hadi = readdirSync(dist, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".css") || f.endsWith(".js")).map((f) => readFileSync(`${dist}/${f}`, "utf8")).join("\n");

describe("ADR 0137 + 0134 + 0131: one library, one look", () => {
  it("every document takes the library's stylesheet and frame", () => {
    for (const f of ["app/(app)/layout.tsx", "app/(door)/layout.tsx", "app/global-error.tsx"]) expect(readFileSync(f, "utf8"), f).toContain('import "hadi-ui/styles.css"');
    expect(existsSync("postcss.config.mjs")).toBe(false);
  });
  it("every token the app reads is the library's or its own", () => {
    // a share, a colour or a width a component hands to its own element
    const code = readdirSync("components", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => readFileSync(`components/${f}`, "utf8")).join("\n");
    const defined = (t: string) => own.includes(`${t}:`) || hadi.includes(`${t}:`) || hadi.includes(`"${t}"`);
    expect([...new Set([...own.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))].filter((t) => !defined(t) && !code.includes(`"${t}"`))).toEqual([]);
  });
  it("no copy of the library but the installed one", () => {
    const { dependencies } = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies: Record<string, string> };
    expect(readdirSync("vendor").map((f) => `file:vendor/${f}`)).toEqual([dependencies["hadi-ui"]]);
  });
  it("each line keeps a colour of its own in the charts, light and dark, with an ink for the words on it", () => {
    const names = PRODUCT_LINES.map((l) => /^var\((--viz-\d)\)$/.exec(lineColor(l))![1]);
    expect(new Set(names).size).toBe(PRODUCT_LINES.length);
    const light = own.slice(own.indexOf(":root {"), own.indexOf('[data-theme="dark"] {')), dark = own.slice(own.indexOf('[data-theme="dark"] {'));
    for (const n of names) for (const theme of [light, dark]) for (const t of [n, `${n}-ink`]) expect(theme).toMatch(new RegExp(`${t}: #`));
  });
});
