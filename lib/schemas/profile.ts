import { z } from "zod";
import { file } from "./common";

/** A person's own photo (app/profile/actions.ts): the picture picked. */
export const avatarSchema = z.object({ photo: file("Choose a photo.") });
