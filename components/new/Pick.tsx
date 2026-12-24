"use client";

import { Combobox, Field, Select } from "hadi-next";

/** One choice that narrows a page, "" for all of them: a list, or one found by typing when there are many. */
export function Pick({ label, all, value, options, onChange }: { label: string; /** What no choice shows: "All months". */ all: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  if (options.length <= 12) return <Select aria-label={label} value={value} options={[{ value: "", label: all }, ...options]} onChange={(e) => onChange(e.target.value)} />;
  return <Field label={label} hideLabel><Combobox label={label} placeholder={all} value={value || null} options={options} onChange={(v) => onChange(v ?? "")} /></Field>;
}
