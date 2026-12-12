# A laser down in the What-if (#496, ADR 0056). Scenario key laser_down = [{machine: plan code, from: YYYY-MM-DD,
# to: YYYY-MM-DD}] (both days included). On such a date the lasers up are the Bodors the plan uses (active in Plant
# setup, machines.lasers) less the ones down. A plate thickness one of those Bodors cuts (Plant setup range, ADR 0054)
# that no laser up cuts that date is CLOSED that date: a set with a Bodor part of that thickness is not cut that date
# (scheduler.Problem.allowed, beside the material shortage), so it waits for a day a laser can cut it, by the same plan
# method. What the lasers up can cut stays on its day (the day's share leaves the down laser out, plan.py / simulate.py).
# A thickness no active Bodor cuts even with every laser up is not closed: ADR 0054 plans it and flags it, so nothing
# waits for ever. Laser hours never close a day (ADR 0012, D074).
import datetime as dt, importlib.util, json, os

_HERE = os.path.dirname(os.path.abspath(__file__))
_CL = os.path.normpath(os.path.join(_HERE, '..', '..', '..'))


def machines():
    """the build's machines module (plan_build/plan/machines.py, read only), loaded by its path: the scheduler and the
    build live in two folders and read ONE list of lasers and their thickness ranges"""
    f = os.path.join(os.environ.get('ATC_ENGINE') or os.path.join(_CL, '99_Scripts', 'tx'), 'plan_build', 'plan', 'machines.py')
    spec = importlib.util.spec_from_file_location('plan_machines', f); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


def plant(P=None):
    """Plant setup's records as the build gets them (ADR 0033 / 0054): a What-if folder keeps them in sched_params
    (machines), a build in PLAN_MACHINES. None = not known (every Bodor, every thickness)"""
    if P is not None and 'machines' in P:
        ms = P['machines']
    else:
        s = os.environ.get('PLAN_MACHINES', '').strip()
        ms = json.loads(s) if s else None
    return machines()._records(ms) if ms else None


def codes():
    """the plan codes of the lasers, in the build's order (BOD1, BOD2)"""
    MC = machines()
    return [MC.CODE[m] for m in MC.BODORS]


def windows(scenario):
    """scenario laser_down -> [(plan code, from, to)], checked: a laser's plan code, two dates, from <= to"""
    rows = (scenario or {}).get('laser_down') or []
    if not rows: return []
    out, ok = [], codes()
    for i, w in enumerate(rows, 1):
        code = str(w.get('machine') or '').strip().upper()
        if code not in ok: raise SystemExit(f'laser down {i}: machine {w.get("machine")!r} is not a laser plan code ({", ".join(ok)})')
        try:
            a, b = dt.date.fromisoformat(str(w['from'])), dt.date.fromisoformat(str(w['to']))
        except (KeyError, ValueError):
            raise SystemExit(f'laser down {i}: from and to must be dates (YYYY-MM-DD)')
        if b < a: raise SystemExit(f'laser down {i}: {w["to"]} is before {w["from"]}')
        out.append((code, a, b))
    return out


def down_on(wins, date):
    """plan codes down on this date"""
    return frozenset(c for c, a, b in wins if a <= date <= b)


def up_lasers(wins, ms, date):
    """the Bodors (names) that may take work on this date: those the plan uses, less the ones down"""
    MC = machines(); off = down_on(wins, date)
    return [m for m in MC.lasers(ms) if MC.CODE[m] not in off]


def closed(wins, ms, thks, dates):
    """-> {date: frozenset(thickness)} the plate thicknesses no laser up cuts on each of `dates` (only dates with one)
    thks = every laser thickness of the plan"""
    MC = machines(); used = MC.lasers(ms); out = {}
    for d in dates:
        if not down_on(wins, d): continue
        up = up_lasers(wins, ms, d)
        c = frozenset(t for t in thks if any(MC.cuts(m, t, ms) for m in used) and not any(MC.cuts(m, t, ms) for m in up))
        if c: out[d] = c
    return out


def set_thk(L):
    """{(model, assy): frozenset(thickness)} of the Bodor rows of plan.py's rates pass (L.pkl)"""
    B = L[L.machine.astype(str).str.startswith('Bodor') & (L.qty > 0)]
    return {k: frozenset(float(t) for t in g.thk.unique()) for k, g in B.groupby(['model', 'assy'])}


class LaserDown:
    """what the scheduler reads: closed {date: frozenset(thk)} and each (model, assy)'s laser thicknesses"""
    def __init__(self, closed, thk, wins=()):
        self.closed, self.thk, self.wins = closed, thk, list(wins)

    def of_set(self, s):
        """the laser thicknesses of a set (its assemblies together)"""
        out = frozenset()
        for a in s['assy']: out |= self.thk.get((s['model'], a), frozenset())
        return out

    def info(self):
        """for the report: the windows and the thicknesses closed per date"""
        return dict(windows=[dict(machine=c, start=str(a), end=str(b)) for c, a, b in self.wins],
                    closed={str(d): sorted(v) for d, v in sorted(self.closed.items())})


def to_json(x):
    """a LaserDown kept in a work folder (manual plan session), None stays None"""
    return x and dict(windows=[[c, str(a), str(b)] for c, a, b in x.wins], closed={str(d): sorted(v) for d, v in sorted(x.closed.items())},
                      thk=[[m, a, sorted(v)] for (m, a), v in sorted(x.thk.items())])


def from_json(j):
    d = dt.date.fromisoformat
    return j and LaserDown({d(k): frozenset(v) for k, v in j['closed'].items()}, {(m, a): frozenset(v) for m, a, v in j['thk']},
                           [(c, d(a), d(b)) for c, a, b in j['windows']])


def of_params(P, L, dates):
    """sched_params P + the rates rows L + the plan's working dates -> LaserDown, None when no laser is down"""
    wins = windows(P.get('scenario'))
    if not wins: return None
    T = set_thk(L)
    return LaserDown(closed(wins, plant(P), sorted({t for v in T.values() for t in v}), dates), T, wins)
