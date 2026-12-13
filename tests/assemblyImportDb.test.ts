import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TrackInputs } from "@/lib/tracking/engine";

// Runs only with TRACKING_TEST_DATABASE_URL set to an EMPTY, migrated database (it writes rows): skipped otherwise.
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("Complete parts map import under the tracking lock", () => {
  let T: typeof import("@/lib/server/tracking");
  let M: typeof import("@/lib/server/partsMap");
  let db: typeof import("@/lib/db").prisma;
  const BOM = "12011E18M14"; // a BoM of the TX plan with no map on 09-12

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    T = await import("@/lib/server/tracking");
    M = await import("@/lib/server/partsMap");
    db = (await import("@/lib/db")).prisma;
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow", "TrackRecording", "TrackMeta", "AuditLog" RESTART IDENTITY CASCADE`);
    const inp: TrackInputs = JSON.parse(gunzipSync(readFileSync(new globalThis.URL("fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString());
    await T.saveInputs(inp, "file", "Test");
  }, 120_000);
  afterAll(async () => { await db?.$disconnect(); });

  it("imports a reviewed map as one change and rejects stale, invalid or repeated imports", async()=>{
    const data = [1,2,3,4,5,6].map(i=>[BOM,"Tank",i,"Test "+i,1,"Yes","No"].join("\t")).join("\n");
    const actor = {id:0,name:"Local test"};
    const review = await M.importMap(BOM,data,null,actor);
    expect(review).toHaveProperty("review.count",6);
    if (!("review" in review) || !review.review) throw Error("Missing preview");
    const confirm = {sig:review.review.sig,at:review.review.at};
    expect(await M.importMap(BOM,data+"\n"+data,null,actor)).toHaveProperty("error");
    expect(await M.importMap(BOM,data,{...confirm,at:confirm.at-1},actor)).toEqual({stale:true});
    expect((await M.partsMapView("TR",BOM))!.rows).toHaveLength(0);
    expect(await M.importMap(BOM,data,confirm,actor)).toEqual({lines:6});
    expect((await M.partsMapView("TR",BOM))!.rows).toHaveLength(6);
    expect(await M.importMap(BOM,data,confirm,actor)).toHaveProperty("error");
    expect((await M.partsMapView("TR",BOM))!.rows).toHaveLength(6);
    expect(await db.auditLog.count({where:{table:"TrackRow",action:"insert"}})).toBeGreaterThanOrEqual(6);
  },90000);
});
