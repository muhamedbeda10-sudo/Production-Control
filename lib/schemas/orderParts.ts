import { z } from "zod";
import { productLine, text } from "./common";

// An MO's Parts window (app/tracker/orderPartsActions.ts).

export const orderPartsSchema = z.object({ line: productLine, mo: text(60).refine((m) => m.length > 0, { error: "Pick an MO." }) });
