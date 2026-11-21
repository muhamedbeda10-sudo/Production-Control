// The headers a stored file goes back to the browser with: its own name for
// the browsers that read filename* (Arabic and all), a plain one for the rest,
// and nothing in it allowed to run — no sniffing, no frame, no script.

export function contentDisposition(name: string, inline = false): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${encoded}`;
}
