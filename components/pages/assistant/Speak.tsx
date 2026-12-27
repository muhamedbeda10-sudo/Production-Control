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
  return <>
    <span ref={at} hidden={none}><Microphone {...box} tongues={TONGUES} /></span>
    {none && <IconButton label="Speaking does not work in this browser" icon={<MicOff aria-hidden />} onClick={() => toast("This browser cannot write down what you say. Open the app in Chrome or Safari, and the microphone stands here.")} />}
  </>;
}
