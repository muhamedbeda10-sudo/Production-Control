import "server-only";
import { factoryDayISO } from "@/lib/domain/dates";
import { factsEpoch } from "./facts";
import { inputsStamp } from "./tracking";

/** A read worked out once per change of the inputs, factory day and arguments, and shared by who asks meanwhile: for a
 *  read whose every source moves the inputs' stamp (the recorded rows, the plans, the parts maps, the settings) and that
 *  its readers do not change (and once more when a stored day read ahead of the facts' pass came out otherwise, #1423). The last `keep` asks stay; an answer that is not `whole` is given and not kept. */
export function oncePerInputs<A extends (string | null | undefined)[], T>(make: (...ask: A) => Promise<T>, keep = 6, whole: (got: T) => boolean = () => true): (...ask: A) => Promise<T> {
  const kept = new Map<string, Promise<T>>();
  return async (...ask) => {
    const key = JSON.stringify([await inputsStamp(), factsEpoch(), factoryDayISO(new Date()), ...ask.map((a) => a ?? null)]);
    let got = kept.get(key);
    if (!got) {
      kept.set(key, (got = make(...ask)));
      got.then((x) => { if (!whole(x)) kept.delete(key); }, () => kept.delete(key));
      if (kept.size > keep) kept.delete(kept.keys().next().value as string);
    }
    return got;
  };
}
