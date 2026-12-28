"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { Button, Field, Loading, Notice, Select } from "hadi-ui";
import { saveUserPref } from "@/app/prefs/actions";
import type { NoticeSet } from "@/lib/domain/notices";
import { NEW_PREFIX, NOTICES_KEY } from "@/lib/domain/userPrefs";
import { LOST, noticeState, offThisPhone, onThisPhone, readNotices, type NoticeState } from "./phoneNotices";
import "./notices.css";

// Which notices come to the person's phone and when (#1429, #1430). The switch is this phone's own; the hours are the
// account's.

const HOURS = Array.from({ length: 35 }, (_, i) => `${String(5 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const OFF = "off";
const hours = (now: string | null) => [{ value: OFF, label: "Off" }, ...[...new Set([...HOURS, ...(now ? [now] : [])])].sort().map((h) => ({ value: h, label: h }))];

export default function Notices() {
  // read when it is opened: they are changed by asking the assistant too
  const [value, setValue] = useState<NoticeSet | null>(null);
  const [state, setState] = useState<NoticeState | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [sent, setSent] = useState(false);
  useEffect(() => { void noticeState().then(setState); void readNotices().then((r) => setValue(r.set), () => setError(LOST)); }, []);
  const onChange = async (next: NoticeSet) => {
    const was = value;
    setValue(next); setError("");
    const r = await saveUserPref({ key: `${NEW_PREFIX}${NOTICES_KEY}`, value: JSON.stringify(next) }).catch(() => null);
    if (!r?.ok) { setValue(was); setError(r?.error ?? LOST); }
  };
  const turn = async (on: boolean) => {
    setBusy(true); setError(""); setSent(false);
    if (on) { const r = await onThisPhone(); setState(r.state); setError(r.error || (r.state === "on" && !r.sent ? "It is on, but the first notice did not go out. Turn it off and on again." : "")); setSent(r.sent); }
    else if (await offThisPhone()) setState("off");
    else { setState(await noticeState()); setError(LOST); }
    setBusy(false);
  };
  if (!state) return <Loading rows={3} />;
  if (state === "none") return <Notice>This browser has no notices. Open the app in Chrome, or install it from this menu first.</Notice>;
  return (
    <div className="new-notices" dir="ltr">
      {state === "refused" && <Notice tone="danger">This phone is set to block them. In the phone&rsquo;s settings open Apps, then this app, then Notifications, and allow them.</Notice>}
      {state === "off" && <Button variant="main" busy={busy} icon={<Bell size={18} aria-hidden />} onClick={() => void turn(true)}>Turn on for this phone</Button>}
      {sent && <Notice tone="success">It is on. The first one is on its way to you.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      {state === "on" && value && <>
        <Field label="An answer or papers are ready" hint="When it took a while and the app is not open in front of you."><Select value={value.answer ? "on" : OFF} onChange={(e) => void onChange({ ...value, answer: e.target.value === "on" })} options={[{ value: "on", label: "On" }, { value: OFF, label: "Off" }]} /></Field>
        <Field label="Papers still missing" hint="The last working day's, only when some are missing."><Select value={value.papers ?? OFF} onChange={(e) => void onChange({ ...value, papers: e.target.value === OFF ? null : e.target.value })} options={hours(value.papers)} /></Field>
        <Field label="Morning summary" hint="What was made, what is late, what is missing. Riyadh time, working days."><Select value={value.morning ?? OFF} onChange={(e) => void onChange({ ...value, morning: e.target.value === OFF ? null : e.target.value })} options={hours(value.morning)} /></Field>
      </>}
      {state === "on" && <Button busy={busy} icon={<BellOff size={18} aria-hidden />} onClick={() => void turn(false)}>Turn off on this phone</Button>}
    </div>
  );
}
