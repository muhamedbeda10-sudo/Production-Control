// The questions that stand ready beside each page (ADR 0142): what is asked there most, whole as they stand, in the words
// the person asks in. The trial asks every one of them.

import { lookOf } from "@/lib/domain/panel";
import { PHONE_PATH } from "@/lib/domain/phone";

interface Ready { path: string; /** Words of the address that have to be there: the narrower one stands first. */ when?: Readonly<Record<string, string>>; ask: readonly [string, string, string] }

const PICKED: Ready["ask"] = ["اشرحلي السطور دي", "فيه حاجة غريبة في السطور دي؟", "السطور دي اتحسبت على أنهي أوردرات؟"];

export const READY: readonly Ready[] = [
  { path: PHONE_PATH, ask: ["إيه الجديد في الأوردرات من آخر مرة؟", "إيه المتأخر، ومين أكلمه؟", "ابعتلي إكسيل تقرير الإنتاج"] },
  { path: "/today", when: { view: "machines" }, ask: ["أنهي ماكينة عملت أقل من العادي، وليه؟", "فيه ورق لسه ما وصلش؟", "أنهي قسم أقل من التارجت، وليه؟"] },
  { path: "/today", ask: ["إيه الجديد في الأوردرات من آخر مرة؟", "أبدأ بإيه النهارده؟", "أنهي قسم أقل من التارجت، وليه؟"] },
  { path: "/plans", when: { view: "week" }, ask: ["خطة الأسبوع ماشية إزاي؟", "إيه اللي ناقص عن خطة الأسبوع؟", "أنهي أوردرات في الأسبوع ده مش هتلحق؟"] },
  { path: "/plans", when: { view: "all" }, ask: ["إيه اللي اتضاف على الخطة، وإمتى؟", "إيه اللي اتلغى من الخطة؟", "أنهي خطة قديمة لسه مفتوحة؟"] },
  { path: "/plans", when: { view: "month" }, ask: ["فاضل قد إيه في خطة الشهر؟", "أنهي خط أبعد واحد عن خطته؟", "إيه اللي خلص من الخطة؟"] },
  { path: "/plans", ask: ["الخطة دي واصلة لفين؟", "إيه اللي واقف في الخطة دي، وعلى إيه؟", "إيه اللي لسه ما اتقصش منها؟"] },
  { path: "/orders", when: { view: "delays" }, ask: ["إيه أكتر سبب للتأخير؟", "أنهي أوردرات متأخرة ومن غير سبب؟", "أنهي مواعيد متوقعة عدّت؟"] },
  { path: "/orders", when: { view: "now" }, ask: ["شغالين على إيه دلوقتي؟", "أنهي ماكينة شغالة على أوردر متأخر؟", "الأوردرات دي فاضل فيها إيه؟"] },
  { path: "/orders", when: { view: "finished" }, ask: ["إيه اللي خلص آخر أسبوع؟", "إيه اللي خلص ولسه ما اتسلمش؟", "إيه اللي خلص ولسه ما اتقفلش؟"] },
  { path: "/orders", when: { view: "handover" }, ask: ["إيه اللي خلص ولسه ما اتسلمش؟", "إيه اللي اتسلم آخر أسبوع؟", "أنهي أوردر متأخر وجاهز للتسليم؟"] },
  { path: "/orders", ask: ["إيه المتأخر، ومين أكلمه؟", "إيه اللي هيتأخر قريب؟", "إيه الواقف بقاله كتير؟"] },
  { path: "/trace", ask: ["إيه اللي موقّف الأوردر ده؟", "ناقصه إيه عشان يخلص؟", "هيخلص إمتى، وهيلحق ميعاده؟"] },
  { path: "/records", when: { view: "attendance" }, ask: ["أنهي قسم فيه غياب أكتر؟", "الحضور كام في كل قسم؟", "الحضور أقل من العادي في أنهي قسم؟"] },
  { path: "/records", when: { view: "stops" }, ask: ["أنهي ماكينة وقفت أكتر، وليه؟", "المكن وقف كام ساعة الأسبوع ده؟", "إيه أكتر سبب لوقوف المكن؟"] },
  { path: "/records", ask: ["اليوم ده اتسجل فيه إيه؟", "فيه ورق ناقص؟", "إيه اللي محتاج مراجعة في التسجيل؟"] },
  { path: "/reports/checks", ask: ["إيه أهم حاجة أصلّحها الأول؟", "التقرير جاهز يتبعت؟", "فيه ورق ناقص؟"] },
  { path: "/reports", ask: ["لخّصلي اليوم ده", "ليه الإنتاج أقل من التارجت؟", "إيه الفرق عن اليوم اللي قبله؟"] },
  { path: "/admin/library", when: { table: "targets" }, ask: ["التارجت دلوقتي كام في كل خط؟", "التارجت بيتحسب بيه إيه؟", "أنهي خط أبعد واحد عن التارجت؟"] },
  { path: "/admin/library", ask: ["خريطة الأجزاء بتعمل إيه؟", "أغيّر التارجت منين؟", "أنهي خرايط ناقصة؟"] },
  { path: "/admin", ask: ["الصفحة دي بتعمل إيه؟", "أغيّر التارجت منين؟", "أغيّر مواعيد الورديات منين؟"] },
];

const HOME = READY.find((r) => r.path === "/today" && !r.when)!;

/** The ready questions of a page by its address; the rows picked on it come before all. */
export function readyFor(address: string, picked = 0): readonly string[] {
  if (picked) return PICKED;
  let at: URL;
  try { at = new URL(address, "http://app"); } catch { return HOME.ask; }
  const beside = lookOf(at.search); // what is open beside the page is what is being looked at
  if (beside) at = new URL(beside.href, "http://app");
  const fits = (r: Ready) => (at.pathname === r.path || at.pathname.startsWith(`${r.path}/`)) && Object.entries(r.when ?? {}).every(([k, v]) => at.searchParams.get(k) === v);
  return (READY.find(fits) ?? HOME).ask;
}
