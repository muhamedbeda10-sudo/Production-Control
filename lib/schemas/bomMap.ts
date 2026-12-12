import { z } from "zod";
import { productLine, text } from "./common";

// The BoM map (#536): one BoM of a line, or one of its MOs (app/trace/bomMapActions.ts).

export const bomMapSchema = z.object({ line: productLine, bom: text(80), mo: text(60) })
  .refine((i) => i.bom.length > 0 || i.mo.length > 0, { error: "Pick a BoM or an MO." });
