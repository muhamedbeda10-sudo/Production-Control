# The machines a plan may put work on (#256, ADR 0033; Plant setup owns the machine list, ADR 0014). The runner reads
# Plant setup and passes each plan code's record as PLAN_MACHINES: {plan code: {active, thk: [thinnest, thickest] mm, an
# open end = null}} (#492, ADR 0054; a build made before it kept the active flag alone: {plan code: active}, still
# read). plan.py keeps it in machines.json beside its rows, so the later steps of the build (release_check2, a nesting
# re-run) read the same list. No list (Production Control not connected, no plan codes in Plant setup, a build made
# before #256) = every machine and every thickness, as before.
import json, os

CODE = {'Bodor 1': 'BOD1', 'Bodor 2': 'BOD2', 'Hegstar': 'HEG', 'Saw': 'SAW', 'Fin machine': 'FIN'}   # lib/domain/cutPlan.ts
BODORS = ('Bodor 1', 'Bodor 2')
FILE = 'machines.json'
INACTIVE, UNKNOWN = 'inactive in Plant setup', 'not in Plant setup'


def _records(ms):
    """the list as every helper here reads it: one record per plan code (a build made before #492 kept the active flag
    alone: no thickness range)"""
    return ms and {c: v if isinstance(v, dict) else {'active': bool(v)} for c, v in ms.items()}


def from_env():
    """PLAN_MACHINES of this build, kept in machines.json for its later steps; None = not known"""
    s = os.environ.get('PLAN_MACHINES', '').strip()
    ms = json.loads(s) if s else None
    with open(FILE, 'w', newline='\n') as f:
        json.dump(ms, f, indent=1, sort_keys=True)
    return _records(ms)


def load():
    """the list the build was made with (machines.json), None = not known"""
    if not os.path.exists(FILE):
        return None
    with open(FILE) as f:
        return _records(json.load(f))


def cuts(machine, thk, ms):
    """Plant setup's thickness range of the machine holds this plate thickness (#492, ADR 0054). No list, no plan code
    there or no range typed = it does"""
    lo, hi = (ms or {}).get(CODE.get(machine), {}).get('thk') or (None, None)
    return (lo is None or thk >= lo) and (hi is None or thk <= hi)


def off(machine, ms, thk=None):
    """why the plan may not put work on this machine (thk = the plate thickness of a laser row), '' when it may"""
    if ms is None:
        return ''
    code = CODE.get(machine)
    if code not in ms:
        return UNKNOWN
    if not ms[code]['active']:
        return INACTIVE
    return '' if thk is None or cuts(machine, thk, ms) else f'does not cut {thk:g} mm in Plant setup'


def inactive(machine, ms):
    """Plant setup has the machine and has it switched off: no work goes on it (one with no plan code still gets work)"""
    return off(machine, ms) == INACTIVE


def lasers(ms):
    """the Bodors the assignment uses: all but the inactive ones; all inactive = both, so the plan is still made and its
    release check fails on every row"""
    return [m for m in BODORS if not inactive(m, ms)] or list(BODORS)


def pick(machine, ms):
    """a part Hegstar or Saw can make goes to the other one when its own is inactive and the other is not"""
    other = 'Saw' if machine == 'Hegstar' else 'Hegstar'
    return other if inactive(machine, ms) and not inactive(other, ms) else machine


def unused(ms):
    """active plan codes in Plant setup that the plan build cannot put work on yet (a new machine)"""
    return sorted(c for c, r in (ms or {}).items() if r['active'] and c not in CODE.values())
