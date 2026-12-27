import { z } from "zod";
import { isoDay, productLine, text } from "./common";

/** One order's tree (`mo`), or a BoM's. */
export const bomTreeSchema = z.object({ line: productLine, mo: text(60).optional(), bom: text(120).optional(), day: isoDay("Pick a day.").optional() }).refine((x) => !!x.mo || !!x.bom, { error: "Name an order or a BoM." });
