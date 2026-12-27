// A file handed to the device's own way of sending (WhatsApp, mail), where the browser has one. The person picks where it
// goes and to whom: the app itself sends nothing.

/** Whether this device sends a file of this kind; a browser without it shows no button for it. */
export function canSend(name: string, type: string): boolean {
  if (typeof navigator === "undefined" || !navigator.canShare) return false;
  try { return navigator.canShare({ files: [new File(["x"], name, { type })] }); } catch { return false; }
}

/** Puts a file among the device's downloads. */
export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // the download has its bytes once the click is handled
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens the device's list of where to send it; says why when it did not open. Closing that list says nothing. */
export async function sendFile(file: Blob, name: string): Promise<string | null> {
  try { await navigator.share({ files: [new File([file], name, { type: file.type })] }); return null; }
  catch (e) { return e instanceof DOMException && e.name === "AbortError" ? null : "It could not be handed over. Press Send again."; }
}
