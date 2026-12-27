"use client";

import { useMemo } from "react";
import { MultiSelect } from "hadi-ui";
import { useAddress } from "@/components/pages/useAddress";
import { bomChoices, choicesOf, choicesWord } from "@/lib/domain/choices";
import type { ChoiceOption } from "./Choice";

/** One filter of the strip that takes several choices together. */
export function Choices({ label, value, options, onChange, goneAs }: { label: string; value: string[]; options: ChoiceOption[]; /** How a picked choice no row has now is written, when its word is not its name. */ goneAs?: (value: string) => string; onChange: (value: string[]) => void }) {
  // one picked that no row has now stays in the list, so what narrows is always named and can be taken off
  const gone = value.filter((v) => !options.some((o) => o.value === v)).map((v) => ({ value: v, label: goneAs?.(v) ?? v, count: 0 }));
  return <MultiSelect steady label={label} value={value} options={gone.length ? [...options, ...gone] : options} onChange={onChange} />;
}

/** Several choices kept in one word of the address; `known` = the choices there are. */
export function useChoices(key: string, known: Iterable<string>): [string[], (value: string[]) => void] {
  const [raw, set] = useAddress(key);
  return [choicesOf(raw, new Set(known)), (v) => set(choicesWord(v))];
}

/** The BoMs that narrow a list of orders, the first filter after the line and the shift (Beda reads the BoM before the
 *  order). They go along between the views of Orders. */
export function useBoms(rows: readonly { bom: string }[]) {
  const options = useMemo(() => bomChoices(rows), [rows]), [boms, set] = useChoices("boms", options.map((o) => o.value));
  return { boms, holds: (r: { bom: string }) => !boms.length || boms.includes(r.bom), clear: () => set([]), pick: <Choices label="BoM" value={boms} options={options} onChange={set} /> };
}
