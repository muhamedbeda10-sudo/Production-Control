"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Download } from "lucide-react";
import { Button, Loading, Notice, useToast } from "hadi-ui";
import { Card } from "./draw";
import { drawShare, type ShareContent } from "./sharePicture";

/** A clean picture of what is on screen, to paste in a message or to keep: the app sends nothing itself. It takes any
 *  content, so another panel or page gives its own words (sharePicture.ts). */
export function ShareView({ content }: { content: ShareContent }) {
  const [made, setMade] = useState<{ url: string; file: Blob } | null>(null), [fault, setFault] = useState(false), toast = useToast(), says = JSON.stringify(content), link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    let on = true, url = "";
    void drawShare(JSON.parse(says) as ShareContent).then((file) => { if (!on) return; url = URL.createObjectURL(file); setMade({ url, file }); }).catch(() => on && setFault(true));
    return () => { on = false; if (url) URL.revokeObjectURL(url); };
  }, [says]);
  const copy = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": made!.file })]); toast("Copied. Paste it in the message."); }
    catch { toast("This browser does not copy a picture. Keep it, then attach it."); }
  };
  if (fault) return <Notice tone="danger">The picture could not be drawn. Close this and try again.</Notice>;
  return (
    <Card title="A picture to send" note="paste it in WhatsApp" end={made && <span className="new-actions"><Button variant="main" icon={<Copy size={16} aria-hidden />} onClick={() => void copy()}>Copy it</Button><Button icon={<Download size={16} aria-hidden />} onClick={() => link.current?.click()}>Keep it</Button></span>}>
      {/* eslint-disable-next-line @next/next/no-img-element -- drawn here, no file of the server */}
      {made ? <div className="thing-share"><img src={made.url} alt={[content.to && `For ${content.to}`, content.title, content.about.join(", "), content.late].filter(Boolean).join(". ")} /><a ref={link} href={made.url} download={`${(content.about[0] ?? content.title).replace(/[^\w-]+/g, "-")}.png`} hidden>Keep it</a></div> : <Loading rows={5} />}
    </Card>
  );
}
