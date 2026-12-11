"use client";

import { useState } from "react";
import { Puzzle } from "lucide-react";
import { Button } from "@/components/primitives";
import { OrderPartsModal } from "@/components/OrderParts";
import type { PartsOf } from "@/components/OrderPartsModal";
import type { ProductLine } from "@/lib/domain/lines";

/** Trace's way into the Parts window of an MO (#390) or of a BoM over all its MOs (#404). */
export function OrderPartsButton({ line, of }: { line: ProductLine; of: PartsOf }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" icon={Puzzle} onClick={() => setOpen(true)} title={"mo" in of ? "Each part of this MO made, left and missing" : "Each part of this BoM over all its MOs made, left and missing"}>Parts</Button>
      {open && <OrderPartsModal line={line} of={of} onClose={() => setOpen(false)} />}
    </>
  );
}
