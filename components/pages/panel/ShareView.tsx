"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Copy, Download, Share2 } from "lucide-react";
import { Button, Loading, Notice, useToast } from "hadi-ui";
import { canSend, sendFile } from "@/components/shareFile";
import { Card } from "./draw";
import "./panel.css";
import { drawShare, type ShareContent } from "./sharePicture";

const never = () => () => undefined;

/** A clean picture of what is on screen, to paste in a message or to keep: the app sends nothing itself. It takes any
 *  content, so another panel or page gives its own words (sharePicture.ts). */
export function ShareView({ content, onOpen }: { content: ShareContent; /** opens the picture over the screen, where the page has such a view */ onOpen?: (file: Blob, name: string) => void }) {
  const [made, setMade] = useState<{ url: string; file: Blob } | null>(null), [fault, setFault] = useState(false), toast = useToast(), says = JSON.stringify(content), link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    let on = true, url = "";
    void drawShare(JSON.parse(says) as ShareContent).then((file) => { if (!on) return; url = URL.createObjectURL(file); setMade({ url, file }); }).catch(() => on && setFault(true));
    return () => { on = false; if (url) URL.revokeObjectURL(url); };
  }, [says]);
  const sends = useSyncExternalStore(never, () => canSend("picture.png", "image/png"), () => false), name = `${(content.about[0] ?? content.title).replace(/[^\w-]+/g, "-")}.png`;
  const send = async () => { const why = await sendFile(made!.file, name); if (why) toast(why); };
  const copy = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": made!.file })]); toast("Copied. Paste it in the message."); }
    catch { toast("This browser does not copy a picture. Download it, then attach it."); }
  };
  // eslint-disable-next-line @next/next/no-img-element -- drawn here, no file of the server
  const picture = (src: string) => <img src={src} alt={[content.to && `For ${content.to}`, content.title, content.about.join(", "), content.late].filter(Boolean).join(". ")} />;
  if (fault) return <Notice tone="danger">The picture could not be drawn. Close this and try again.</Notice>;
  return (
    <Card title="A picture to send" note="paste it in WhatsApp" end={made && <span className="new-actions">{sends && <Button variant="main" icon={<Share2 size={16} aria-hidden />} onClick={() => void send()}>Send it</Button>}<Button variant={sends ? undefined : "main"} icon={<Copy size={16} aria-hidden />} onClick={() => void copy()}>Copy it</Button><Button icon={<Download size={16} aria-hidden />} onClick={() => link.current?.click()}>Download</Button></span>}>
      {made ? <div className="thing-share">{onOpen ? <button type="button" className="thing-share-open" aria-label="Open the picture over the screen" onClick={() => onOpen(made.file, name)}>{picture(made.url)}</button> : picture(made.url)}<a ref={link} href={made.url} download={name} hidden>Download</a></div> : <Loading rows={5} />}
    </Card>
  );
}
