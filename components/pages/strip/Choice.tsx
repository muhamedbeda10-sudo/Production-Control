"use client";

import { useMemo } from "react";
import { Combobox, MultiSelect } from "hadi-ui";
import { useAddress } from "@/components/pages/useAddress";
import { bomChoices, choicesOf, choicesWord } from "@/lib/domain/choices";

export interface ChoiceOption { value: string; label: string; count?: number }

/** One filter of the strip, one choice at a time, "" for none: a button that says what it narrows by, a list with a
 *  search when it is long, a cross that takes it off. */
export function Choice({ label, all, value, options, onChange }: { label: string; /** What no choice reads: "Every month". */ all: string; value: string; options: ChoiceOption[]; onChange: (value: string) => void }) {
  return <Combobox look="filter" steady label={label} all={all} value={value || null} options={options} onChange={(v) => onChange(v ?? "")} />;
}

/** One filter of the strip that takes several choices together. */
export function Choices({ label, value, options, onChange }: { label: string; value: string[]; options: ChoiceOption[]; onChange: (value: string[]) => void }) {
  return <MultiSelect steady label={label} value={value} options={options} onChange={onChange} />;
}

/** Several choices kept in one word of the address; `known` = the choices there are. */
export function useChoices(key: string, known: Iterable<string>): [string[], (value: string[]) => void] {
  const [raw, set] = useAddress(key);
  return [choicesOf(raw, new Set(known)), (v) => set(choicesWord(v))];
}

/** The BoMs that narrow a list of orders, the first filter after the line and the shift (Beda reads the BoM before the
 *  order). They go along between the views of Orders, so one with no row here still narrows and is still named: a list
 *  that left it out by itself would show orders nobody asked for. */
export function useBoms(rows: readonly { bom: string }[]) {
  const [raw, set] = useAddress("boms"), found = useMemo(() => bomChoices(rows), [rows]);
  const boms = useMemo(() => choicesOf(raw, new Set([...found.map((c) => c.value), ...raw.split(",").filter(Boolean)])), [raw, found]);
  const options = [...found, ...boms.filter((b) => !found.some((c) => c.value === b)).map((b) => ({ value: b, label: b, count: 0 }))];
  return { boms, holds: (r: { bom: string }) => !boms.length || boms.includes(r.bom), clear: () => set(""), pick: <Choices label="BoM" value={boms} options={options} onChange={(v) => set(choicesWord(v))} /> };
}
