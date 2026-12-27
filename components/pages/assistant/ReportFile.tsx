"use client";

import { useState } from "react";
import { Download, Sheet } from "lucide-react";
import { Button, useToast } from "hadi-ui";
import { downloadMade } from "@/components/downloadXlsx";

/** An Excel file under an answer, with the button that takes it. */
export default function ReportFile({ href, title, note }: { href: string; title: string; note: string }) {
  const [busy, setBusy] = useState(false), toast = useToast();
  const get = async () => { setBusy(true); const why = await downloadMade(href); setBusy(false); if (why) toast(why); };
  return (
    <div className="new-handed-file">
      <Sheet aria-hidden />
      <span><b dir="auto">{title}</b><small>{note ? `${note}, Excel` : "Excel"}</small></span>
      <Button variant="main" icon={<Download size={16} aria-hidden />} busy={busy} onClick={() => void get()}>Download</Button>
    </div>
  );
}
