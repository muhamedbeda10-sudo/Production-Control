// Writes the SQL that seeds the planning library's tables from the planner's files (ADR 0043, #418):
//   npx tsx scripts/planning-library-seed.ts > prisma/migrations/<stamp>_planning_library/seed.sql
// Refuses a file with any issue (lib/domain/planLibrary.ts fromCsv), so the migration holds exactly the files' rows.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIB_TABLES, fromCsv, parseCsv } from "../lib/domain/planLibrary";

const lit = (v: unknown): string =>
  v === null || v === undefined ? "NULL"
  : typeof v === "number" ? String(v)
  : typeof v === "object" ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`
  : `'${String(v).replace(/'/g, "''")}'`;

const out: string[] = [];
for (const spec of LIB_TABLES) {
  const { rows, issues } = fromCsv(spec, readFileSync(join("planner", spec.file), "utf8"));
  if (issues.length) throw new Error(`${spec.file}: ${issues.map((i) => `row ${i.row}: ${i.message}`).join("; ")}`);
  const fields = [...new Set(["ord", ...spec.columns.map((c) => c.field.split(".")[0])])];
  out.push(`-- ${spec.file}: ${rows.length} rows`);
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200).map((r) => `(${fields.map((f) => lit(f === "sheetsByThk" ? r[f] ?? {} : r[f])).join(", ")}, CURRENT_TIMESTAMP)`);
    out.push(`INSERT INTO "${spec.model}" (${fields.map((f) => `"${f}"`).join(", ")}, "updatedAt") VALUES\n${chunk.join(",\n")};`);
  }
}

// machines.csv: its figures onto the Plant setup machine of the same planning code (a code Plant setup lacks is left out,
// as the planner's merge does today: core/main_app.py merge_machines)
const [head, ...body] = parseCsv(readFileSync(join("planner", "02_Machines/machines.csv"), "utf8"));
const col = (r: string[], h: string) => r[head.indexOf(h)] || null;
out.push(`-- 02_Machines/machines.csv: ${body.length} rows, onto Plant setup by planCode`);
for (const r of body) {
  const products = [col(r, "primary_products"), col(r, "secondary_products")].filter(Boolean).join(" · ") || null;
  out.push(`UPDATE "Machine" SET "kind" = ${lit(col(r, "type"))}, "products" = ${lit(products)}, "rate" = ${lit(col(r, "rate_value"))}, ` +
    `"rateUnit" = ${lit(col(r, "rate_unit"))}, "rateSource" = ${lit(col(r, "rate_source"))}, "rateConfidence" = ${lit(col(r, "confidence"))}, ` +
    `"note" = COALESCE("note", ${lit(col(r, "notes"))}) WHERE "planCode" = ${lit(col(r, "machine_id"))};`);
}
process.stdout.write(out.join("\n") + "\n");
