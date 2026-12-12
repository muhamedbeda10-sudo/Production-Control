# EXPERIMENT: week 50 plan, three ways, measured with one ruler.
#   by_model  = the planner's default plan method (scheduler.solve, plan_method by_model)
#   cpsat     = cpsat_plan.solve on the same sets (30 a day only), and cpsat+mc with the machine rules too
#   v2 hand   = the hand-built plan /week50-plan/v2 (Data_Units of its workbook)
# Same demand for all: the WEEK-50 sheet less what was already cut (the v2 deductions file, column "in the plan"; the cut
# units come off a line's earliest days, as v2 did). Same rates: sheets per unit per block from plan.py (rates pass).
# Usage: python w50_compare.py <work folder with inputs.pkl from the rates pass> <week50-plan folder> <out.json>
import collections, csv, datetime as dt, json, math, os, pickle, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
PLANNER = os.path.normpath(os.path.join(HERE, '..', '..', '..'))
sys.path.insert(0, os.path.join(PLANNER, '97_App', 'engine', 'scheduler')); sys.path.insert(0, HERE)
import openpyxl
import scheduler as S
import cpsat_plan as CP


def deduct(orders, path):
    """the v2 demand: per MO + assembly keep the units 'in the plan', the cut ones off the earliest orders"""
    wb = openpyxl.load_workbook(path, read_only=True)
    keep = {(str(r[0]), r[1]): int(r[3]) for r in wb['الوحدات'].iter_rows(min_row=2, values_only=True) if r[0]}
    by = collections.defaultdict(list)
    for o in orders:
        for a in o['open']: by[(o['mo'].replace('PF01/MO/', ''), a)].append(o)
    for (mo, a), os_ in by.items():
        if (mo, a) not in keep: continue
        cut = sum(o['open'][a] for o in os_) - keep[(mo, a)]
        for o in sorted(os_, key=lambda o: (o['due_given'] or dt.date.max)):
            k = min(cut, o['open'][a]); o['open'][a] -= k; cut -= k
    out = []
    for o in orders:
        o['open'] = {a: n for a, n in o['open'].items() if n > 0}
        if o['open']: out.append(o)
    return out


def v2_sched(path, year=2026):
    wb = openpyxl.load_workbook(path, read_only=True)
    out = []
    for r in wb['Data_Units'].iter_rows(min_row=2, values_only=True):
        if not r[0]: continue
        d = dt.datetime.strptime(f'{r[0][:6]} {year}', '%d-%b %Y').date()
        out.append(dict(date=d, model=r[1], mo=r[3], assy=r[4], units=int(r[5])))
    return out


def sched_rows(rep):
    return [dict(date=dt.date.fromisoformat(x['date']), model=u['model'], mo=u['mo'], assy=u['assy'], units=u['units'])
            for x in rep['per_day'] for u in rep['sched'][x['day']]]


def evaluate(rows, orders, rate, week_end, models, mach, after_week):
    """one ruler for every plan. rows = [{date, model, mo, assy, units}]."""
    dues = collections.defaultdict(list); kind = {}
    for o in orders:
        for a, n in o['open'].items():
            dues[(o['model'], o['mo'], a)] += [o['due_given']] * n
    for k in dues: dues[k].sort(key=lambda x: x or dt.date.max)
    cut = collections.defaultdict(list)
    for r in sorted(rows, key=lambda r: r['date']):
        cut[(r['model'], r['mo'], r['assy'])] += [r['date']] * r['units']
    extra = sum(max(0, len(cut[k]) - len(dues.get(k, []))) for k in cut)
    week = sorted({r['date'] for r in rows if r['date'] <= week_end})
    # delivery: unit i of a line + assembly takes the i-th earliest due; a unit not cut this week counts as cut the
    # first working day after the week (a lower bound of its lateness)
    dl = late_u = on_time = over = over_old = 0
    for k, ds in dues.items():
        cs = [c for c in cut.get(k, []) if c <= week_end]
        for i, due in enumerate(ds):
            day = cs[i] if i < len(cs) else after_week
            if i >= len(cs):
                over += 1; over_old += due is not None and due < dt.date(2026, 12, 8)
            L = S.late_days(due, day); dl += L + 0.1 * L * L
            if i < len(cs): late_u += L > 0; on_time += L == 0
    # complete units of a line by the end of each day (unit k needs every assembly with >= k units on the line)
    need = collections.defaultdict(dict)
    for (m, mo, a), ds in dues.items(): need[(m, mo)][a] = len(ds)
    comp_day = collections.Counter(); orphan = 0; spans = []
    for ln, n in need.items():
        N = max(n.values()); done = 0
        first = {a: sorted(c for c in cut.get(ln + (a,), []) if c <= week_end) for a in n}
        for k in range(1, N + 1):
            req = [a for a in n if n[a] >= k]
            if all(len(first[a]) >= k for a in req):
                days_k = [first[a][k - 1] for a in req]
                comp_day[max(days_k)] += 1; done = k
                spans.append(sum(1 for d in week if min(days_k) < d <= max(days_k)))
        orphan += sum(max(0, len(first[a]) - min(done, n[a])) for a in n)
    # sheets per day + block (ceil of the load), Bodor minutes, fin machine
    load = collections.defaultdict(float); units_day = collections.defaultdict(collections.Counter)
    tn_day = collections.defaultdict(float)
    for r in rows:
        if r['date'] > week_end: continue
        units_day[r['date']][r['assy']] += r['units']
        for b, x in rate.get((r['model'], r['assy']), {}).items(): load[(r['date'], b)] += x * r['units']
        md = models.get(r['model']) or {}
        if r['assy'] == 'TN' and md.get('fins', True): tn_day[r['date']] += r['units'] / CP.fin_rate(md.get('kva') or 0, mach['fin'])
    issued = sum(S.ceil2(x) for x in load.values() if x > 0.004); net = sum(load.values())
    mins = collections.Counter()
    for (d, b), x in load.items():
        if x > 0.004: mins[d] += S.ceil2(x) * CP.block_minutes(b, mach['cut'])
    fin_over = sum(1 for i, d in enumerate(week[1:], 1) if tn_day[d] > 1.0001)   # fins of day d made on day d-1
    over30 = sum(1 for d in week for a, u in units_day[d].items() if u > 30)
    tntc = 0
    lines_day = collections.defaultdict(collections.Counter)
    for r in rows:
        if r['assy'] in ('TN', 'TC') and r['date'] <= week_end: lines_day[(r['model'], r['mo'], r['date'])][r['assy']] += r['units']
    paired = collections.Counter(); cutn = collections.defaultdict(collections.Counter)
    for (m, mo, d), c in lines_day.items():
        paired[(m, mo)] += min(c['TN'], c['TC']); cutn[(m, mo)]['TN'] += c['TN']; cutn[(m, mo)]['TC'] += c['TC']
    for ln, c in cutn.items():         # a TN and a TC of the line cut this week but not on one day
        tntc += min(c['TN'], c['TC']) - paired[ln]
    cum = 0; per_day = []
    for d in week:
        cum += comp_day[d]
        per_day.append(dict(date=str(d), complete=comp_day[d], **{a: units_day[d][a] for a in S.ASSY},
                            issued=sum(S.ceil2(x) for (dd, b), x in load.items() if dd == d and x > 0.004),
                            bodor_h=round(mins[d] / 60, 1), fin_days=round(tn_day[d], 2)))
    nc = sum(comp_day[d] for d in week)
    return dict(
        complete_units=nc, complete_avg_day=round(sum((week.index(d) + 1) * c for d, c in comp_day.items() if d in week) / max(1, nc), 2),
        orphan_assemblies=orphan, units_with_wait=sum(1 for s in spans if s), wait_days=sum(spans),
        cut_in_week={a: sum(units_day[d][a] for d in week) for a in S.ASSY},
        late_units_cut=late_u, on_time_units_cut=on_time, not_cut_this_week=over, not_cut_old_backlog=over_old,
        delivery_cost=round(dl, 1), sheets_issued=issued, sheets_net=round(net, 2), use_pct=round(100 * net / max(1, issued), 1),
        sheets_per_complete_unit=round(issued / max(1, nc), 2), blocks=sum(1 for x in load.values() if x > 0.004),
        bodor_h_max=round(max(mins.values() or [0]) / 60, 1), bodor_days_over=sum(1 for v in mins.values() if v > mach['bodor_min'] + 1e-6),
        fin_days_over=fin_over, over_30=over30, tn_tc_split=tntc, units_beyond_demand=extra, per_day=per_day)


def main():
    work, w50, out = sys.argv[1:4]
    I = pickle.load(open(os.path.join(work, 'inputs.pkl'), 'rb'))
    orders = deduct([dict(o, open=dict(o['open'])) for o in I['orders']], os.path.join(w50, 'v2', 'W50_deductions_v2.xlsx'))
    rate, start = I['rate'], I['start']
    week_end = max(dt.date.fromisoformat(x) for x in I['wp']['oven_days'])
    after = S.work_days_from(week_end + dt.timedelta(days=1), 1)[0]
    with open(os.path.join(PLANNER, '10_TX_Library', 'tx_models.csv'), encoding='utf-8-sig') as f:
        models = {r['model_id']: dict(kva=float(r['kva'] or 0), fins=r['has_fins'] != 'No') for r in csv.DictReader(f)}
    mach = CP.machine_figures(PLANNER)
    U = S.per_day_units_of(None)
    res = {}
    log = lambda *a: print(*a, flush=True)
    for meth in ('by_model', 'complete_sets', 'least_scrap'):
        t = time.time()
        rep = S.solve([dict(o) for o in orders], {}, rate, start, S.weights_of({'plan_method': meth}), log=lambda *a: None,
                      per_day_units=U, week_end=week_end, plan_method=meth, workers=1)
        res[meth] = dict(seconds=round(time.time() - t, 1), **evaluate(sched_rows(rep), orders, rate, week_end, models, mach, after))
        log(meth, res[meth]['seconds'], 's')
    sets = S.make_sets(orders, {}, (), 4, True)
    P = S.Problem(sets, S.set_vectors(sets, rate), start, (1, 1, 1), per_day_units=U, week_end=week_end)
    PB = S.Problem(sets, P.V, start, (1, 1, 1), per_day_units=U, week_end=week_end, method='by_model')
    hint = PB.fill(PB.method_order())          # by_model's own plan of the same sets: CP-SAT's start
    for name, mc in (('cpsat', None), ('cpsat+machines', mach)):
        r = CP.solve(P, models, mc, time_limit=float(os.environ.get('CP_SECONDS', '30')), workers=4, log=log,
                     delivery_tol=float(os.environ.get('CP_TOL', '0.02')), hint=hint)
        S.hard_checks(P, r['days'])
        rep = S.report(P, r['days'], orders, P.objectives(r['days']), lambda m, s: '-')
        res[name] = dict(seconds=r['seconds'], stages=r['stages'], **evaluate(sched_rows(rep), orders, rate, week_end, models, mach, after))
    t = time.time()
    res['v2 hand'] = dict(seconds=None, **evaluate(v2_sched(os.path.join(w50, 'v2', 'W50_Cutting_Plan_v2_no_nesting.xlsx')),
                                                   orders, rate, week_end, models, mach, after))
    res['_demand'] = {a: sum(o['open'].get(a, 0) for o in orders) for a in S.ASSY}
    json.dump(res, open(out, 'w', encoding='utf-8'), indent=1, default=str)
    keys = ['cut_in_week', 'complete_units', 'complete_avg_day', 'orphan_assemblies', 'units_with_wait', 'late_units_cut', 'not_cut_this_week',
            'not_cut_old_backlog', 'delivery_cost', 'sheets_issued', 'use_pct', 'sheets_per_complete_unit', 'blocks', 'bodor_h_max',
            'bodor_days_over', 'fin_days_over', 'over_30', 'tn_tc_split', 'units_beyond_demand', 'seconds']
    names = [k for k in res if not k.startswith('_')]
    print('demand', res['_demand'])
    print(f"{'':28s}" + ''.join(f'{n:>16s}' for n in names))
    for k in keys: print(f'{k:28s}' + ''.join(f'{str(res[n].get(k)):>16s}' for n in names))


if __name__ == '__main__':
    main()
