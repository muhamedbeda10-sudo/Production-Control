import { describe, expect, it } from "vitest";
import { readyFor } from "@/lib/domain/assistant/ready";

describe("the ready questions of a view", () => {
  it.each([["/plans", "week"], ["/plans", "month"], ["/plans", "all"], ["/orders", "now"], ["/orders", "finished"], ["/orders", "delays"], ["/orders", "handover"], ["/records", "attendance"], ["/records", "stops"]])("%s?view=%s asks its own, not the page's", (path, view) => {
    expect(readyFor(`${path}?view=${view}`)).not.toEqual(readyFor(path));
  });
});
