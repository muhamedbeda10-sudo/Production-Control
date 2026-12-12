"""#526 (ADR 0068): the laser time of pieces the cutting papers recorded, for Production Control to set against the hours
a laser worked. The engine times them by its one rule (engine/plan_build/plan/piece_times.py over cut_time.py); this
checks the rows, runs it in a folder of its own and answers its figures. Nothing is kept and nothing is fitted here."""
import json, os, shutil, subprocess, tempfile
from .common import DATA_DIR
from . import runner

ROOT = os.path.join(DATA_DIR, 'piece_times')
MAX_ROWS, MAX_NAMES = 5000, 20
TIMEOUT_S = 180
ITEMS = ('CF', 'TC', 'TN', 'CB', 'AR', 'MB')            # the app's components (lib/domain/constants.ts ITEMS)


def _script(cfg):
    return os.path.join(cfg['engine_dir'], 'plan_build', 'plan', 'piece_times.py')


def rows_value(rows):
    """the rows as the engine takes them: {machine (a plan code), model, item, qty, names?}; refused when not readable"""
    if not isinstance(rows, list): raise ValueError('rows must be a list')
    if len(rows) > MAX_ROWS: raise ValueError(f'At most {MAX_ROWS} rows at once')
    out = []
    for i, x in enumerate(rows, 1):
        if not isinstance(x, dict): raise ValueError(f'Row {i}: not a row')
        try: qty = float(x.get('qty'))
        except (TypeError, ValueError): raise ValueError(f'Row {i}: qty {x.get("qty")!r} is not a number')
        names = x.get('names') or []
        if not isinstance(names, list) or len(names) > MAX_NAMES: raise ValueError(f'Row {i}: names must be a list of at most {MAX_NAMES}')
        r = dict(machine=str(x.get('machine') or '').strip(), model=str(x.get('model') or '').strip(), item=str(x.get('item') or '').upper(),
                 qty=qty, names=[str(n) for n in names])
        if not r['machine'] or not r['model']: raise ValueError(f'Row {i}: machine and model are needed')
        if r['item'] not in ITEMS: raise ValueError(f'Row {i}: component {r["item"]!r} is not one of {", ".join(ITEMS)}')
        if not 0 < qty <= 100000: raise ValueError(f'Row {i}: qty {qty:g} is not between 0 and 100000')
        out.append(r)
    return out


def timed(cfg, rows):
    """{rows: [...]} the engine's figures of each row, in the order given (engine/plan_build/plan/piece_times.py)"""
    rows = rows_value(rows)
    if not rows: return dict(rows=[])
    os.makedirs(ROOT, exist_ok=True)
    tmp = tempfile.mkdtemp(dir=ROOT)
    try:
        src, dst = os.path.join(tmp, 'in.json'), os.path.join(tmp, 'out.json')
        with open(src, 'w', encoding='utf-8') as f: json.dump(dict(rows=rows), f)
        try:
            r = subprocess.run([cfg['python'], _script(cfg), src, dst], cwd=tmp,
                               env=runner.engine_env(CL_ROOT=cfg['library_root']), capture_output=True, text=True, timeout=TIMEOUT_S,
                               creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        except subprocess.TimeoutExpired:
            raise RuntimeError(f'Timing the pieces took more than {TIMEOUT_S // 60} minutes')
        if r.returncode or not os.path.exists(dst):
            raise RuntimeError('Could not time the pieces: ' + ((r.stdout or '') + (r.stderr or '')).strip()[-400:])
        with open(dst, encoding='utf-8') as f: return json.load(f)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
