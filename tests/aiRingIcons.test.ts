import { describe, expect, it } from "vitest";
import { ringItemIcon } from "@/components/AiRingEditor";
import { AI_RING_CHOICES } from "@/lib/domain/aiRing";

// A tile with no icon threw while the ring drew it, and the page fell to its
// error screen (a middle click on any page with a close-out or 3D Floor tile).
describe("the AI ring's icons", () => {
  it("every item the ring may hold has an icon", () => {
    for (const id of AI_RING_CHOICES) expect(ringItemIcon(id), id).toBeTruthy();
  });
  it("an unknown item still gets one", () => {
    expect(ringItemIcon("page:nope" as never)).toBeTruthy();
  });
});
