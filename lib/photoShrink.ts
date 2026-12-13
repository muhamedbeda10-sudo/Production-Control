// A photo made small enough to send to the AI, in the browser: JPEG, its longest side at most maxSide
// (a phone photo is far larger than a read needs). Used by every photo reader (Plan Tracker, production report).

/** The longest side a paper's photo is sent to the AI at, and its JPEG quality (Record papers, the assistant's chat). */
export const PAPER_PHOTO_SIDE = 2400, PAPER_PHOTO_QUALITY = 0.85;

/** A photo as JPEG base64, its longest side at most `maxSide`. */
export async function shrinkPhoto(file: File, maxSide: number, quality: number): Promise<{ mediaType: "image/jpeg"; data: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`${file.name} is not a photo the browser can open.`));
      el.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("The browser could not prepare the photo.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    return { mediaType: "image/jpeg", data };
  } finally {
    URL.revokeObjectURL(url);
  }
}
