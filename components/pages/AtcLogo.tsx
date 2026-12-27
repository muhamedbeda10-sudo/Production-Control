"use client";

import { useEffect, useRef, useState } from "react";
import { Logo, type LogoPart } from "hadi-ui";
import { OPENED_COOKIE } from "@/lib/domain/opened";

// The company's logo, alive: its three letters exactly as in public/brand/atc-logo-horizontal.svg, in its own green on
// light and dark. A leaves to the left, T rises, C leaves to the right, and each comes back to its place.

const GREEN = "var(--atc-logo)"; // the green of the file, on light and dark (app/(app)/pages.css)
const BOX = "0 0 1650.65 634.64"; // the three letters of the file's sheet, without the company's name beside them
const PARTS: LogoPart[] = [
  { to: [-1, 0], draw: <polygon fill={GREEN} points="242.71 6.03 436.88 6.03 679.59 630.49 291.26 630.49 291.26 484.87 428.82 484.87 339.8 255.76 194.17 630.49 0 630.49 242.71 6.03" /> },
  { to: [0, -1], draw: <path fill={GREEN} fillRule="evenodd" d="M995.13,151.66c-13.41,0-24.27,10.87-24.27,24.27v454.56h-194.17V175.75c-.1-13.32-10.92-24.09-24.27-24.09h-161.84L533.97,6.03h533.97v145.63h-72.81Z" /> },
  { to: [1, 0], draw: <path fill={GREEN} fillRule="evenodd" d="M1165.02,557.76V78.76c.05-40.18,32.63-72.73,72.81-72.73h0s412.62,0,412.62,0l-56.6,145.63h-210.31c-13.41,0-24.27,10.87-24.27,24.27v284.67c0,13.4,10.87,24.27,24.27,24.27h266.91l-56.6,145.62h-356.01c-40.18,0-72.77-32.55-72.81-72.73" /> },
];

export function AtcLogo(p: { size: number; name?: string; opens?: boolean; moves?: "lives" | "works" | "still" }) {
  return <Logo name="" {...p} parts={PARTS} box={BOX} />;
}

/** Over the first second of a visit, once: the letters come out of the depth to their place (scripts/signs) and the page
 *  stands under them. The server draws it only while the browser does not say that it was seen; what lies under it loads and can be pressed. */
export function AtcOpens() {
  const [gone, setGone] = useState(false), drawn = useRef<HTMLDivElement>(null);
  // said once it ended, not once it began: the home page sends on to the first screen, a new document, while it plays
  const seen = () => { document.cookie = `${OPENED_COOKIE}=1; path=/; SameSite=Lax`; setGone(true); };
  // it plays from the server's page: on a slow device it is over, unheard, before the page comes alive; the same where less movement is asked for
  useEffect(() => { if (drawn.current?.getAnimations().every((a) => a.playState === "finished")) seen(); }, []);
  return gone ? null : <div ref={drawn} className="new-opens" aria-hidden onAnimationEnd={seen} />;
}
