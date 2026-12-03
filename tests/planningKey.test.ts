import { describe, it, expect, afterEach, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { planningKeyOk } from "@/lib/server/planningKey";

afterEach(() => vi.unstubAllEnvs());

describe("the planner's key", () => {
  it("lets in only the key the server holds", () => {
    vi.stubEnv("PLANNING_SHARED_KEY", "k".repeat(40));
    expect(planningKeyOk("k".repeat(40))).toBe(true);
    expect(planningKeyOk("k".repeat(39))).toBe(false);
    expect(planningKeyOk(null)).toBe(false);
    expect(planningKeyOk("")).toBe(false);
  });
  it("serves nothing while no key (or a short one) is set", () => {
    vi.stubEnv("PLANNING_SHARED_KEY", "");
    expect(planningKeyOk("")).toBe(false);
    vi.stubEnv("PLANNING_SHARED_KEY", "short");
    expect(planningKeyOk("short")).toBe(false);
  });
});
