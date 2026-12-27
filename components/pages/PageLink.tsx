"use client";
import { forwardRef, type ComponentProps } from "react";
import NextLink from "next/link";

/** The link of every page and of Hadi's parts. It reads nothing by coming into view: a list of orders would ask the
 *  server for each of them. What a link opens is read while the hand rests on it (`useAhead`). */
export const PageLink = forwardRef<HTMLAnchorElement, ComponentProps<typeof NextLink>>(function PageLink(p, ref) {
  return <NextLink prefetch={false} {...p} ref={ref} />;
});
