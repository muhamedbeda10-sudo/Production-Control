import { describe, it } from "vitest";
import { countIn, ratchet, sourceFiles } from "./ratchet";

// Formatting (docs/formatting.md, #280): every figure's text comes from lib/domain/format.ts. A ratchet of raw
// toLocaleString / toFixed / Intl per file; ESLint warns on the same calls.

const FILES = sourceFiles(["app", "components", "lib"], /\.(ts|tsx)$/).filter((f) => f !== "lib/domain/format.ts");

describe("one formatter (docs/formatting.md)", () => {
  it("no raw toLocaleString / toLocaleDateString / toLocaleTimeString outside lib/domain/format.ts", () => {
    ratchet("formatting", "to-locale", countIn(FILES, /\.toLocale(?:String|DateString|TimeString)\(/g), "Use formatNumber / formatQty / formatDate from lib/domain/format.ts.");
  });
  it("no raw toFixed outside lib/domain/format.ts", () => {
    ratchet("formatting", "to-fixed", countIn(FILES, /\.toFixed\(/g), "Use formatNumber(v, dp) / formatShare from lib/domain/format.ts.");
  });
  it("no Intl formatters outside lib/domain/format.ts", () => {
    ratchet("formatting", "intl", countIn(FILES, /\bIntl\.\w+/g), "Add the format to lib/domain/format.ts and use it.");
  });
});
