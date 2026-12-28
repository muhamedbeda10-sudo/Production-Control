import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";
import { takeShared } from "@/components/pages/phone/shared";

// What is shared to the app from another one of the phone (#1424): the worker keeps it, the assistant's box takes it once.

/** The browser's store of answers, by path. */
function store() {
  const all = new Map<string, Map<string, Response>>(), url = (r: string | Request) => new URL(typeof r === "string" ? r : r.url, "https://app.test").href;
  const open = async (name: string) => {
    const at = all.get(name) ?? all.set(name, new Map()).get(name)!;
    return { put: async (r: string, x: Response) => void at.set(url(r), x), match: async (r: string | Request) => at.get(url(r)), delete: async (r: string | Request) => at.delete(url(r)), keys: async () => [...at.keys()].map((u) => new Request(u)), addAll: async () => undefined };
  };
  return { open, has: async (n: string) => all.has(n), delete: async (n: string) => all.delete(n), keys: async () => [...all.keys()], match: async () => undefined };
}
type Handler = (e: { request: Request; respondWith: (r: Promise<Response>) => void }) => void;
let fetched: Handler;
const share = async (form: FormData, path = manifest().share_target!.action): Promise<Response> => {
  let got: Promise<Response> | null = null;
  const request = { method: "POST", mode: "navigate", url: `https://app.test${path}`, formData: async () => form } as unknown as Request;
  fetched({ request, respondWith: (r) => { got = r; } });
  return got!;
};
const photo = (name: string) => new File([name], name, { type: "image/jpeg" });

describe("photos shared to the app (#1424)", () => {
  beforeEach(() => {
    const on: Record<string, Handler> = {};
    vi.stubGlobal("caches", store());
    // the browser's own takes an address of the site
    const answer = Object.assign(function (body?: BodyInit, init?: ResponseInit) { return new Response(body, init); }, { redirect: (to: string, status: number) => ({ status, to }) });
    new Function("self", "Response", readFileSync("public/sw.js", "utf8"))({ addEventListener: (k: string, f: Handler) => { on[k] = f; }, skipWaiting: () => undefined, clients: { claim: () => undefined } }, answer);
    fetched = on.fetch;
  });
  it("stand in the box in their order, with the words, and are taken once", async () => {
    const form = new FormData();
    for (const n of ["ورقة 1.jpg", "b.jpg"]) form.append("files", photo(n));
    form.append("text", "ورق الليل");
    expect(await share(form)).toMatchObject({ status: 303, to: "/ask" });
    const got = await takeShared();
    expect([got.files.map((f) => [f.name, f.type]), got.words]).toEqual([[["ورقة 1.jpg", "image/jpeg"], ["b.jpg", "image/jpeg"]], "ورق الليل"]);
    expect(await got.files[1].text()).toBe("b.jpg");
    expect(await takeShared()).toEqual({ files: [], words: "" });
  });
  it("that nobody took are dropped after a day", async () => {
    const form = new FormData();
    form.append("files", photo("old.jpg"));
    await share(form);
    expect((await takeShared(Date.now() + 90_000_000)).files).toEqual([]);
    expect((await takeShared()).files).toEqual([]);
  });
  it("say so when they could not be kept", async () => {
    vi.stubGlobal("caches", { ...store(), open: async () => { throw new Error("full"); } });
    expect(await share(new FormData())).toMatchObject({ to: "/ask?shared=lost" });
  });
});
