"use client";

import { useEffect, useRef, useState } from "react";
import { MicOff } from "lucide-react";
import { IconButton, Microphone, useToast } from "hadi-ui";

// The microphone of the assistant, on a phone and beside the pages (#1411). Hadi draws it only where the browser turns
// speech into words; elsewhere its place says so, for a person would look for it.

/** Arabic first, though the app's own words are English: the library begins with the app's language, which it knows by
 *  two small letters. A browser reads the name in either. */
const TONGUES = [{ value: "ar-EG", label: "العربية" }, { value: "EN-US", label: "English" }];

export default function Speak(box: { add: (words: string) => void; text: string }) {
  const at = useRef<HTMLSpanElement>(null), [none, setNone] = useState(false), toast = useToast();
  useEffect(() => { const t = window.setTimeout(() => setNone(!at.current?.querySelector("button")), 300); return () => window.clearTimeout(t); }, []);
  // On a computer the hand goes on from the keyboard: the box has it once the words stand there. A phone would open its keys over them.
  const add = (words: string) => {
    box.add(words);
    if (window.matchMedia("(pointer: fine)").matches) window.setTimeout(() => at.current?.closest(".hd-assistant")?.querySelector("textarea")?.focus(), 0);
  };
  return <>
    {/* An answer being read aloud is silent before the microphone opens, or it would be written down as the question. */}
    <span ref={at} hidden={none} onClickCapture={() => window.speechSynthesis?.cancel()}><Microphone {...box} add={add} tongues={TONGUES} /></span>
    {none && <IconButton label="Speaking does not work in this browser" icon={<MicOff aria-hidden />} onClick={() => toast("Speaking does not work in this browser. Open the app in Chrome or Safari, and the microphone stands here.")} />}
  </>;
}
