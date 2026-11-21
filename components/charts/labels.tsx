"use client";

import type { SVGProps } from "react";

// The halo and the width rule every value written on a plot shares (the
// assistant's charts too, components/AiChartFrame).

/** About how wide a value written at 11px is. */
export const textWidth = (text: string) => text.length * 6.4 + 2;

/** A value written on the plot: the surface's colour drawn under the
 *  letters keeps it readable over grid lines, lines and other marks. */
export const HALO = { stroke: "var(--surface)", strokeWidth: 3, paintOrder: "stroke", strokeLinejoin: "round" } as const;

/** Text drawn on a plot (or an SVG of our own: a dial, a flow), with the halo. */
export function PlotText({ children, ...rest }: SVGProps<SVGTextElement>) {
  return <text fontSize={11} fill="var(--foreground)" pointerEvents="none" {...HALO} {...rest}>{children}</text>;
}
