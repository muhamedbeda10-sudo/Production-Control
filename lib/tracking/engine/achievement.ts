// Achievement of an MO component: the average of its making stages, each capped at the need (D115, D221; H5 S2).
import { eq, isNum, lc, str } from "./values";
import type { Routing } from "../../domain/rules/routing";
import type { OrderStage, Order } from "./types";

export interface AchievementOfDeps {
  ACH_STAGES: string[];
  calcByKey: Record<string, OrderStage[]>;
  routing: Routing;
}

export function achievementOf(ctx: AchievementOfDeps) {
  const { ACH_STAGES, calcByKey, routing } = ctx;

  function compAch(o: Order) {
    const parts: Record<string, { t: number; n: number }> = {};
    (calcByKey[lc(o.key)] || []).forEach(function (c) {
      if (!isNum(c.unitsDayEnd)) return;
      let at = -1; for (let i = 0; i < ACH_STAGES.length; i++) if (eq(c.stage, ACH_STAGES[i])) at = i;
      if (at < 0) return;
      if (o.tab === 'TX') {
        const fin = routing.finishOf('TX', c.part);
        if (!fin || at === 1 || at > ACH_STAGES.indexOf(fin)) return; // no making stage / bending = cutting / past its end
      }
      const k = lc(str(c.part)), p = parts[k] || (parts[k] = { t: 0, n: 0 });
      p.t += Math.min(1, c.unitsDayEnd / o.plannedQty); p.n++;
    });
    let t = 0, n = 0;
    for (const k in parts) { t += parts[k].t / parts[k].n; n++; }
    return n ? t / n : Math.min(1, o.done / o.plannedQty);
  }
  return { compAch };
}
