# ADR 0067 plan method fit_nesting (Beda 12-12, #516): a plan made for the operator's nesting. It is by_model's plan,
# with every rule of it, and then one step (fit_days):
#   1 sheets a day     the days are filled again in that plan's order: a day takes a set while each of its assemblies is
#                      under the day's units (D074) AND the day's net sheets (the rates) stay within sheets_per_day. A set
#                      that does not fit waits and the sets behind it fill the day, as the units fill does. A day with no
#                      sheets yet takes any set, so a unit bigger than a day is still cut. On every day the sets by_model
#                      had put by then whose latest day has come go first, so the limit moves the ones with room.
#   2 over the units   a day still under its sheets takes more, over the day's units on purpose (`over` per day and
#                      assembly): first the sets due that day which the units left out, then whole LATER units, a BoM
#                      (model + its assemblies) at a time, so no BoM is cut on more days than it was: a) the rest of the
#                      BoMs the day already cuts (the same programs run longer), b) whole BoMs that fit, the one with the
#                      largest share of itself going into the day's open sheets first (ceil - net per block, the
#                      scheduler's own measure; ties in the plan's order), c) one part of the next BoM in the plan's
#                      order. The batch size K of D211 plays no part: a preview (no batch study) and the build must give
#                      the same plan.
# Per day two figures, not the same thing: `ahead` = the units cut on an earlier day than by_model put them (what the
# departments after cutting get early), `over` = the units over the day's units (what the release check and the capacity
# view allow the day).
# Delivery first: nothing is later than by_model put it except what the sheets limit moved (counted and listed); a unit
# brought forward only gets earlier. A day whose units were typed for its date (a holiday, a what-if) takes nothing
# over them: that day's units are the planner's own word. Sets with no laser sheets are never taken over the units (the
# limit is the lasers'). Deterministic: fixed order, no clock, no randomness.
# This module is also read by the app (core/runner.py) for the parameters, so it imports the scheduler only inside
# fit_days / check.
from collections import defaultdict

NAME = 'fit_nesting'
SHEETS_PER_DAY = 90        # Beda 12-12: about 90 sheets a day are really cut on the two lasers
CHANGE_MIN = 15            # Beda 12-12: "قول 15" minutes to change a program (information: programs x minutes per day)
LIMITS = dict(sheets_per_day=(1, 500), change_min=(0, 120))
LOW_USE_PCT = 60.0         # a day whose expected sheets are used under this would nest badly
OVER_LIMIT = 1.10          # ... or whose expected whole sheets pass the limit by more than a tenth
EPS = 1e-9


def params(v):
    """sched_params 'fit' -> dict(sheets_per_day, change_min), the defaults for what is not given. ValueError when a
    value is not a number in its range (sheets a day: a whole number)."""
    v = dict(v or {})
    bad = [k for k in v if k not in LIMITS]
    if bad: raise ValueError(f'fit: unknown setting {bad} (use {list(LIMITS)})')
    out = {}
    for k, dflt in (('sheets_per_day', SHEETS_PER_DAY), ('change_min', CHANGE_MIN)):
        lo, hi = LIMITS[k]; x = v.get(k)
        if x in (None, ''): out[k] = dflt; continue
        try: x = float(x)
        except (TypeError, ValueError): x = float('nan')
        if not lo <= x <= hi or (k == 'sheets_per_day' and not x.is_integer()):
            raise ValueError(f"fit {k}: a {'whole ' if k == 'sheets_per_day' else ''}number from {lo} to {hi}, got {v.get(k)!r}")
        out[k] = int(x) if x.is_integer() else x
    return out


def _waste(load, ceil2):
    """the empty part of the last sheet of every block of a day (the scheduler's sheets measure, without the block weight)"""
    return sum(ceil2(x) - x for x in load.values() if x > 0.004)


def fit_days(P, days, fit):
    """P = the Problem of by_model's plan `days`; fit = params().
    -> (days, report dict(sheets_per_day, change_min, days [per day: sheets, ahead {assy: units}, over {assy: units}],
    ahead_units {assy}, ahead_sets, over_units {assy}, later_sets, later [{model, so, mo, assy, units, was, now}]))."""
    import scheduler as S
    cap = float(fit['sheets_per_day']); ceil2 = S.ceil2
    net = [sum(v.values()) for v in P.V]
    kind = lambda s: (P.S[s]['model'], P.SA[s])
    was = {s: d for d, ss in enumerate(days) for s in ss}
    # due on day d: by_model had the set by then and its latest day has come (it is late already, or d is its last day)
    due = lambda s, d: was[s] <= d and (s in P.late_set or P.LF[s] <= d)
    rem = [s for ss in days for s in ss]                                 # the plan's own order
    out, rows, d = [], [], 0
    while rem:
        if d >= P.max_days: raise RuntimeError(f'{len(rem)} sets could not be placed in {P.max_days} days (sheets a day {cap:g})')
        rem.sort(key=lambda s: not due(s, d))                            # stable: the due sets first, so the limit moves the ones with room
        U = P.day_units(d); cnt = dict.fromkeys(S.ASSY, 0); tot = 0.0; cur, keep = [], []; load = defaultdict(float)

        def take(s):
            nonlocal tot
            cur.append(s); tot += net[s]
            for a in P.SA[s]: cnt[a] += 1
            for b, x in P.V[s].items(): load[b] += x

        room = lambda s, t: t <= EPS or t + net[s] <= cap + EPS
        for s in rem:                                                    # 1 the plan's order: the day's units and sheets
            if P.allowed(s, d) and all(cnt[a] < U[a] for a in P.SA[s]) and room(s, tot): take(s)
            else: keep.append(s)
        if any(U.values()) and P.dates[d] not in P.cap:                  # 2 over the units, onto a day under its sheets
            fwd = lambda s: net[s] > EPS and P.allowed(s, d) and tot + net[s] <= cap + EPS
            mine = {kind(s) for s in cur}; rest = []
            for s in keep:                                               # the sets due today, then a) the rest of the BoMs of the day
                if (due(s, d) or kind(s) in mine) and fwd(s): take(s)
                else: rest.append(s)
            keep = rest
            G = {}                                                       # the BoMs left, in the plan's order
            for s in keep: G.setdefault(kind(s), []).append(s)
            ng = {k: sum(net[s] for s in ss) for k, ss in G.items()}
            whole = [k for k, ss in G.items() if ng[k] > EPS and all(P.allowed(s, d) for s in ss)]
            gone = set()
            while True:                                                  # b) whole BoMs, the best fill of the open sheets first
                whole = [k for k in whole if tot + ng[k] <= cap + EPS]   # the day only fills: a BoM too big now stays too big
                w0 = _waste(load, ceil2); best = None
                for k in whole:
                    L = dict(load)
                    for s in G[k]:
                        for b, x in P.V[s].items(): L[b] = L.get(b, 0.0) + x
                    g = (w0 - _waste(L, ceil2)) / ng[k]
                    if best is None or g > best[0] + EPS: best = (g, k)
                if best is None: break
                whole.remove(best[1])
                for s in G.pop(best[1]): take(s); gone.add(s)
            for ss in G.values():                                        # c) one part of the next BoM in the plan's order
                n = 0; t = tot
                for s in ss:
                    if net[s] <= EPS or not P.allowed(s, d) or t + net[s] > cap + EPS: break
                    t += net[s]; n += 1
                if n:
                    for s in ss[:n]: take(s); gone.add(s)
                    break
            keep = [s for s in keep if s not in gone]
        early = [s for s in cur if was[s] > d]
        ahead = {a: sum(1 for s in early if a in P.SA[s]) for a in S.ASSY}
        rows.append(dict(sheets=round(tot, 2), ahead={a: n for a, n in ahead.items() if n}, ahead_sets=len(early),
                         over={a: cnt[a] - U[a] for a in S.ASSY if cnt[a] > U[a]}))
        out.append(cur); rem = keep; d += 1
    while out and not out[-1]: out.pop(); rows.pop()
    now = {s: d for d, ss in enumerate(out) for s in ss}
    later = defaultdict(int)
    for s in sorted(now, key=lambda s: (now[s], s)):
        if now[s] > was[s]:
            x = P.S[s]; later[(x['model'], x['so'], x.get('mo') or '-', '+'.join(P.SA[s]), was[s], now[s])] += 1
    rep = dict(sheets_per_day=fit['sheets_per_day'], change_min=fit['change_min'], days=rows,
               ahead_units={a: sum(r['ahead'].get(a, 0) for r in rows) for a in S.ASSY}, ahead_sets=sum(r['ahead_sets'] for r in rows),
               over_units={a: sum(r['over'].get(a, 0) for r in rows) for a in S.ASSY},
               later_sets=sum(later.values()), days_before=len(days), days_after=len(out),
               later=[dict(model=m, so=so, mo=mo, assy=a, units=n, was=S.label(P.dates[w]), now=S.label(P.dates[t]))
                      for (m, so, mo, a, w, t), n in later.items()])
    return out, rep


def check(P, days, rep):
    """the method's hard rules on its final days: the units of an assembly a day, less the day's `over` units, within the
    day's units; a day's net sheets within the limit unless one set alone makes them; no set on a day it is not
    allowed on (shortage, laser down); a day with typed units takes nothing over them. Raises AssertionError."""
    import scheduler as S
    cap = float(rep['sheets_per_day'])
    for d, ss in enumerate(days):
        U = P.day_units(d); r = rep['days'][d]
        for a in S.ASSY:
            n = sum(1 for s in ss if a in P.SA[s]) - r['over'].get(a, 0)
            if n > U[a]: raise AssertionError(f'day {d}: {a} {n} units > limit {U[a]} (the units over it on purpose not counted)')
        if r['over'] and P.dates[d] in P.cap: raise AssertionError(f'day {d}: units over the limit on a day with typed units')
        loaded = [s for s in ss if sum(P.V[s].values()) > EPS]
        if r['sheets'] > cap + 0.01 and len(loaded) > 1: raise AssertionError(f"day {d}: {r['sheets']} sheets > limit {cap:g}")
        bad = [s for s in ss if not P.allowed(s, d)]
        if bad: raise AssertionError(f'day {d}: {len(bad)} sets on a day they are not allowed on')


def into_report(rep, frep):
    """the scheduler's report of a fit_nesting plan: the method's name, its own block (`fit`) and each day's units cut
    ahead and units over the day's units"""
    rep['kpis']['plan_method'] = NAME
    for x, r in zip(rep['per_day'], frep['days']): x['ahead'] = r['ahead']; x['over'] = r['over']
    rep['fit'] = frep
    return rep


def day_check(report, preview=None):
    """The plan as the operator will meet it: schedule_report.json of a fit_nesting plan + its rough nesting preview
    (nest_preview.json; None = not made) -> dict(sheets_per_day, change_min, ahead_units, later_sets, later,
    days [dict(day, date, sheets (net, the rule's), ahead {assy: units}, over {assy: units}, expected {sheets, use_pct,
    programs, change_h} or None, flags [low_use | over_limit])], warnings [a sentence per flagged day]). The expected figures are the
    preview's own (whole sheets, programs); nothing is nested again. A day of the plan the build did not make has no
    expected figures and no flag."""
    fit = report['fit']; lim = fit['sheets_per_day']; cm = float(fit['change_min'])
    exp = {}
    for b in (preview or {}).get('blocks') or []:
        e = exp.setdefault(b['day'], dict(sheets=0, programs=0, used=0.0, area=0.0))
        e['sheets'] += b['sheets']; e['programs'] += b['programs']
    for sh in (preview or {}).get('sheets') or []:
        w, h = (float(x) for x in str(sh['size']).split('x')); e = exp.get(sh['day'])
        if e is not None: e['area'] += w * h; e['used'] += w * h * float(sh['util']) / 100.0
    days, warn = [], []
    for x, r in zip(report['per_day'], fit['days']):
        e = exp.get(x['day']); flags = []; ex = None
        if e and e['sheets']:
            use = round(100.0 * e['used'] / e['area'], 1) if e['area'] else None
            ex = dict(sheets=e['sheets'], use_pct=use, programs=e['programs'], change_h=round(e['programs'] * cm / 60.0, 1))
            if use is not None and use < LOW_USE_PCT:
                flags.append('low_use'); warn.append(f"{x['day']}: the expected sheets are used {use:g}% (under {LOW_USE_PCT:g}%)")
            if e['sheets'] > lim * OVER_LIMIT + EPS:
                flags.append('over_limit'); warn.append(f"{x['day']}: {e['sheets']} expected sheets, more than a tenth over the {lim} a day")
        days.append(dict(day=x['day'], date=x['date'], sheets=r['sheets'], ahead=r['ahead'], over=r['over'], expected=ex, flags=flags))
    return dict(sheets_per_day=lim, change_min=fit['change_min'], ahead_units=fit['ahead_units'],
                later_sets=fit['later_sets'], later=fit['later'], days_before=fit['days_before'], days_after=fit['days_after'],
                days=days, warnings=warn)
