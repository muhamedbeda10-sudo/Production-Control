# EXPERIMENT (issue: OR-Tools CP-SAT for the weekly cutting plan). Not used by the app or the build: it reads the
# scheduler's own sets (scheduler.make_sets: complete sets, TN + TC of a unit joined, CB on its own days) and decides
# their days with Google OR-Tools CP-SAT instead of a fixed order + local search. Needs `pip install ortools`.
#
# Hard rules (the same as every plan method, D074 / D075 / D079): at most per_day_units of each assembly per day;
# a set is placed whole (so TN + TC of a unit stay on one day); every set once.
# Optional machine rules (machines=True, Plant setup figures of 02_Machines): Bodor minutes per day <= 2 lasers x
# hours_per_day (issued sheets x minutes per sheet by thickness, sheet_cut_times.csv, scaled by sheet area), and the fin
# machine: the fins of the tanks cut on day d are made on day d-1 (D027), at most one fin-machine day per day
# (25 / 30 / 37 fin sets a day by kVA, fin_capacity.csv, D030); the first day's fins are the late ones (D027).
#
# Objective, in three stages (each stage keeps the stage before at its best value):
#   1 delivery  = sum over assembly units of L + 0.1 L^2 (L = working days late against oven day - 4), the scheduler's own
#                 measure (oldest balances therefore first)
#   2 complete  = complete units by the end of every day of the week (earlier = more), minus the assemblies cut this week
#                 whose unit is not complete by the week end (parts that wait for a missing partner downstream)
#   3 sheets    = sheets to issue per day + material + thk + size (ceil of the load) + 0.5 per block (one more program),
#                 the scheduler's sheet measure with whole sheets
import collections, csv, math, os, time

from ortools.sat.python import cp_model

import scheduler as S

SCALE = 1000           # sheet loads in thousandths of a sheet
FIN_SCALE = 27750      # lcm(25, 30, 37): one fin-machine day


def machine_figures(planner_dir):
    """Plant setup defaults of 02_Machines: Bodor minutes a day (2 lasers x hours_per_day), minutes per sheet by thk
    (1220 x 2440), fin sets a day by kVA band."""
    M = os.path.join(planner_dir, '02_Machines')
    with open(os.path.join(M, 'machines.csv'), encoding='utf-8-sig') as f:
        rows = {r['machine_id']: r for r in csv.DictReader(f)}
    bodor_min = sum(float(rows[m]['hours_per_day']) * 60 for m in ('BOD1', 'BOD2'))
    with open(os.path.join(M, 'sheet_cut_times.csv'), encoding='utf-8-sig') as f:
        cut = sorted((float(r['thk_mm']), float(r['min_per_sheet_1220x2440'])) for r in csv.DictReader(f))
    with open(os.path.join(M, 'fin_capacity.csv'), encoding='utf-8-sig') as f:
        fin = [(float(r['kva_min']), float(r['kva_max_excl'] or 1e9), int(r['units_per_day'])) for r in csv.DictReader(f)]
    return dict(bodor_min=bodor_min, cut=cut, fin=fin)


def block_minutes(block, cut):
    """minutes of one sheet of a block 'material|thk|WxH': the nearest thickness of sheet_cut_times, scaled by area."""
    _, thk, size = block.split('|')
    t = float(thk); w, h = (float(x) for x in size.lower().split('x'))
    m = min(cut, key=lambda c: (abs(c[0] - t), -c[0]))[1]
    return m * (w * h) / (1220 * 2440)


def fin_rate(kva, fin):
    return next((u for lo, hi, u in fin if lo <= kva < hi), 30)


def solve(P, models, machines=None, time_limit=30.0, workers=8, log=print, delivery_tol=0.02, hint=None):
    """P = scheduler.Problem (method None). models = {model: dict(kva, fins)}. delivery_tol: how much the delivery measure
    may give up (share of its best) for complete units; hint = another plan's days (a start, e.g. by_model's).
    -> dict(days=[[set idx]], stats)."""
    t0 = time.time()
    n = len(P.S)
    groups = collections.defaultdict(list)
    for s in range(n): groups[S._kind(P.S[s])].append(s)
    G = list(groups.values())
    tot = {a: sum(1 for s in range(n) if a in P.SA[s]) for a in S.ASSY}
    D = max(math.ceil(tot[a] / max(1, P.U[a])) for a in S.ASSY) + 3
    if P.week_end: D = max(D, sum(1 for d in P.dates if d <= P.week_end) + 1)
    W = [d for d in range(D) if not P.week_end or P.dates[d] <= P.week_end]          # the week's days
    m = cp_model.CpModel()
    y = [[m.NewIntVar(0, len(g), f'y{i}_{d}') for d in range(D)] for i, g in enumerate(G)]
    for i, g in enumerate(G): m.Add(sum(y[i]) == len(g))
    for d in range(D):
        U = P.day_units(d)
        for a in S.ASSY:
            m.Add(sum(y[i][d] for i, g in enumerate(G) if a in P.SA[g[0]]) <= U[a])
    # 1 delivery
    late = []
    for i, g in enumerate(G):
        for d in range(D):
            c = sum(L + 0.1 * L * L for L in (S.late_days(due, P.dates[d]) for due in P.S[g[0]]['due'].values()))
            if c: late.append(int(round(c * 10)) * y[i][d])
    delivery = sum(late)
    # sheets: integer sheets to issue per day + block, a block opened = one more program
    blocks = sorted({b for v in P.V for b in v})
    sh, op, mins = [], [], collections.defaultdict(list)
    for d in range(D):
        for b in blocks:
            terms = [int(round(P.V[g[0]].get(b, 0) * SCALE)) * y[i][d] for i, g in enumerate(G) if P.V[g[0]].get(b, 0) > 0]
            if not terms: continue
            load = sum(terms); ub = math.ceil(sum(P.V[g[0]].get(b, 0) * len(g) for g in G)) + 1
            s = m.NewIntVar(0, ub, f's{d}_{b}'); o = m.NewBoolVar(f'o{d}_{b}')
            m.Add(s * SCALE >= load); m.Add(s <= ub * o)
            sh.append(s); op.append(o)
            if machines: mins[d].append((s, block_minutes(b, machines['cut'])))
    sheets2 = 2 * sum(sh) + sum(op)
    if machines:
        cap = int(machines['bodor_min'] * 10)
        for d, terms in mins.items():
            m.Add(sum(int(round(x * 10)) * s for s, x in terms) <= cap)
        for d in range(1, D):           # the fins of day d's tanks are made on day d-1
            terms = []
            for i, g in enumerate(G):
                md = models.get(P.S[g[0]]['model']) or {}
                if 'TN' in P.SA[g[0]] and md.get('fins', True):
                    terms.append(FIN_SCALE // fin_rate(md.get('kva') or 0, machines['fin']) * y[i][d])
            if terms: m.Add(sum(terms) <= FIN_SCALE)
    # complete units per line by the end of each day of the week
    line = lambda x: (x['model'], x['so'], x.get('mo'))
    need = collections.defaultdict(lambda: collections.Counter())
    gl = collections.defaultdict(list)
    for i, g in enumerate(G):
        x = P.S[g[0]]; gl[line(x)].append(i)
        for a in P.SA[g[0]]: need[line(x)][a] += len(g)
    terms = []
    for ln, idx in gl.items():
        N = max(need[ln].values())
        for d in W:                      # at the end of day d: assemblies in complete units count +1, waiting ones -1
            C = m.NewIntVar(0, N, '')
            for a, na in need[ln].items():
                cum = sum(y[i][e] for i in idx if a in P.SA[G[i][0]] for e in range(d + 1))
                full = m.NewBoolVar('')
                m.Add(cum >= na).OnlyEnforceIf(full)
                m.Add(C <= cum + N * full)
                mm = m.NewIntVar(0, na, ''); m.Add(mm <= C)
                terms.append(2 * mm - cum)
    complete = sum(terms)
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = workers
    solver.parameters.random_seed = 1
    stages = []

    def stage(name, expr, sense):
        (m.Minimize if sense == 'min' else m.Maximize)(expr)
        solver.parameters.max_time_in_seconds = time_limit
        t = time.time(); st = solver.Solve(m)
        if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE): raise RuntimeError(f'CP-SAT {name}: {solver.StatusName(st)}')
        v = solver.Value(expr)
        stages.append(dict(stage=name, status=solver.StatusName(st), value=v, bound=solver.BestObjectiveBound(),
                           seconds=round(time.time() - t, 1)))
        log(f'  CP-SAT {name}: {solver.StatusName(st)} value {v} bound {solver.BestObjectiveBound():.0f} ({time.time() - t:.1f} s)')
        m.ClearHints()
        for row in y:
            for v_ in row: m.AddHint(v_, solver.Value(v_))
        return v

    if hint:
        at = {s_: d for d, ss in enumerate(hint) for s_ in ss}
        for i, g in enumerate(G):
            for d in range(D): m.AddHint(y[i][d], sum(1 for s_ in g if at.get(s_) == d))
    v1 = stage('delivery', delivery, 'min'); m.Add(delivery <= int(v1 * (1 + delivery_tol)))
    v2 = stage('complete units', complete, 'max'); m.Add(complete >= v2)
    stage('sheets', sheets2, 'min')
    days = [[] for _ in range(D)]
    for i, g in enumerate(G):
        k = 0
        for d in range(D):
            for _ in range(solver.Value(y[i][d])): days[d].append(g[k]); k += 1
    while days and not days[-1]: days.pop()
    return dict(days=days, stages=stages, seconds=round(time.time() - t0, 1), groups=len(G), horizon_days=D)
