// BOM family grouping — exact port of modShared.BomGroup / GroupKey / BomPrefix.
//
// IMPORTANT nuance (verified against the workbook's own Plan Tracker output):
//   * BomGroup MERGES codes that share base + M-number:
//       12011E13M12, 12011E14M12, 12011E16M12  ->  key "12011|M12"
//     and returns the FIRST such code found in Plan Orders as the representative.
//   * modCut / modWeld / modReport use BomGroup (so they MERGE).
//   * modTracker.ShowPlan groups by the RAW bom and never calls BomGroup, so the
//     Plan Tracker shows those three as THREE separate rows. We replicate both.

/** modShared.GroupKey: base number + M number, e.g. 12011E13M12 -> "12011|M12". */
export function groupKey(bomUpper: string): string {
  const m = /^(.+?)E\d+(M\d+)$/.exec(bomUpper);
  return m ? `${m[1]}|${m[2]}` : bomUpper;
}

