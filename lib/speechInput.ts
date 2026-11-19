"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { dictatedText, speechErrorText, speechLangFor, withDictation, type MicPermission } from "@/lib/domain/speech";

// Dictating a question: the browser's own speech recognition (Chrome, Edge,
// Android, Safari on iPhone — not Firefox), listening in the plant's Arabic
// (lib/domain/speech.ts), writing what it hears into the box as it goes.
// The browser's recognition service hears the audio; the app only ever sees
// the text. Where the browser has none, the mic is not offered. The browser
// asks for the microphone itself the first time (the Permissions-Policy
// header in next.config.ts leaves it open to the page).

interface RecognitionResult { isFinal: boolean; 0: { transcript: string } }
interface RecognitionEvent { results: ArrayLike<RecognitionResult> }
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

// the browser either has it or not: nothing to subscribe to
const never = () => () => {};
const hasRecognition = () => recognitionCtor() !== null;

/** Whether the person has decided on the microphone — "denied" when they
 *  blocked it for the site, "prompt" when the browser's question was only
 *  closed; null where the browser does not say. */
async function microphonePermission(): Promise<MicPermission> {
  try {
    const result = await navigator.permissions.query({ name: "microphone" as PermissionName });
    return result.state;
  } catch {
    return null;
  }
}

export interface SpeechInput {
  /** The browser can listen at all — the mic is shown only then. */
  supported: boolean;
  listening: boolean;
  /** Start listening; the draft decides the language. What is heard goes to
   *  `onText` as an update of the box's text — what the mic placed before is
   *  replaced, what was typed meanwhile kept. */
  start(draft: string): void;
  stop(): void;
}

export function useSpeechInput(o: { onText(update: (box: string) => string): void; onError(text: string): void }): SpeechInput {
  // false on the server and at the first paint, true once the client knows better
  const supported = useSyncExternalStore(never, hasRecognition, () => false);
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const handlers = useRef(o);
  useEffect(() => {
    handlers.current = o;
  });

  /** Let the recogniser go — nothing it still delivers reaches the box. */
  const release = useCallback((r: Recognition) => {
    r.onresult = null;
    r.onerror = null;
    r.onend = null;
    if (rec.current === r) rec.current = null;
    setListening(false);
  }, []);

  const stop = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    release(r);
    try {
      r.stop();
    } catch {
      // already stopped
    }
  }, [release]);

  // leaving the page lets the recogniser go
  useEffect(() => stop, [stop]);

  const start = useCallback((draft: string) => {
    const Ctor = recognitionCtor();
    if (!Ctor || rec.current) return;
    const r = new Ctor();
    r.lang = speechLangFor(draft);
    r.continuous = true;
    r.interimResults = true;
    // what the mic last put in the box — replaced by what it hears next
    let placed = "";
    r.onresult = (e) => {
      // the whole session's results each time: a browser that restarts its
      // session mid-way delivers the earlier ones again, final, from the top
      let heard = "";
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const piece = e.results[i][0].transcript;
        if (e.results[i].isFinal) heard = `${heard} ${piece}`.trim();
        else interim += piece;
      }
      const next = dictatedText(heard, interim);
      const before = placed;
      placed = next;
      handlers.current.onText((box) => withDictation(box, before, next));
    };
    r.onerror = (e) => {
      // a browser may end on the error without onend: the button follows either way
      release(r);
      if (e.error === "not-allowed") {
        // blocked for the site, or the browser's question only closed: said apart
        void microphonePermission().then((p) => handlers.current.onError(speechErrorText(e.error, p)));
        return;
      }
      const text = speechErrorText(e.error);
      if (text) handlers.current.onError(text);
    };
    // the service stops by itself after a silence: the button follows
    r.onend = () => release(r);
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      release(r);
      handlers.current.onError(speechErrorText("default"));
    }
  }, [release]);

  return { supported, listening, start, stop };
}
