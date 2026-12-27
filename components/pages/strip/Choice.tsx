"use client";

import { Combobox } from "hadi-ui";

export interface ChoiceOption { value: string; label: string; count?: number }

/** One filter of the strip, one choice at a time, "" for none: a button that says what it narrows by, a list with a
 *  search when it is long, a cross that takes it off. */
export function Choice({ label, all, value, options, onChange }: { label: string; /** What no choice reads: "Every month". */ all: string; value: string; options: ChoiceOption[]; onChange: (value: string) => void }) {
  return <Combobox look="filter" steady label={label} all={all} value={value || null} options={options} onChange={(v) => onChange(v ?? "")} />;
}
