import { beforeEach, describe, expect, it, vi } from "vitest";
import { waitingChangeError } from "@/lib/domain/waitingPapers";

// The papers sent on WhatsApp wait for Hermes (ADR 0079, #592): the API lists them, hands their photo and marks them,
// to an account that records papers; a question needs its words, recorded needs a recording linked, and not a paper
// clears the photo and the words.

const h = vi.hoisted(() => ({
  can: vi.fn(() => true),
  findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/access", () => ({ userCan: h.can, forbiddenText: () => "Not among your rights: record papers." }));
vi.mock("@/lib/server/apiTokens", () => ({
  apiAnswer: (body: unknown, status = 200) => Response.json(body, { status }),
  apiRefusal: (status: number, code: string, error: string) => Response.json({ error, code }, { status }),
}));
vi.mock("@/lib/db", () => {
  const waitingPaper = { findMany: h.findMany, findUnique: h.findUnique, update: h.update };
  return { prisma: { waitingPaper, $transaction: async (fn: (tx: unknown) => unknown) => fn({ waitingPaper }) } };
});

const { apiWaitingPapers, apiWaitingPhoto, apiMarkWaiting, paperId } = await import("@/lib/server/papersApi");
const user = { id: 3, name: "Hermes" } as never;
const read = async (r: Response) => ({ status: r.status, body: await r.json() });
const row = (over: object = {}) => ({
  id: 12, kind: "image", text: "", photoType: "image/jpeg", size: 4, state: "waiting", note: null, recordingIds: [], createdAt: new Date(0), updatedAt: new Date(0),
  sender: { id: 7, name: "Sara" }, message: { via: "relay" }, ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  h.can.mockReturnValue(true);
});

describe("ADR 0079: what may be asked of a waiting paper", () => {
  it("a question needs its words; recorded needs a recording; not a paper is final; a long note is refused", () => {
    expect(waitingChangeError("waiting", "question", " ", 0)).toMatch(/needs its words/);
    expect(waitingChangeError("waiting", "question", "مين الماكينة؟", 0)).toBeNull();
    expect(waitingChangeError("question", "recorded", "", 0)).toMatch(/No rows of this paper are recorded/);
    expect(waitingChangeError("question", "recorded", "", 1)).toBeNull();
    expect(waitingChangeError("waiting", "not-a-paper", "x".repeat(1001), 0)).toMatch(/too long/);
    expect(waitingChangeError("not-a-paper", "waiting", "", 0)).toMatch(/cannot be worked again/);
    expect(waitingChangeError("not-a-paper", "not-a-paper", "", 0)).toBeNull();
    expect(waitingChangeError("recorded", "waiting", "", 1)).toBeNull();
  });
});

describe("ADR 0079: the API's waiting papers", () => {
  it("are for an account that records papers only", async () => {
    h.can.mockReturnValue(false);
    expect((await apiWaitingPapers(user, new URL("https://x/api/v1/papers"))).status).toBe(403);
    expect((await apiWaitingPhoto(user, 12)).status).toBe(403);
    expect((await apiMarkWaiting(user, 12, { state: "recorded" })).status).toBe(403);
    expect(h.findMany).not.toHaveBeenCalled();
    expect(h.can).toHaveBeenCalledWith(user, "papers.record");
  });
  it("lists the open ones oldest first by default, a page at a time, with the photo's address and no bytes", async () => {
    h.findMany.mockResolvedValue([row()]);
    const r = await read(await apiWaitingPapers(user, new URL("https://x/api/v1/papers")));
    expect(h.findMany.mock.calls[0][0]).toMatchObject({ where: { state: { in: ["waiting", "question"] }, id: { gt: 0 } }, orderBy: { id: "asc" }, take: 101 });
    expect(h.findMany.mock.calls[0][0].select.photo).toBeUndefined();
    expect(r.body).toMatchObject({ more: false, papers: [{ id: 12, via: "relay", photo: "/api/v1/papers/12/image", sender: { name: "Sara" } }] });
    h.findMany.mockResolvedValue(Array.from({ length: 101 }, (_, i) => row({ id: 13 + i })));
    const page = await read(await apiWaitingPapers(user, new URL("https://x/api/v1/papers?state=recorded,not-a-paper&after=12")));
    expect(h.findMany.mock.calls[1][0].where).toEqual({ state: { in: ["recorded", "not-a-paper"] }, id: { gt: 12 } });
    expect([page.body.papers.length, page.body.more]).toEqual([100, true]);
    expect((await apiWaitingPapers(user, new URL("https://x/api/v1/papers?state=done"))).status).toBe(400);
    expect((await apiWaitingPapers(user, new URL("https://x/api/v1/papers?after=x"))).status).toBe(400);
  });
  it("hands a photo back as it came, never run by a browser; none for a paper without one", async () => {
    h.findUnique.mockResolvedValueOnce({ photo: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), photoType: "image/jpeg" });
    const r = await apiWaitingPhoto(user, 12);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 0xe0]);
    h.findUnique.mockResolvedValueOnce({ photo: null, photoType: null });
    expect((await apiWaitingPhoto(user, 13)).status).toBe(404);
  });
  it("marks a paper, refusing what it may not be, and clears a not-a-paper's photo and words", async () => {
    h.findUnique.mockResolvedValue({ state: "waiting", note: null, recordingIds: [] });
    expect((await apiMarkWaiting(user, 12, { state: "done" })).status).toBe(400);
    expect((await apiMarkWaiting(user, 12, { state: "question", note: 5 })).status).toBe(400);
    expect(await read(await apiMarkWaiting(user, 12, { state: "recorded" }))).toMatchObject({ status: 409, body: { error: expect.stringContaining("waiting_paper_id") } });
    expect(h.update).not.toHaveBeenCalled();
    h.update.mockResolvedValue(row({ state: "not-a-paper", photoType: null, note: "personal" }));
    const r = await read(await apiMarkWaiting(user, 12, { state: "not-a-paper", note: " personal " }));
    expect(h.update.mock.calls[0][0].data).toEqual({ state: "not-a-paper", note: "personal", photo: null, photoType: null, sha256: null, size: null, text: "" });
    expect(r.body.paper).toMatchObject({ id: 12, state: "not-a-paper", photo: null });
    h.update.mockResolvedValue(row({ state: "question", note: "مين الماكينة؟" }));
    await apiMarkWaiting(user, 12, { state: "question", note: "مين الماكينة؟" });
    expect(h.update.mock.calls[1][0].data).toEqual({ state: "question", note: "مين الماكينة؟" });
    // a later mark with no note keeps the question's words
    h.findUnique.mockResolvedValue({ state: "question", note: "مين الماكينة؟", recordingIds: [9] });
    await apiMarkWaiting(user, 12, { state: "recorded" });
    expect(h.update.mock.calls[2][0].data).toEqual({ state: "recorded" });
    h.findUnique.mockResolvedValue({ state: "not-a-paper", note: null, recordingIds: [] });
    expect((await apiMarkWaiting(user, 12, { state: "waiting" })).status).toBe(409);
    h.findUnique.mockResolvedValue(null);
    expect((await apiMarkWaiting(user, 99, { state: "waiting" })).status).toBe(404);
  });
  it("reads a paper's id from the address", () => {
    expect(paperId("12")).toBe(12);
    for (const bad of ["0", "-1", "1.5", "x", "", "99999999999"]) expect(paperId(bad)).toBeInstanceOf(Response);
  });
});
