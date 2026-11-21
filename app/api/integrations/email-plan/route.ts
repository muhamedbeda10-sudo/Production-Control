import { createHash, timingSafeEqual } from "node:crypto";
import { emailPlanImport } from "@/lib/server/emailPlanImport";
import { AI_FILE_LIMITS } from "@/lib/domain/aiFiles";

// A weekly plan that came by e-mail: n8n (docs/integrations/n8n-email-plan.md)
// posts the e-mail's subject, text, sender and the Excel attachment here, with
// the key EMAIL_IMPORT_KEY in "Authorization: Bearer …". The app reads the
// plan number and week, and puts an import card in the owner's inbox — it
// never imports by itself (lib/server/emailPlanImport.ts). Off while the key
// is not set.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const sha = (s: string) => createHash("sha256").update(s).digest();

/** The key the server was given, when it is a real one. */
function serverKey(): string | null {
  const k = process.env.EMAIL_IMPORT_KEY ?? "";
  return /^[A-Za-z0-9_-]{32,200}$/.test(k) ? k : null;
}

function keyOk(authorization: string | null, key: string): boolean {
  const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(authorization ?? "");
  return !!m && timingSafeEqual(sha(m[1]), sha(key));
}

const text = (v: FormDataEntryValue | null, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function POST(request: Request) {
  const key = serverKey();
  if (!key) return Response.json({ ok: false, error: "The e-mail import is not turned on (EMAIL_IMPORT_KEY is not set)." }, { status: 503 });
  if (!keyOk(request.headers.get("authorization"), key)) return Response.json({ ok: false, error: "Not allowed." }, { status: 401 });

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > AI_FILE_LIMITS.maxBytes + 256 * 1024) return Response.json({ ok: false, error: "The e-mail is too large." }, { status: 413 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ ok: false, error: "Send the e-mail as multipart/form-data." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return Response.json({ ok: false, error: "No Excel attachment in the request (field \"file\")." }, { status: 400 });

  try {
    const r = await emailPlanImport({
      file,
      subject: text(form.get("subject"), 500),
      body: text(form.get("body"), 20_000),
      from: text(form.get("from"), 200),
      fileName: file.name,
    });
    return r.ok ? Response.json(r, { status: r.duplicate ? 200 : 201 }) : Response.json(r, { status: r.status });
  } catch (e) {
    console.error("email-plan: could not prepare the import", e);
    return Response.json({ ok: false, error: "The app could not prepare the import." }, { status: 500 });
  }
}
