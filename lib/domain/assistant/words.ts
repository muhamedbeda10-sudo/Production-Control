// Words cut to a length without breaking a letter (ADR 0142): half an emoji, or a NUL, is refused by the database and by
// the provider, and the answer it stands in would be lost.

export const whole = (s: string): string => s.toWellFormed().replace(/\u0000/g, "");
export function cutTo(s: string, most: number): string {
  let out = "";
  for (const c of whole(s)) { if (out.length + c.length > most) break; out += c; }
  return out;
}
