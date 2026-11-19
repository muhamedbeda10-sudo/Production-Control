import { describe, expect, it } from "vitest";
import { pastedFiles } from "./fileDrop";

describe("pastedFiles", () => {
  it("takes a screenshot or copied files", () => {
    expect(pastedFiles({ files: ["shot"], types: ["Files"] })).toEqual(["shot"]);
    expect(pastedFiles({ files: ["a", "b"], types: ["Files", "text/html"] })).toEqual(["a", "b"]);
  });
  it("leaves text alone — and cells copied with a picture of themselves", () => {
    expect(pastedFiles({ files: [], types: ["text/plain"] })).toEqual([]);
    expect(pastedFiles({ files: ["cells.png"], types: ["text/plain", "text/html", "Files"] })).toEqual([]);
  });
});
