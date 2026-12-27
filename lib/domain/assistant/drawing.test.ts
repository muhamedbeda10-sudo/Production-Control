import { describe, expect, it } from "vitest";
import { drawingOf, drawingPage } from "./drawing";
import { Ledger } from "./ledger";
import { Spoken } from "./spoken";

const ledger = new Ledger(), a = ledger.figure(1250, "int", "pieces").split("=")[0], o = ledger.name("B", "44003<E19");
const drawn = (html: string, said = "") => drawingOf(html, ledger, new Spoken(said));

describe("a drawing of the assistant", () => {
  it("has the app's figures in it, and lengths that follow them", () => {
    const html = drawn(`<div style="width:calc(var(--${a}) / 2000 * 100%)"><b>[[${o}]]</b> [[${a}]]</div>`);
    expect(html).toContain(`--${a}:1250`);
    expect(html).toContain("<b>\u206844003&lt;E19\u2069</b> \u20681,250\u2069");
  });
  it("holds no figure that nobody gave, however it is written", () => {
    for (const bad of ["<p>1250 pieces</p>", "<p>١٢٥٠</p>", "<svg><text>99</text></svg>", '<style>p::after{content:"99"}</style><p>x</p>', "<ol><li>x</li></ol>", '<style>p::after{content:attr(title)}</style><p title="x">x</p>', '<style>p{--x:"596"}p::after{content:var(--x)}</style><p>x</p>', '<p title="596">x</p>', '<p aria-label="596">x</p>', "<p>&#57;</p>", "<p>[[a99]]</p>", "<p style=\"width:var(--a99)\">x</p>"]) expect(() => drawn(bad), bad).toThrow();
    expect(drawn(`<style>div{justify-content:center}p::after{content:""}</style><p>x</p>`)).toContain("justify-content");
    expect(drawn("<p>Target 1250</p>", "target 1,250")).toContain("Target 1250");
  });
  it("runs nothing and fetches nothing", () => {
    for (const bad of ["<script>x</script>", "<p onclick=\"x\">x</p>", "<img src=\"/x\">", "<iframe></iframe>", "<p style=\"background:url(https://x.y)\">x</p>", "<a href=\"https://x.y\">x</a>", "<style>@import 'x'</style><p>x</p>", "<!-- x --><p>x</p>", "<svg/onload=x>x</svg>", "<style>p{background:image-set(\"http://x.y\" 1x)}</style><p>x</p>", "<style>p{background:u/**/rl(x)}</style><p>x</p>", "<form action=\"/x\">x</form>", "<meta charset=\"x\">", "<p>x</p><scr"]) expect(() => drawn(bad), bad).toThrow();
    expect(drawingPage("<p>x</p>", { rtl: true, colors: { ink: "red;}</style><script>" }, font: "Inter", dark: false })).not.toMatch(/<script|<\/style><script/);
    expect(drawingPage("", { rtl: false, colors: {}, font: "Inter", dark: true })).toContain("default-src 'none'");
  });
});
