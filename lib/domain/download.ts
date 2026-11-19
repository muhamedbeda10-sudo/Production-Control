// The headers a stored file goes back to the browser with: its own name for
// the browsers that read filename* (Arabic and all), a plain one for the rest,
// and nothing in it allowed to run — no sniffing, no frame, no script.

export function contentDisposition(name: string, inline = false): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

export function storedFileHeaders(f: { name: string; type: string }, inline = false): Record<string, string> {
  return {
    "Content-Type": f.type || "application/octet-stream",
    "Content-Disposition": contentDisposition(f.name, inline),
    "Cache-Control": "private, max-age=86400, immutable",
    "X-Content-Type-Options": "nosniff",
    // a photo opened in a tab of its own is shown by the browser's own image
    // viewer, which centres and fits it with inline styles — without them it
    // sits shrunk in the top-left corner. Styles only: still no script, no frame.
    "Content-Security-Policy": inline ? "default-src 'none'; style-src 'unsafe-inline'; sandbox" : "default-src 'none'; sandbox",
  };
}
