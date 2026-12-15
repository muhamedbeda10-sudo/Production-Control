import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// The app's seal (a card's hashed password, ADR 0080) under a key that is not in the database: AI_SECRET when the
// deployment sets one, else derived from the database's own connection string, which lives in the deployment's
// settings and never in a table. A database copy alone cannot forge it.

function cipherKey(): Buffer {
  const base = process.env.AI_SECRET || process.env.DATABASE_URL;
  if (!base) throw new Error("No secret to encrypt with (AI_SECRET / DATABASE_URL).");
  return createHash("sha256").update(`atc-ai-key:${base}`).digest();
}

/** A text's seal under the same key: proof the app itself wrote it (a card's hashed password, ADR 0080). */
export const sealOf = (text: string): string => createHmac("sha256", cipherKey()).update(`atc-seal:${text}`).digest("hex");

/** Whether `seal` is the app's own seal of `text`. */
export function sealed(text: string, seal: string): boolean {
  const want = Buffer.from(sealOf(text), "hex"), got = Buffer.from(seal, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}
