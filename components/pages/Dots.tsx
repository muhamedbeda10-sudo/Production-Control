import type { CSSProperties } from "react";

/** One dot a person, as many as came (#1343); past the most a cell holds, the figure says the rest. */
const DOTS = 60;
export function Dots({ of }: { of: readonly { n: number; label: string; color: string; /** A ring: not here, and not absent. */ open?: boolean }[] }) {
  const all = of.reduce((t, d) => t + d.n, 0), scale = all > DOTS ? DOTS / all : 1;
  return <span className="fig-dots" role="img" aria-label={of.filter((d) => d.n).map((d) => `${d.n} ${d.label.toLowerCase()}`).join(", ") || "none"}>
    {of.flatMap((d) => Array.from({ length: Math.round(d.n * scale) || (d.n ? 1 : 0) }, (_, i) => <i key={`${d.label}${i}`} data-open={d.open || undefined} style={{ "--dot": d.color } as CSSProperties} />))}
  </span>;
}
