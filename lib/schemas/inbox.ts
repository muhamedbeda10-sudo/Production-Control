import { z } from "zod";
import { anyText } from "./common";

export const removeDeviceSchema = z.object({ endpoint: anyText.transform((v) => v.slice(0, 1000)) });
