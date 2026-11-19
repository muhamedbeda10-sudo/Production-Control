// Dictating a question to the assistant: which language the browser's
// speech recognition listens in, how what it hears joins the draft in the
// box, and what its errors mean to the person. Pure; the listening itself is
// lib/speechInput.ts (the browser's Web Speech API — nothing leaves the app
// but what the browser's own recognition service hears).

export type SpeechLang = "ar-EG" | "en-US";

/** The plant speaks Egyptian Arabic: the box listens in it unless the draft
 *  holds English words and no Arabic — a code such as MO/123 or ATC is not
 *  a word. */
export function speechLangFor(draft: string): SpeechLang {
  const english = /[a-z]{3,}/.test(draft);
  const arabic = /[؀-ۿ]/.test(draft);
  return english && !arabic ? "en-US" : "ar-EG";
}

/** What was heard, for sure and so far, as one line. */
export function dictatedText(heard: string, interim: string): string {
  return [heard.trim(), interim.trim()].filter(Boolean).join(" ");
}

/** The box with the dictation in it: what the mic put there last (`placed`)
 *  replaced by what it hears now (`next`), the rest of the box — typed or
 *  handed in meanwhile — kept. */
export function withDictation(box: string, placed: string, next: string): string {
  const base = placed && box.endsWith(placed) ? box.slice(0, -placed.length) : box;
  const kept = base.trimEnd();
  if (!next) return kept;
  return kept ? `${kept} ${next}` : next;
}

/** What the browser says of the microphone's permission, where it says. */
export type MicPermission = "granted" | "denied" | "prompt" | null;

/** What a recognition error means — "" for the ones that need no word (the
 *  person stopped, or nothing was said). A refused microphone reads by the
 *  permission's state: only closing the browser's question is not blocking. */
export function speechErrorText(code: string, permission: MicPermission = null): string {
  switch (code) {
    case "not-allowed":
      if (permission === "prompt") return "Allow the microphone when the browser asks, then press the microphone again.";
      return "The microphone is blocked for this site — allow it from the lock (or the settings) icon in the browser's address bar, then press the microphone again.";
    case "service-not-allowed":
      return "The microphone is blocked for this site — allow it from the lock (or the settings) icon in the browser's address bar, then press the microphone again.";
    case "audio-capture":
      return "No microphone was found.";
    case "network":
      return "Speech recognition needs the internet — check the connection.";
    case "language-not-supported":
      return "This browser cannot recognise Arabic speech.";
    case "no-speech":
    case "aborted":
      return "";
    default:
      return "Dictation stopped — try again.";
  }
}
