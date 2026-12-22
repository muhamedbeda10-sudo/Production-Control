import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LOOK } from "../components/themeInit";

// ADR 0131: the look comes from the hadi-ui library; this app names its tokens and never keeps a second value of its own.

const css = readFileSync("app/globals.css", "utf8");
const adopt = readFileSync("node_modules/hadi-ui/dist/adopt.css", "utf8");
const root = css.slice(css.indexOf(":root {"), css.indexOf("html.dark {"));
const dark = css.slice(css.indexOf("html.dark {"), css.indexOf("@theme inline"));

describe("the look comes from the library (ADR 0131)", () => {
  it("the page carries it, the error page too", () => {
    for (const f of ["app/layout.tsx", "app/global-error.tsx"]) expect(readFileSync(f, "utf8")).toMatch(/hd-root[^\n]*\{\.\.\.LOOK\}/);
    expect(adopt).toContain(`.hd-root[data-profile="${LOOK["data-profile"]}"]`);
    expect(adopt).toContain(`.hd-root[data-density="${LOOK["data-density"]}"]`);
  });

  it("the shared tokens point at the library's, with no dark value of their own", () => {
    for (const t of ["background", "surface", "surface-2", "foreground", "muted", "border", "ctl-border", "brand", "brand-fill", "brand-ink", "on-brand", "ok-bg", "ok-fg", "warn-bg", "warn-fg", "bad-bg", "bad-fg", "info-bg", "info-fg"]) {
      expect(root, t).toMatch(new RegExp(`--${t}: var\\(--hd-`));
      expect(dark, t).not.toMatch(new RegExp(`--${t}:`));
    }
  });

  it("every library token the app reads is one the library has", () => {
    const used = new Set([...css.matchAll(/var\((--(?:hd|m)-[\w-]+)/g), ...readFileSync("app/flow.css", "utf8").matchAll(/var\((--(?:hd|m)-[\w-]+)/g)].map((m) => m[1]));
    expect([...used].filter((t) => !adopt.includes(`${t}:`))).toEqual([]);
  });

  it("paper is always light: the dark values are the screen's", () => {
    expect(css).toMatch(/@media screen \{\nhtml\.dark \{/);
    expect(adopt).toMatch(/@media screen\{\.hd-root\[data-profile="modern"\]:is\(\[data-theme="dark"\],\.dark\)\{/);
  });

  it("one copy of the library, the one installed", () => {
    const { dependencies } = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies: Record<string, string> };
    expect(readdirSync("vendor").map((f) => `file:vendor/${f}`)).toEqual([dependencies["hadi-ui"]]);
  });
});
