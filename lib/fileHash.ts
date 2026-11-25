// The SHA-256 of a file as it was picked, in the browser — what a photo is
// known by (lib/domain/importGuard.ts): the copy sent to be read is shrunk,
// and shrinks differently on another phone, so the picked file's own bytes
// are hashed. Undefined where the browser cannot (an old one, or a page not
// served over https): the server then hashes the copy it was sent.

export async function fileSha256(file: Blob): Promise<string | undefined> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}
