import { describe } from "vitest";
import { guard, sourceFiles } from "./ratchet";

// Formatting (docs/formatting.md, #280): every figure's text comes from lib/domain/format.ts. A ratchet of raw
// toLocaleString / toFixed / Intl per file; ESLint warns on the same calls.

const FILES = sourceFiles(["app", "components", "lib"]).filter((f) => f !== "lib/domain/format.ts");
const check = guard("formatting");

describe("one formatter (docs/formatting.md)", () => {
  check("to-locale", FILES, /\.toLocale(?:String|DateString|TimeString)\(/g, "Use formatNumber / formatQty / formatDate from lib/domain/format.ts.");
  check("to-fixed", FILES, /\.toFixed\(/g, "Use formatNumber(v, dp) / formatShare from lib/domain/format.ts.");
  check("intl", FILES, /\bIntl\.\w+/g, "Add the format to lib/domain/format.ts and use it.");
});
