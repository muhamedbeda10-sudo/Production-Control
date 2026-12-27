/** Read a paper's part numbers once each. Spaces separate numbers except around a range dash. */
export function partNos(v: string | number | boolean): number[] | null {
  const s = String(v ?? "").trim().replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15))
    .replace(/\s*[-–—]\s*/g, "-").replace(/\s*[,،;؛/+&]\s*/g, ",");
  if (!s) return [];
  const parts = new Set<number>();
  for (const token of s.split(/,|\s+/)) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(token);
    if (!match) return null;
    const a = Number(match[1]), b = Number(match[2] ?? match[1]);
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 1 || b < a || b - a > 40) return null;
    for (let n = a; n <= b; n++) parts.add(n);
  }
  return [...parts].sort((a, b) => a - b);
}

/** A paper's quantity applies to each distinct part. Blank means one whole component per item. */
export function paperPieces(qty: number, parts: readonly number[]): number {
  return qty * Math.max(parts.length, 1);
}

/** The pieces a recorded row stands for by the parts it names; null when it has no quantity or its Parts # cannot be read. */
export function recordedPieces(e: { qty: number | null; partsNo: string }): number | null {
  const parts = partNos(e.partsNo);
  return e.qty === null || parts === null ? null : paperPieces(e.qty, parts);
}
