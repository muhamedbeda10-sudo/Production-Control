// The headers a stored file goes back to the browser with: its own name for
// the browsers that read filename* (Arabic and all), a plain one for the rest,
// and nothing in it allowed to run — no sniffing, no frame, no script.

export function contentDisposition(name: string, inline = false): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

/** The name a kept file is saved under when the screen gives one (`?as=`,
 *  e.g. a form's "MB painting rev 3.pdf" instead of its stored hash): no
 *  folders or control characters, at most 150 characters, and always the
 *  stored file's own extension — a name cannot change what the file is. */
export function savedName(as: string | null | undefined, stored: string): string {
  const ext = stored.slice(stored.lastIndexOf(".")).toLowerCase();
  const base = (as ?? "").replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);
  if (!base) return stored;
  return base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`;
}

/** A kept file's address that saves under `name` (read back by `savedName`). */
export function namedFileUrl(url: string, name: string | null | undefined): string {
  // a picture made in the browser has its name on the link alone
  return name && !url.startsWith("blob:") ? `${url}?as=${encodeURIComponent(name)}` : url;
}
