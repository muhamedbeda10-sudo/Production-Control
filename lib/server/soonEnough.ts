import "server-only";

/** How long a page waits for a part that is nearly always at hand (kept per change of the inputs). After a write the part
 *  may be worked out again: the page then opens without it and fills it in. */
const WAIT_MS = 200;

/** What is ready in that time, else null. */
export const soonEnough = <T,>(read: Promise<T>, wait = WAIT_MS): Promise<T | null> => Promise.race([read, new Promise<null>((r) => setTimeout(() => r(null), wait))]);
