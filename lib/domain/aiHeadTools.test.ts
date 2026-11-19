import { describe, expect, it } from "vitest";
import { AI_HEAD_TOOL, AI_HEAD_TOOLS, aiHeadToolRows, aiHeadToolsText, parseAiHeadTools, showAiHeadTool, validateAiHeadTools } from "./aiHeadTools";
import { TONES } from "./tones";

describe("parseAiHeadTools", () => {
  it("shows every tile in the default order when nothing is kept", () => {
    expect(parseAiHeadTools(null)).toEqual([...AI_HEAD_TOOLS]);
    expect(parseAiHeadTools(undefined)).toEqual([...AI_HEAD_TOOLS]);
    expect(parseAiHeadTools("  ")).toEqual([...AI_HEAD_TOOLS]);
  });
  it("keeps the order and the choice that was saved", () => {
    expect(parseAiHeadTools("memory,chats,new")).toEqual(["memory", "chats", "new"]);
  });
  it("puts Chats first when what is kept leaves it out", () => {
    expect(parseAiHeadTools("memory,new")).toEqual(["chats", "memory", "new"]);
  });
  it("passes over an unknown name and a repeat", () => {
    expect(parseAiHeadTools("new, bogus ,chats,new")).toEqual(["new", "chats"]);
  });
  it("falls back to the default when nothing kept is readable", () => {
    expect(parseAiHeadTools("bogus,other")).toEqual([...AI_HEAD_TOOLS]);
  });
});

describe("validateAiHeadTools", () => {
  it("accepts any choice of known tiles that keeps Chats", () => {
    expect(validateAiHeadTools(["chats", "new"])).toEqual({ ids: ["chats", "new"] });
    expect(validateAiHeadTools(["chats"])).toEqual({ ids: ["chats"] });
  });
  it("refuses a choice without Chats", () => {
    expect(validateAiHeadTools(["new", "memory"])).toHaveProperty("error");
    expect(validateAiHeadTools([])).toHaveProperty("error");
  });
  it("refuses an unknown tile and a repeat", () => {
    expect(validateAiHeadTools(["new", "bogus"])).toHaveProperty("error");
    expect(validateAiHeadTools(["new", "new"])).toHaveProperty("error");
  });
});

describe("aiHeadToolsText", () => {
  it("keeps nothing for the default itself", () => {
    expect(aiHeadToolsText([...AI_HEAD_TOOLS])).toBeNull();
  });
  it("round-trips a choice", () => {
    for (const ids of [["memory", "chats"], ["chats"], [...AI_HEAD_TOOLS].reverse()] as const) {
      expect(parseAiHeadTools(aiHeadToolsText([...ids]))).toEqual([...ids]);
    }
  });
});

describe("showAiHeadTool", () => {
  it("puts a tile switched off and on again back where it was in the default order", () => {
    for (const id of AI_HEAD_TOOLS) {
      expect(showAiHeadTool(AI_HEAD_TOOLS.filter((x) => x !== id), id)).toEqual([...AI_HEAD_TOOLS]);
    }
  });
  it("puts it before the first shown tile that follows it, else last", () => {
    expect(showAiHeadTool(["settings", "chats"], "new")).toEqual(["new", "settings", "chats"]);
    expect(showAiHeadTool(["chats", "new"], "settings")).toEqual(["chats", "new", "settings"]);
  });
  it("leaves a shown tile where it is", () => {
    expect(showAiHeadTool(["chats", "new"], "new")).toEqual(["chats", "new"]);
  });
});

describe("aiHeadToolRows", () => {
  it("lists the shown tiles in their order, then the hidden ones in the default order", () => {
    const rows = aiHeadToolRows(["memory", "new"]);
    expect(rows.slice(0, 2)).toEqual([{ id: "memory", on: true }, { id: "new", on: true }]);
    expect(rows.slice(2).map((r) => r.id)).toEqual(AI_HEAD_TOOLS.filter((id) => id !== "memory" && id !== "new"));
    expect(rows.slice(2).every((r) => !r.on)).toBe(true);
    expect(rows).toHaveLength(AI_HEAD_TOOLS.length);
  });
});

describe("AI_HEAD_TOOL", () => {
  it("gives every tile a tone of its own", () => {
    const tones = AI_HEAD_TOOLS.map((id) => AI_HEAD_TOOL[id].tone);
    expect(new Set(tones).size).toBe(AI_HEAD_TOOLS.length);
    expect(tones.every((t) => t >= 1 && t <= TONES)).toBe(true);
  });
});
