import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ENG, mtrDetailsOf, orderPartsOf, type TrackInputs } from "@/lib/tracking/engine";
import { runEngineJob } from "@/lib/tracking/engineJobs";
import { canonical, readInputsFile } from "@/lib/tracking/numberLock";

// The engine on its worker threads (ADR 0138): the built worker gives the very figures of a run made here, what a run
// carries beside its result too, and a thread that ends leaves the page its answer.
vi.mock("server-only", () => ({}));
const errors: string[] = [];
vi.mock("@/lib/server/errorLog", () => ({ logError: (place: string) => { errors.push(place); } }));

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const inp: TrackInputs = { ...readInputsFile(path.join(ROOT, "tests/fixtures/tracking/inputs-2026-12-09.json.gz")), shift: "" };
const [rd, before] = ENG.logDays(inp);
type Thread = { worker: { terminate: () => Promise<number>; postMessage: (m: unknown) => void }; ready: boolean };
const pool = () => (globalThis as unknown as { __enginePool: { threads: Thread[]; off: boolean } }).__enginePool;
let home = "", engine: typeof import("@/lib/server/enginePool");

beforeAll(async () => {
  home = mkdtempSync(path.join(tmpdir(), "engine-pool-"));
  mkdirSync(path.join(home, "scripts/dist"), { recursive: true });
  buildSync({ entryPoints: [path.join(ROOT, "scripts/engine-worker.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: path.join(home, "scripts/dist/engine-worker.cjs"), alias: { "@": ROOT }, logLevel: "error" });
  vi.spyOn(process, "cwd").mockReturnValue(home);
  vi.stubEnv("NODE_ENV", "production");
  engine = await import("@/lib/server/enginePool");
});
afterAll(async () => {
  pool().off = true;
  await Promise.all(pool().threads.map((t) => t.worker.terminate()));
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(home, { recursive: true, force: true });
});

describe("ADR 0138: the engine on worker threads", () => {
  it("gives the run made here, its parts and its MTR fill with it", async () => {
    expect(pool().off).toBe(false);
    const day = { ...inp, rd }, far = await engine.engineRun(day, { base: inp }), here = ENG.computeAll(day);
    expect(pool().threads.length).toBeGreaterThan(1);
    expect(canonical(far)).toBe(canonical(here));
    expect(canonical(orderPartsOf(far))).toBe(canonical(orderPartsOf(here)));
    expect(orderPartsOf(far).length).toBeGreaterThan(0);
    expect(canonical(mtrDetailsOf(far))).toBe(canonical(mtrDetailsOf(here)));
  }, 60_000);

  it("gives a day's figures and facts, and a run on a table the job replaces", async () => {
    const rowNos = inp.log.map((_, i) => i + 1), fewer = { ...inp, log: inp.log.slice(0, 200) };
    const [figures, facts, shifts, cut] = await Promise.all([
      engine.engineJob("figures", inp, { rd: before }, { base: inp, turn: "later" }), engine.engineJob("facts", inp, { rd, rowNos }, { base: inp, turn: "background" }),
      engine.engineJob("shifts", inp, { rd }, { base: inp, turn: "background" }), engine.engineJob("figures", fewer, { rd }, { base: inp }),
    ]);
    expect(figures).toEqual(runEngineJob("figures", inp, { rd: before }));
    expect(facts).toEqual(runEngineJob("facts", inp, { rd, rowNos }));
    expect(shifts).toEqual(runEngineJob("shifts", inp, { rd }));
    expect(cut).toEqual(runEngineJob("figures", fewer, { rd }));
    expect(errors).toEqual([]);
  }, 60_000);

  it("makes the job here when its thread ends under it, or when it cannot be posted", async () => {
    const asked = engine.engineJob("figures", inp, { rd }, { base: inp });
    await Promise.all([...pool().threads].map((t) => t.worker.terminate()));
    expect(await asked).toEqual(runEngineJob("figures", inp, { rd }));
    expect(errors).toContain("engine worker: figures made in the server instead");
    const odd = { ...inp, note: () => 1 } as unknown as TrackInputs;
    expect(await engine.engineJob("figures", odd, { rd }, { base: inp })).toEqual(runEngineJob("figures", inp, { rd }));
    // and the pool still answers after both
    expect(await engine.engineJob("figures", inp, { rd: before }, { base: inp })).toEqual(runEngineJob("figures", inp, { rd: before }));
  }, 60_000);
});
