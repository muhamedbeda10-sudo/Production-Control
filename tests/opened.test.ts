import { Suspense, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/components/pages/kit", () => ({ Loading: () => null, Page: () => null }));
import { ready } from "@/components/pages/opened";
import { soonEnough } from "@/lib/server/soonEnough";

const after = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));
type Part = ReactElement<{ fallback: ReactNode; children: ReactNode }>;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("a part that is ready within a moment stands in the page itself, behind no waiting mark", async () => {
  const got = ready(after(50, "the page"), "wait");
  await vi.advanceTimersByTimeAsync(60);
  const el = (await got) as Part;
  expect(el.type).toBe(Suspense);
  expect(el.props.children).toBe("the page");
});
it("a part with nothing to show is ready too", async () => {
  const el = (await ready(Promise.resolve(null), "wait")) as Part;
  expect(el.props.children).toBeNull();
});
it("a slow part gives the waiting mark, and the same part once it is read", async () => {
  const got = ready(after(1000, "the page"), "wait");
  await vi.advanceTimersByTimeAsync(250);
  const el = (await got) as Part, rest = el.props.children as ReactElement<{ of: Promise<ReactNode> }, (p: { of: Promise<ReactNode> }) => Promise<ReactNode>>;
  expect(el.props.fallback).toBe("wait");
  const read = rest.type(rest.props);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await read).toBe("the page");
});
it("a page that refuses or sends on does so at once", async () => {
  await expect(ready(Promise.reject(new Error("Hidden")), "wait")).rejects.toThrow("Hidden");
  await expect(soonEnough(Promise.reject(new Error("fault")))).rejects.toThrow("fault");
});
