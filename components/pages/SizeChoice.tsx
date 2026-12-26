"use client";

import { SizeDialog, type Sizes } from "hadi-ui";
import { USUAL_SIZES } from "@/lib/domain/userPrefs";

/** The size of the words and the room between the rows, asked from the account's menu; loaded when it is opened. */
export default function SizeChoice({ value, onChange, onClose }: { value: Sizes; onChange: (s: Sizes) => void; onClose: () => void }) {
  return <SizeDialog open onClose={onClose} value={value} usual={USUAL_SIZES} onChange={onChange} />;
}
