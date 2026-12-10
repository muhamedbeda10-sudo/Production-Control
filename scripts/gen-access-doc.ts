// Writes the access matrix (lib/domain/access.ts ACTIONS) into docs/permissions.md, between its two markers.
//   npm run access:doc
import { readFileSync, writeFileSync } from "node:fs";
import { accessDoc } from "../lib/domain/access";

const file = "docs/permissions.md";
writeFileSync(file, accessDoc(readFileSync(file, "utf8")));
console.log(`${file}: the access matrix written`);
