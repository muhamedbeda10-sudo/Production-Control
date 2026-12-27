import { isoOf } from "@/lib/domain/dates";
import { formatNumber } from "@/lib/domain/format";
import { formatValue } from "@/lib/domain/reports/template";

/** A cell's value as Excel shows it by its number format: a day, a share, or a number with its places, sign and unit. */
export function shownAs(v: unknown, format: string): string {
  if (typeof v !== "number") return String(v ?? "");
  if (!format || /^(general|@)$/i.test(format)) return String(Number(v.toPrecision(10)));
  // a part for numbers over 0, one under it, one for 0; a colour in brackets is no word of it
  const parts = format.replace(/\[[^\]]*\]/g, "").split(";"), under = v < 0 && parts.length > 1, one = (v === 0 && parts.length > 2 ? parts[2] : under ? parts[1] : parts[0]) ?? "";
  const bare = one.replace(/"[^"]*"/g, "");
  if (/[dmy]{3}/.test(bare)) return formatValue(isoOf(v), "day");
  const words = (s: string) => s.replace(/"([^"]*)"/g, "$1").replace(/[_*\\]./g, "");
  const digits = /[#0?][#0?,]*(?:\.([#0?]*))?/.exec(one.replace(/"[^"]*"/g, (q) => "\u0001".repeat(q.length)));
  if (!digits) return words(one);
  const share = bare.includes("%"), places = digits[1] ?? "", least = (places.match(/0/g) ?? []).length;
  const n = (under ? Math.abs(v) : v) * (share ? 100 : 1), most = formatNumber(n, places.length);
  // the places its format leaves open go when they hold nothing
  const spare = places.length - least, full = spare ? most.replace(new RegExp(`\\.?0{1,${spare}}$`), "") : most, said = digits[0].includes(",") ? full : full.replace(/,/g, "");
  return `${words(one.slice(0, digits.index))}${said === "-0" ? "0" : said}${words(one.slice(digits.index + digits[0].length))}`;
}
