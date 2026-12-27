/** Several choices of one filter kept in one word of the address, joined by commas. A choice may hold a comma itself (a
 *  part's name), so the word is read against the choices there are. One that no row has now still narrows: a list that
 *  dropped it by itself would show rows nobody asked for. */
export function choicesOf(raw: string, known: ReadonlySet<string>): string[] {
  const pieces = raw ? raw.split(",") : [], out: string[] = [];
  for (let i = 0; i < pieces.length; ) {
    let j = pieces.length;
    while (j > i + 1 && !known.has(pieces.slice(i, j).join(","))) j--;
    const one = pieces.slice(i, j).join(",");
    if (one && !out.includes(one)) out.push(one);
    i = j;
  }
  return out;
}
export const choicesWord = (values: readonly string[]): string => values.join(",");

/** The BoMs of the rows shown, each with how many rows it has: the first filter of a list of orders (Beda 27-12). */
export function bomChoices(rows: readonly { bom: string }[]): { value: string; label: string; count: number }[] {
  const n = new Map<string, number>();
  for (const { bom } of rows) if (bom) n.set(bom, (n.get(bom) ?? 0) + 1);
  return [...n].sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true })).map(([bom, count]) => ({ value: bom, label: bom, count }));
}
