import { z } from "zod";
import { productLine, text } from "./common";

// The Parts window of an MO (#390) and of a BoM over all its MOs (#404) (app/tracker/orderPartsActions.ts).

export const orderPartsSchema = z.object({ line: productLine, mo: text(60).refine((m) => m.length > 0, { error: "Pick an MO." }) });
export const bomPartsSchema = z.object({ line: productLine, bom: text(80).refine((b) => b.length > 0, { error: "Pick a BoM." }) });
