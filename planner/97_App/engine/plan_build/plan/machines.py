# The machines a plan may put work on (#256, ADR 0014: the app's Plant setup owns the machine list). The runner reads
# Plant setup and passes {plan code: active} as PLAN_MACHINES; plan.py keeps it in machines.json beside its rows, so the
# later steps of the build (release_check2, a nesting re-run) read the same list. No list (Production Control not
# connected, no plan codes in Plant setup, a build made before #256) = every machine, as before.
import json, os

CODE = {'Bodor 1': 'BOD1', 'Bodor 2': 'BOD2', 'Hegstar': 'HEG', 'Saw': 'SAW', 'Fin machine': 'FIN'}   # lib/domain/cutPlan.ts
BODORS = ('Bodor 1', 'Bodor 2')
FILE = 'machines.json'


def from_env():
    """PLAN_MACHINES of this build, kept in machines.json for its later steps; None = not known"""
    s = os.environ.get('PLAN_MACHINES', '').strip()
    ms = json.loads(s) if s else None
    with open(FILE, 'w', newline='\n') as f:
        json.dump(ms, f, indent=1, sort_keys=True)
    return ms


def load():
    """the list the build was made with (machines.json), None = not known"""
    if not os.path.exists(FILE):
        return None
    with open(FILE) as f:
        return json.load(f)


def off(machine, ms):
    """why the plan may not put work on this machine, '' when it may"""
    if ms is None:
        return ''
    code = CODE.get(machine)
    if code not in ms:
        return 'not in Plant setup'
    return '' if ms[code] else 'inactive in Plant setup'


def lasers(ms):
    """the Bodors the assignment uses: the active ones; none active = both, so the plan is still made and its release
    check lists every row"""
    return [m for m in BODORS if not off(m, ms)] or list(BODORS)


def unused(ms):
    """active plan codes in Plant setup that the plan build cannot put work on yet (a new machine)"""
    return sorted(c for c, on in (ms or {}).items() if on and c not in CODE.values())
