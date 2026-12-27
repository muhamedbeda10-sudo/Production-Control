"use client";

import { useEffect, useState } from "react";
import { Dialog, Failed, Loading } from "hadi-ui";
import { Photo } from "@/components/pages/records/Photo";
import { TakeFile, type Taken } from "./TakeFile";

/** A picture of the chat over the screen, to zoom and move: a drawing, or the picture of an order. */
export default function PictureView({ title, get, onClose }: { title: string; get: () => Promise<Taken | string>; onClose: () => void }) {
  const [shown, setShown] = useState<{ url: string; name: string } | string | null>(null), [tries, setTries] = useState(0);
  useEffect(() => {
    let on = true, url = "";
    void get().catch(() => "It could not be made. Try again.").then((x) => { if (!on) return; if (typeof x === "string") setShown(x); else { url = URL.createObjectURL(x.file); setShown({ url, name: x.name }); } });
    return () => { on = false; if (url) URL.revokeObjectURL(url); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once when it opens, and again on Try again
  }, [tries]);
  return (
    <Dialog open wide onClose={onClose} title={title} actions={<TakeFile get={get} sample={["picture.png", "image/png"]} what={title} />}>
      {shown === null ? <Loading rows={8} /> : typeof shown === "string" ? <Failed title="The picture did not open" onRetry={() => { setShown(null); setTries((n) => n + 1); }}>{shown}</Failed>
        : <Photo recording={0} keepTurn={false} set={{ files: [{ name: shown.name, url: shown.url, size: 0 }] }} />}
    </Dialog>
  );
}
