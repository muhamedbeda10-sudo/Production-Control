import "server-only";
import { createSign } from "node:crypto";

// Reading Google Sheets with the app's service account (key in GOOGLE_SA_KEY, read-only scope): the planning sheet
// (lib/server/tracking.ts readSheetInputs) and the MTR sheet (the hourly MTR sync). A sheet is read only once it is
// shared with the account's e-mail address.

const API = "https://sheets.googleapis.com/v4/spreadsheets";

/** A sheet that could not be read: `status` = Google's answer (0 = no key / sign-in failed before any read). */
export class SheetReadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "SheetReadError";
  }
}

interface SaKey { client_email: string; private_key: string }
function saKey(): SaKey {
  const raw = process.env.GOOGLE_SA_KEY;
  if (!raw) throw new SheetReadError("GOOGLE_SA_KEY is not set: the app cannot read Google Sheets.", 0);
  const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  let k: Partial<SaKey> | null;
  try {
    k = JSON.parse(text) as Partial<SaKey> | null;
  } catch {
    // never the parser's own message: it quotes the text, the key (Codex's review 10-12)
    throw new SheetReadError("GOOGLE_SA_KEY is not valid JSON: the app cannot read Google Sheets.", 0);
  }
  if (!k?.client_email || !k.private_key) throw new SheetReadError("GOOGLE_SA_KEY is not a service-account key.", 0);
  return k as SaKey;
}

/** The service account's e-mail address (not a secret: a sheet is shared with it), null when there is no usable key. */
export function serviceAccountEmail(): string | null {
  try {
    return saKey().client_email;
  } catch {
    return null;
  }
}

export async function accessToken(): Promise<string> {
  const k = saKey();
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: k.client_email, scope: "https://www.googleapis.com/auth/spreadsheets.readonly", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  let sig: string;
  try {
    sig = createSign("RSA-SHA256").update(head).sign(k.private_key, "base64url");
  } catch {
    throw new SheetReadError("GOOGLE_SA_KEY's private key cannot sign: the app cannot read Google Sheets.", 0);
  }
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${sig}` }),
  });
  if (!r.ok) throw new SheetReadError(`Google sign-in failed (${r.status}).`, 0);
  return ((await r.json()) as { access_token: string }).access_token;
}

/** One read of a sheet (`path` after its id); `what` names it in the error. */
export async function sheetGet<T>(sheetId: string, path: string, token: string, what: string): Promise<T> {
  const r = await fetch(`${API}/${sheetId}${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) throw new SheetReadError(`Reading ${what} failed (${r.status}): is it shared with the service account?`, r.status);
  return (await r.json()) as T;
}

type ValueRanges = { valueRanges: { values?: unknown[][] }[] };
/** Some ranges of a sheet as values (unformatted: dates as serial numbers; or as the sheet shows them). */
export const batchValues = (sheetId: string, token: string, ranges: string[], render: "UNFORMATTED_VALUE" | "FORMATTED_VALUE", what: string) =>
  sheetGet<ValueRanges>(sheetId, `/values:batchGet?${new URLSearchParams([...ranges.map((r) => ["ranges", r]), ["valueRenderOption", render], ["dateTimeRenderOption", "SERIAL_NUMBER"]])}`, token, what)
    .then((d) => d.valueRanges.map((v) => v.values ?? []));
