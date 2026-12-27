/** Several choices of one filter kept in one word of the address, joined by commas. A choice may hold a comma itself (a
 *  part's name), so the word is read against the choices there are; one that is there no more is no filter. */
export function choicesOf(raw: string, known: ReadonlySet<string>): string[] {
  const pieces = raw ? raw.split(",") : [], out: string[] = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = pieces.length; j > i; j--) {
      const one = pieces.slice(i, j).join(",");
      if (!known.has(one)) continue;
      if (!out.includes(one)) out.push(one);
      i = j - 1;
      break;
    }
  }
  return out;
}
export const choicesWord = (values: readonly string[]): string => values.join(",");
