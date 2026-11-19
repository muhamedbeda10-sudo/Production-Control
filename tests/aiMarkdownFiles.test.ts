import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// A file the assistant made is a button in the chat it was made in, and
// plain text wherever the answer is read away from it — the file is the
// asker's alone.

vi.mock("next/dynamic", () => ({ default: () => () => null }));

import { AiMarkdown } from "@/components/AiMarkdown";

const answer = "Done: [Download plan.xlsx](/api/ai/files/12) · [PDF](/api/ai/files/12/pdf)";

describe("the assistant's file links", () => {
  it("are download buttons in the person's own chat — the sheet, and the sheet as a PDF", () => {
    const html = renderToStaticMarkup(createElement(AiMarkdown, { text: answer }));
    expect(html).toMatch(/<a href="\/api\/ai\/files\/12" download="" class="no-print btn/);
    expect(html).toMatch(/<a href="\/api\/ai\/files\/12\/pdf" download="" title="[^"]+" class="no-print btn/);
  });
  it("turn the Print link of an answer written before the PDF into the PDF button", () => {
    const html = renderToStaticMarkup(createElement(AiMarkdown, { text: "Done: [Download plan.xlsx](/api/ai/files/12) · [Print](/ai/print/12)" }));
    expect(html).toMatch(/<a href="\/api\/ai\/files\/12\/pdf" download=""/);
    expect(html).not.toContain("/ai/print/");
    expect(html).not.toContain("Print");
    expect(html).toContain(">PDF</span></a>");
  });
  it("sit as a row of buttons in a field's tile, without the dot written between them", () => {
    const text = "- **Transformers:** [Download tr.xlsx](/api/ai/files/12) · [PDF](/api/ai/files/12/pdf)\n- **LV Panels:** [Download lv.xlsx](/api/ai/files/13) · [PDF](/api/ai/files/13/pdf)";
    const html = renderToStaticMarkup(createElement(AiMarkdown, { text }));
    expect(html.match(/<li class="ai-field-files">/g)).toHaveLength(2);
    expect(html).toContain('class="ai-field-value ai-files"');
    expect(html).not.toContain("·");
  });
  it("are plain text in an answer shared onward", () => {
    const html = renderToStaticMarkup(createElement(AiMarkdown, { text: answer, shared: true }));
    expect(html).not.toContain("href=");
    expect(html).toContain("Download plan.xlsx");
  });
});
