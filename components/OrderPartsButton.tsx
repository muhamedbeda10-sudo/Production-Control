"use client";

import { useState } from "react";
import { Puzzle } from "lucide-react";
import { Button } from "@/components/primitives";
import { OrderPartsModal } from "@/components/OrderParts";
import type { ProductLine } from "@/lib/domain/lines";

/** Trace's way into an MO's Parts window (#390). */
export function OrderPartsButton({ line, mo }: { line: ProductLine; mo: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" icon={Puzzle} onClick={() => setOpen(true)} title="Each part of this MO made, left and missing">Parts</Button>
      {open && <OrderPartsModal line={line} mo={mo} onClose={() => setOpen(false)} />}
    </>
  );
}
