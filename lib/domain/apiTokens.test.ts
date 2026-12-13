import { describe, expect, it } from "vitest";
import { CallWindow, apiTokenState, bearerToken, tokenHint } from "./apiTokens";

const TOKEN = `atc_${"ab12".repeat(16)}`;

describe("API tokens (ADR 0076)", () => {
  it("reads only a bearer token of the app's form", () => {
    expect(bearerToken(`Bearer ${TOKEN}`)).toBe(TOKEN);
    expect(bearerToken(`bearer   ${TOKEN} `)).toBe(TOKEN);
    expect(bearerToken(TOKEN)).toBeNull();
    expect(bearerToken(`Basic ${TOKEN}`)).toBeNull();
    expect(bearerToken("Bearer atc_short")).toBeNull();
    expect(bearerToken(`Bearer ${TOKEN.toUpperCase()}`)).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
  it("keeps four characters to tell tokens apart", () => {
    expect(tokenHint(TOKEN)).toBe("ab12");
  });
  it("works until revoked or past its end", () => {
    const now = new Date("2026-12-13T10:00:00Z");
    expect(apiTokenState({ expiresAt: new Date("2026-12-14T00:00:00Z"), revokedAt: null }, now)).toBe("active");
    expect(apiTokenState({ expiresAt: now, revokedAt: null }, now)).toBe("expired");
    expect(apiTokenState({ expiresAt: new Date("2027-01-01T00:00:00Z"), revokedAt: now }, now)).toBe("revoked");
  });
  it("lets a token make so many calls a minute, each token on its own", () => {
    const w = new CallWindow(3);
    expect([0, 1, 2, 3].map((s) => w.take(1, s * 1000))).toEqual([true, true, true, false]);
    expect(w.take(2, 3000)).toBe(true);
    // a minute after the first call it has room again
    expect(w.take(1, 60_001)).toBe(true);
    expect(w.take(1, 60_002)).toBe(false);
  });
});
