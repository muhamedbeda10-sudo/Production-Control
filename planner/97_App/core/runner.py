"""New plan from a demand file. The app does NOT plan anything itself: it calls the existing demand-file runner
(90_Plans/TX_W49_Thu_2026-12-03: run_thu.py + make_demand.py + nonest.py, which run the ONE build of
99_Scripts/tx/plan_build unchanged) in a NEW plan folder, with the run parameters Beda picks in the app:
first plan day, sets per day or sheets per day, priority list (option B), nesting on/off.
Parameters are set by exact text replacements in the folder's own copy (each must match exactly once, else stop),
the same way nonest.py patches W48 constants. When the writer thread adds the D062 switches to run_all.py,
only this file changes."""
import datetime as dt, functools, json, math, os, re, shutil, subprocess, threading, time
from .common import DATA_DIR, append_row, update_row, read_csv, inside, background
from .library import model_ids

RUNS_CSV = os.path.join(DATA_DIR, 'app_runs.csv')
RUN_COLS = ['run_id', 'created_at', 'demand_file', 'mode', 'per_day', 'start_date', 'priority_first', 'nesting',
            'folder', 'status', 'exit_code', 'seconds', 'excel', 'release', 'error']
ASSY = ['CF', 'TC', 'TN', 'CB']
_STATE = dict(run_id=None, proc=None, log=None, started=None, folder=None)
_LOCK = threading.Lock()


# ---------------- shared helpers ----------------
def plan_file(cfg, rel):
    """the absolute path of a plan Excel under 90_Plans (the one path gate of the plan calls), else FileNotFoundError"""
    xl = os.path.join(cfg['library_root'], rel)
    if not inside(os.path.join(cfg['library_root'], '90_Plans'), xl) or not os.path.isfile(xl):
        raise FileNotFoundError(rel)
    return xl


ENGINE_SWITCHES = ('NEST_MODE', 'NEST_EDGE', 'REPEAT_EXTRA_MAX', 'SHEETS_PER_DAY', 'PLAN_MACHINES')   # only a nesting method / build sets these


EXCEL_PIDS = os.path.join(DATA_DIR, 'excel_pids.txt')     # office.py: the Excel processes the engine started (PC 03-12)


_DAY_RUNS = 0          # one-day sheet exports running now (make_day.py, Excel) - busy() counts them


@functools.lru_cache(maxsize=None)
def _engine_module(engine_dir, name, sub=('plan_build', 'plan')):
    """an engine module of plan_build/plan (nest_modes, office), loaded once from the engine itself, never a second copy
    (sub = () reads `name` from the folder given, the scheduler's)"""
    import importlib.util, sys
    pdir = os.path.join(engine_dir, *sub)
    if pdir not in sys.path: sys.path.insert(0, pdir)
    spec = importlib.util.spec_from_file_location('_engine_' + name, os.path.join(pdir, name + '.py'))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


def reap_excel(cfg):
    """end the hidden EXCEL.EXE a killed build left behind (office.reap: only recorded ones whose build is gone).
    Windows only; call only when nothing runs."""
    if os.name != 'nt' or not os.path.exists(EXCEL_PIDS) or busy()['busy']: return 0
    return _engine_module(cfg['engine_dir'], 'office').reap(EXCEL_PIDS)


def end_excel_helper(cfg):
    """close the normal Excel window the engine opened so Excel starts on Microsoft 365 (office.py helper), once no build
    and no one-day sheet runs: only they use Excel, and each calls this when it ends; so do the app's start and exit.
    Never raises."""
    try:
        now = busy()
        if os.name != 'nt' or now['run'] or now['day_sheet']: return 0
        return _engine_module(cfg['engine_dir'], 'office').end_helpers(EXCEL_PIDS)
    except Exception as e:
        print('Could not close the helper Excel:', e); return 0


def warm_excel(cfg):
    """the app's start, in its own thread: close a helper a killed app left, then start Excel once and close it again
    (office.warm: the first Excel start after a long idle ends by itself, laptop 03-12 - better here than in the first
    build). A build that starts meanwhile keeps the window until it ends (end_excel_helper). Never raises."""
    end_excel_helper(cfg)
    try:
        if os.name == 'nt': _engine_module(cfg['engine_dir'], 'office').warm(EXCEL_PIDS)
    except Exception as e:
        print('Could not warm Excel up:', e)
    return end_excel_helper(cfg)


def engine_env(**extra):
    """the env of every engine process (and the moment the library files are brought in step with the app): UTF-8, PYTHONHASHSEED=0 (same inputs = same plan: ties between MOs of equal length
    were broken by the string hash), and none of the app's own nesting switches leaking in"""
    from . import main_app
    main_app.sync_library()        # ADR 0043: the library files as Production Control keeps them, before the engine reads
    env = dict(os.environ, PYTHONUTF8='1', PYTHONIOENCODING='utf-8', PYTHONHASHSEED='0', OFFICE_PIDFILE=EXCEL_PIDS, **extra)
    for k in ENGINE_SWITCHES: env.pop(k, None)
    return env


def plan_machines(preview=None):
    """#256 (ADR 0033): Plant setup's machines for a build, {plan code: {active, thk: [thinnest, thickest] mm}} (the
    engine's PLAN_MACHINES, engine/plan_build/plan/machines.py; thk = #492, ADR 0054: a thickness goes only on a laser
    that cuts it). None when not connected or no machine has a plan code yet: the plan uses every machine, as before.
    A failed read stops the build: work put on a machine that is off is worse than no plan.
    preview = the app_run_params.json of the preview a nested build comes from: its list, the same plan as the preview
    (one made before #492 holds the active flags alone: no thickness limit, as it was planned)."""
    if preview is not None:
        return preview.get('machines') or None
    from . import main_app
    try:
        return main_app.plan_machines() or None
    except RuntimeError as e:
        raise ValueError(f'{e}. The plan puts work only on the machines active in Plant setup: it waits for it')


# ---------------- demand file ----------------
def inbox():
    d = os.path.join(DATA_DIR, 'demand_inbox'); os.makedirs(d, exist_ok=True)
    return d


def save_upload(name, data):
    name = re.sub(r'[^\w.\- ()]', '_', os.path.basename(name or 'demand.xlsx'))[:100]
    if not name.lower().endswith(('.xlsx', '.xlsm')):
        raise ValueError('The demand file must be Excel (.xlsx)')
    same = _same_upload(inbox(), name, data)
    if same:                    # the same file again: no second copy (Beda 03-12)
        return same
    p = os.path.join(inbox(), dt.datetime.now().strftime('%Y-%m-%d_%H%M%S') + '__' + name)
    with open(p, 'wb') as f:
        f.write(data)
    return os.path.basename(p)


def _same_upload(d, name, data):
    import hashlib
    h = hashlib.sha1(data).hexdigest()
    from .trash import sha1
    for n in sorted(os.listdir(d), reverse=True):
        p = os.path.join(d, n)
        if n.split('__', 1)[-1] == name and os.path.getsize(p) == len(data) and sha1(p) == h:
            return n
    return None


def _dedupe(d, names):
    """newest first; identical copies (same bytes) shown once, with how many there are"""
    from .trash import sha1
    seen, out = {}, []
    for n in names:
        h = sha1(os.path.join(d, n))
        if h in seen:
            seen[h]['copies'] += 1
            continue
        seen[h] = dict(id=n, copies=1); out.append(seen[h])
    return out


def tracker_inbox(cfg):
    """Plan Tracker files (due dates). Seeded once with the W48 tracker the library already has."""
    d = os.path.join(DATA_DIR, 'tracker_inbox'); os.makedirs(d, exist_ok=True)
    seed = cfg.get('tracker_seed')
    if seed and os.path.exists(seed) and not any(n.lower().endswith('.xlsx') for n in os.listdir(d)):
        shutil.copy(seed, os.path.join(d, '2026-12-01_000000__Plan_Tracker_W48.xlsx'))
    return d


def save_tracker(cfg, name, data):
    name = re.sub(r'[^\w.\- ()]', '_', os.path.basename(name or 'tracker.xlsx'))[:100]
    if not name.lower().endswith(('.xlsx', '.xlsm')):
        raise ValueError('Plan Tracker must be an Excel file (.xlsx)')
    same = _same_upload(tracker_inbox(cfg), name, data)
    if same:
        return same
    p = os.path.join(tracker_inbox(cfg), dt.datetime.now().strftime('%Y-%m-%d_%H%M%S') + '__' + name)
    with open(p, 'wb') as f:
        f.write(data)
    return os.path.basename(p)


def list_trackers(cfg):
    d = tracker_inbox(cfg)
    names = [n for n in sorted(os.listdir(d), reverse=True) if n.lower().endswith(('.xlsx', '.xlsm'))]
    return [dict(id=x['id'], name=x['id'].split('__', 1)[-1], received=x['id'].split('__', 1)[0], copies=x['copies']) for x in _dedupe(d, names)]


def _tracker_path(cfg, tid):
    p = os.path.join(tracker_inbox(cfg), os.path.basename(tid))
    if not os.path.exists(p):
        raise FileNotFoundError(tid)
    return p


def day_units(v):
    """per_day_units for the scheduler (engine contract 03-12): {"default": n, "CF": n, ...}; a missing assembly uses
    default; None = the engine's own (30 complete units of each assembly, Beda 03-12)."""
    if not v:
        return None
    out = {}
    for k, x in dict(v).items():
        if k not in ('default',) + tuple(ASSY):
            raise ValueError(f'unknown assembly in the day limit: {k}')
        x = float(x)
        if not (0 <= x <= 1000 and x.is_integer()):
            raise ValueError(f'Day limit {k}: a whole number 0-1000')
        out[k] = int(x)
    return out


def lead_value(v):
    """cutting lead in whole working days 0-30 (audit 03-12: 3.9 was silently cut to 3)"""
    try:
        x = float(v)
    except (TypeError, ValueError):
        raise ValueError('Cutting lead time must be a whole number of days 0-30')
    if not (0 <= x <= 30 and x.is_integer()):
        raise ValueError(f'Cutting lead time must be a whole number of days 0-30 (got {v})')
    return int(x)


# D079 plan methods / D080 nesting methods (Beda 03-12): one fixed choice each, explicit engine logic (scheduler.py
# PLAN_METHODS, nest_modes.NEST_METHODS); these lists are the app's copy of the names, checked against the engine at start.
AUTO_PLAN_METHODS = ('as_file', 'by_model', 'complete_sets', 'least_scrap')
FIT_METHOD = 'fit_nesting'                           # ADR 0067: by_model's plan by sheets a day, whole BoMs brought forward (settings: fit)
PLAN_METHODS = AUTO_PLAN_METHODS + (FIT_METHOD, 'manual')      # D190: manual = Beda's own layout (manual_days), checked by the engine
NEST_METHODS = ('operator', 'repeat_fill', 'hybrid', 'auto')
DEFAULT_PLAN_METHOD, DEFAULT_NEST_METHOD = 'by_model', 'repeat_fill'


def plan_method_value(v):
    v = v or DEFAULT_PLAN_METHOD
    if v not in PLAN_METHODS: raise ValueError(f'Unknown plan method {v!r} (one of {", ".join(PLAN_METHODS)})')
    return v


def fit_value(cfg, plan_method, v):
    """ADR 0067 the settings of the plan method Fit the nesting ({sheets_per_day, change_min}; ADR 0069: orders_first and
    oven_days, the plan's own inputs on its order lines), read by the engine's own rule (scheduler/fit_nesting.params:
    defaults, ranges, the lines' shape) -> the dict kept in sched_params, None for any other method. Settings sent
    with another method are refused: they would be silently unused. A picked line the plan has nothing to cut for is
    left out and named by the plan (the engine reads the demand)."""
    if plan_method != FIT_METHOD:
        if v: raise ValueError('Sheets a day, program change time, orders first and typed oven days go with the plan method Fit the nesting only')
        return None
    return _fit(cfg).params(v)


def _fit(cfg):
    """the engine's own rule of the plan method Fit the nesting (scheduler/fit_nesting.py): its settings and its day check"""
    return _engine_module(cfg['scheduler_dir'], 'fit_nesting', ())


def nest_method_value(v):
    v = v or DEFAULT_NEST_METHOD
    if v not in NEST_METHODS: raise ValueError(f'Unknown nesting method {v!r} (one of {", ".join(NEST_METHODS)})')
    return v


BUILD_DAY_MODES = ('week', 'all', 'first', 'dates')
NEST_CACHE_DIR = os.path.join(DATA_DIR, 'nest_cache')      # D082 shared content-hash nest cache: a later range reuses finished blocks


def build_days_value(v):
    """D082 the days a build makes: None / {'mode': 'week'} = the plan week (default) | {'mode': 'all'} = the whole
    quantity (overflow days too) | {'mode': 'first', 'n': N} | {'mode': 'dates', 'dates': [ISO dates]}. D184: the days
    made are days OF the week plan (pull-ahead and cut-ahead pieces as in the week); 'plan': 'all' on chosen dates = of the
    plan of the whole quantity (a nesting range of a preview that made it)."""
    v = dict(v or {'mode': 'week'})
    m = v.get('mode') or 'week'
    if m not in BUILD_DAY_MODES: raise ValueError(f'Unknown build days {m!r} (one of {", ".join(BUILD_DAY_MODES)})')
    if m == 'first':
        n = int(v.get('n') or 0)
        if not 1 <= n <= 31: raise ValueError('Number of days must be 1 to 31')
        return dict(mode=m, n=n)
    if m == 'dates':
        ds = sorted({dt.date.fromisoformat(str(x)).isoformat() for x in v.get('dates') or []})
        if not ds or len(ds) > 31: raise ValueError('Pick 1 to 31 days')
        return dict(mode=m, dates=ds, **({'plan': 'all'} if v.get('plan') == 'all' else {}))
    return dict(mode=m)


def build_days_tag(v):
    """plan name suffix of the build days ('' = the week)"""
    if not v or v['mode'] == 'week': return ''
    if v['mode'] == 'all': return '_all'
    if v['mode'] == 'first': return f"_d{v['n']}"
    return f"_{len(v['dates'])}d{v['dates'][0][5:].replace('-', '')}"


def _folder_json(folder, name):
    """a JSON file of a plan folder, None when it is not there"""
    f = os.path.join(folder, name)
    if not os.path.exists(f): return None
    with open(f, encoding='utf-8') as fh: return json.load(fh)


def _schedule_report(folder):
    return _folder_json(folder, 'schedule_report.json')


def built_days(folder):
    """[(day label, ISO date)] of the days a plan folder's build made (schedule_report.json workshop_days)"""
    r = _schedule_report(folder)
    if not r: return []
    w = set(r.get('workshop_days') or [x['day'] for x in r['per_day']])
    return [(x['day'], str(x['date'])) for x in r['per_day'] if x['day'] in w]


def nest_method_env(cfg, method):
    """D080: the build's env switches of a nesting method, from the engine (nest_modes.method_env), never a second copy."""
    m = _engine_module(cfg['engine_dir'], 'nest_modes')
    if tuple(m.NEST_METHODS) != NEST_METHODS: raise RuntimeError('nesting methods of the app and the engine differ')
    return m.method_env(method)


def sched_params(cfg, start_date, first, weights, tracker_file, scenario, lead_days=4, weekly_plan_file=None, per_day_units=None,
                 plan_method=None, build_days=None, manual_days=None, fit=None):
    """sched_params.json for the scheduler (99_Scripts/tx/scheduler). weights: preset name or [delivery, sets, sheets].
    plan_method (D079): as_file | by_model | complete_sets | least_scrap (the method sets the objective preset) | manual
    (D190: manual_days = Beda's layout {ISO date: [{model, so, mo, CF, TC, TN, CB}]}, checked by the engine) |
    fit_nesting (ADR 0067: fit = {sheets_per_day, change_min})."""
    if isinstance(weights, str):
        if weights not in ('balanced', 'delivery', 'sets', 'sheets'):
            raise ValueError('unknown objective preset')
    else:
        weights = [float(x) for x in weights]
        if len(weights) != 3 or min(weights) < 0 or sum(weights) <= 0:
            raise ValueError('weights must be 3 numbers >= 0')
    lead_days = lead_value(lead_days)
    plan_method = plan_method_value(plan_method)
    if plan_method == 'manual':
        from .manual_plan import layout_value
        manual_days = layout_value(manual_days)
    fit = fit_value(cfg, plan_method, fit)
    return dict(demand_file='input/pLAN 1.xlsx', tracker_file=tracker_file, start_date=start_date, weights=weights, lead_days=lead_days,
                priority_first=first, so_fix=cfg.get('so_fix') or {}, scenario=scenario or {},
                weekly_plan_file=weekly_plan_file,       # D068: weekly plan = demand + due dates (tracker not needed)
                plan_method=plan_method,
                build_days=build_days_value(build_days),        # D082
                **({'manual_days': manual_days} if plan_method == 'manual' else {}),
                **({'fit': fit} if fit else {}),                # ADR 0067
                **({'per_day_units': day_units(per_day_units)} if day_units(per_day_units) else {}))


def list_demand(cfg):
    names = [n for n in sorted(os.listdir(inbox()), reverse=True) if n.lower().endswith(('.xlsx', '.xlsm'))]
    return [dict(id=x['id'], name=x['id'].split('__', 1)[-1], received=x['id'].split('__', 1)[0],
                 size=os.path.getsize(os.path.join(inbox(), x['id'])), copies=x['copies']) for x in _dedupe(inbox(), names)]


def week_value(v):
    """a weekly plan's number as asked (1..53), None = the newest"""
    if v in (None, ''):
        return None
    try:
        n = int(str(v).strip())
    except ValueError:
        n = 0
    if not 1 <= n <= 53:
        raise ValueError(f'Week must be a number from 1 to 53 (got {v!r})')
    return n


def demand_from_main_app(cfg, week=None):
    """D087: the week's plan (demand + oven loading days + balances) from Production Control, written as the WEEK-nn
    workbook the engine reads (one demand reader; the file stays the plan's input in its snapshot). The same plan again
    = the same file (no second copy). week = the plan's number (#257), None = the newest. -> {id, name, rows}"""
    from . import main_app
    if not main_app.configured():
        raise ValueError('Production Control is not connected (PLANNING_SHARED_KEY is not set); upload the weekly plan file')
    week = week_value(week)
    try:
        wp = main_app.weekly_plan(week=week)
    except RuntimeError as e:
        if week and 'answered 404' in str(e):
            raise RuntimeError(f'Week {week} is not imported in Production Control (Orders -> Import plans)') from e
        raise
    if not isinstance(wp, dict) or not wp.get('week'):
        raise RuntimeError('Production Control has no weekly plan to send yet')
    if week and int(wp['week']) != week:
        raise RuntimeError(f"Production Control sent week {wp['week']}, not week {week}")
    sha = main_app.canonical_sha(wp)
    name = f"Production_Control_WEEK-{int(wp['week']):02d}_{sha}.xlsx"
    for n in sorted(os.listdir(inbox()), reverse=True):
        if n.split('__', 1)[-1] == name:
            return dict(id=n, name=name, new=False)
    tmp = os.path.join(inbox(), '.' + name + '.tmp')
    rows = main_app.weekly_workbook(wp, tmp)
    did = dt.datetime.now().strftime('%Y-%m-%d_%H%M%S') + '__' + name
    os.replace(tmp, os.path.join(inbox(), did))
    return dict(id=did, name=name, new=True, rows=rows)


def _demand_path(did):
    p = os.path.join(inbox(), os.path.basename(did))
    if not os.path.exists(p):
        raise FileNotFoundError(did)
    return p


def _wp_module(cfg):
    import sys
    if cfg['scheduler_dir'] not in sys.path:
        sys.path.insert(0, cfg['scheduler_dir'])
    import weekly_plan
    return weekly_plan


def _order_lines(orders):
    """ADR 0069 the order lines (model + SO + MO) of a weekly plan's orders, as New plan offers them for the plan's own
    inputs: the open units per assembly, the oven days the sheet gives the line and whether it carries a balance"""
    out = {}
    for o in orders:
        k = (o['model'], o['so'], o['mo'])
        r = out.setdefault(k, dict(model=k[0], so=k[1], mo=k[2], units={a: 0 for a in ASSY}, oven_days=[], balance=False))
        for a, n in o['open'].items(): r['units'][a] += n
        if o['kind'] == 'day': r['oven_days'] = sorted({*r['oven_days'], o['oven']})
        else: r['balance'] = True
    return list(out.values())


def preview_weekly(cfg, did, lead_days=4, sheet=None):
    """Beda's weekly plan workbook (WEEK-nn sheet, D068): one row per model + SO with the units this plan will cut
    (day quantities + carried balances); rows with no day, models not in the library -> warnings (left out)."""
    W = _wp_module(cfg)
    lib = model_ids(cfg)
    wp = W.read_weekly_plan(_demand_path(did), set(lib), lead_value(lead_days), sheet or None)
    rows = []
    for r in W.as_demand_rows(wp):
        row = dict(model=r['Bom'], so=r['SO'], **{a: r[a] for a in ASSY})
        row['sets'] = max([row[a] or 0 for a in ASSY]); row['in_library'] = True
        row['status'] = lib.get(row['model'], {}).get('status', '')
        rows.append(row)
    warns = list(wp['warnings'])
    if wp['not_in_library']:
        warns.append(f"{len(wp['not_in_library'])} rows left out, model not in the library: " +
                     ', '.join(sorted({x['model'] for x in wp['not_in_library']})))
    if wp['undated']:
        warns.append(f"{len(wp['undated'])} rows left out, no oven day and no balance remark: " +
                     ', '.join(f"{x['model']} ({x['mo']})" for x in wp['undated']))
    bal = [o for o in wp['orders'] if o['kind'] != 'day']
    warns.append(f"Weekly plan {wp['sheet']}: oven loading {wp['oven_days'][0]} to {wp['oven_days'][-1]}; "
                 f"{len(wp['orders']) - len(bal)} day orders + {len(bal)} balances from earlier weeks (cut first); "
                 f"cutting due = oven day - {int(lead_days)} days")
    partial = [r['model'] for r in rows if r['status'] and not r['status'].startswith('COMPLETE')]
    if partial:
        warns.append(f'{len(set(partial))} models are PARTIAL in the library (some part sizes estimated; listed in the plan flags)')
    return dict(ok=bool(rows), errors=[] if rows else ['No plannable rows in the weekly plan'], warnings=warns, rows=rows,
                total_sets=sum(r['sets'] for r in rows), totals={a: sum(r[a] or 0 for r in rows) for a in ASSY}, lines=_order_lines(wp['orders']),
                default_first=[], kind='weekly_plan', weekly=dict(sheet=wp['sheet'], sheets=wp['sheets'], week=wp['week'], oven_days=wp['oven_days'],
                orders=len(wp['orders']), balances=len(bal), undated=wp['undated'], not_in_library=wp['not_in_library']))


def is_weekly(cfg, did):
    return _wp_module(cfg).is_weekly_plan(_demand_path(did))


def preview(cfg, did, sheet=None):
    """Profile the demand file before it is used (columns, empty/odd values, models not in the library)."""
    import pandas as pd
    p = _demand_path(did)
    if is_weekly(cfg, did):
        return preview_weekly(cfg, did, sheet=sheet)
    D = pd.read_excel(p)
    D.columns = [str(c).strip() for c in D.columns]
    miss = [c for c in ['Bom', 'SO'] + ASSY if c not in D.columns]
    if miss:
        return dict(ok=False, errors=['Missing columns: ' + ', '.join(miss) + ' (needed: Bom, SO, CF, TC, TN, CB)'],
                    columns=list(D.columns))
    D = D[D.Bom.notna()].copy()
    D['Bom'] = D.Bom.astype(str).str.strip(); D['SO'] = D.SO.astype(str).str.strip()
    lib = model_ids(cfg)
    errors, warns, rows = [], [], []
    for i, r in D.iterrows():
        row = dict(model=r.Bom, so=r.SO)
        for a in ASSY:
            v = r[a]
            if v != v or v is None:
                row[a] = None
            elif not isinstance(v, (int, float)) or v < 0 or float(v) != int(v):
                errors.append(f'Row {i + 2}: {r.Bom} {a} = {v!r} (must be a whole number >= 0 or blank)'); row[a] = None
            else:
                row[a] = int(v)
        row['sets'] = max([row[a] or 0 for a in ASSY])
        row['in_library'] = r.Bom in lib
        row['status'] = lib.get(r.Bom, {}).get('status', '')
        if not row['in_library']:
            errors.append(f'{r.Bom} is not in the library (tx_models.csv)')
        rows.append(row)
    dup = D.Bom[D.Bom.duplicated()].unique().tolist()
    if dup:
        errors.append('Model on more than one row (the script counts a model once): ' + ', '.join(dup))
    empty = [r['model'] for r in rows if r['sets'] == 0]
    if empty:
        warns.append('Models with every cell blank (finished), left out of the plan: ' + ', '.join(empty))
    partial = [r['model'] for r in rows if r['in_library'] and r['status'] and not r['status'].startswith('COMPLETE')]
    if partial:
        warns.append(f'{len(partial)} models are PARTIAL in the library (some part sizes estimated; listed in the plan flags)')
    total = sum(r['sets'] for r in rows)
    return dict(ok=not errors, errors=errors, warnings=warns, rows=rows, total_sets=total,
                totals={a: sum(r[a] or 0 for r in rows) for a in ASSY},
                # ADR 0069: a demand file has one line per row (no MO), its SO as the scheduler reads it (so_fix)
                lines=[dict(model=r['model'], so=_fit(cfg).so_fixed(cfg.get('so_fix'), r['model'], r['so']), mo='', units={a: r[a] or 0 for a in ASSY}, oven_days=[], balance=False)
                       for r in rows if r['sets'] and r['in_library']],
                default_first=[m for m in cfg.get('default_priority_first', []) if m in {r['model'] for r in rows}])


def work_days(start, n):
    out, d = [], start
    while len(out) < n:
        if d.weekday() != 4:            # Friday off (same rule as make_demand.py)
            out.append(d)
        d += dt.timedelta(days=1)
    return out


def _write_demand(did, pv, dest):
    """the demand file as the runner reads it; a row with every cell blank = already finished (dropped: the runner
    cannot take a model with no open unit). A weekly plan -> its plannable units per model + SO (the scheduler reads the
    weekly plan itself for the due dates and MOs; this file is the run's record)."""
    if pv.get('kind') == 'weekly_plan':
        import pandas as pd
        pd.DataFrame([dict(Bom=r['model'], SO=r['so'], **{a: r[a] for a in ASSY}) for r in pv['rows']]).to_excel(dest, index=False)
        return
    empty = [r['model'] for r in pv['rows'] if r['sets'] == 0]
    if empty:
        import pandas as pd
        D = pd.read_excel(_demand_path(did)); D.columns = [str(c).strip() for c in D.columns]
        D = D[D.Bom.notna() & ~D.Bom.astype(str).str.strip().isin(empty)]
        D.to_excel(dest, index=False)
    else:
        shutil.copy(_demand_path(did), dest)


# ---------------- what-if simulation (no Excel) ----------------
_SIM = dict(proc=None, id=None, folder=None, started=None)


def sim_machines(scenario):
    """ADR 0056: Plant setup's machines for a What-if / compare / manual plan folder, read before the folder is made.
    A What-if with a laser down needs them (a failed read stops it, as a build); any other one runs without them when
    Production Control does not answer (every laser, every thickness: as before ADR 0056)."""
    try:
        return plan_machines()
    except ValueError:
        if (scenario or {}).get('laser_down'):
            raise
        return None


def _sim_folder(cfg, did, pv, folder, start_date, first, weights, tracker_id, scenario, lead_days, per_day_units=None,
                plan_method=None, nest_method=None, nest_preview=None, nest_whatif=False, machines=None, fit=None):
    """one simulate.py work folder: input/pLAN 1.xlsx (+ weekly plan, tracker) and sched_params.json. machines =
    sim_machines(scenario), read by the caller before its lock (None = not known)"""
    os.makedirs(os.path.join(folder, 'input'))
    _write_demand(did, pv, os.path.join(folder, 'input', 'pLAN 1.xlsx'))
    wpf = None
    if pv.get('kind') == 'weekly_plan':
        wpf = 'input/weekly_plan.xlsx'; shutil.copy(_demand_path(did), os.path.join(folder, wpf))
    tf = None
    if tracker_id:
        shutil.copy(_tracker_path(cfg, tracker_id), os.path.join(folder, 'input', 'tracker.xlsx')); tf = 'input/tracker.xlsx'
    P = sched_params(cfg, start_date, first, weights, tf, scenario, lead_days, wpf, per_day_units, plan_method, fit=fit)
    if wpf: P['weekly_sheet'] = pv['weekly']['sheet']
    P.update(demand_id=did, tracker_id=tracker_id, nest_method=nest_method_value(nest_method))
    if nest_preview: P['nest_preview'] = nest_preview          # D081 rough nesting preview: 'all' (compare) or the method
    P['machines'] = machines                  # ADR 0056: Plant setup's lasers and ranges, as a build gets them (None = not known)
    if nest_whatif: P['nest_whatif'] = True   # ADR 0056: nest base and what-if (Repeat + fill, rough), asked on the What-if
    _write_backlog(cfg, folder)                # audit 03-12: the what-if takes the same open backlog as a build
    json.dump(P, open(os.path.join(folder, 'sched_params.json'), 'w', encoding='utf-8', newline='\n'), indent=1, ensure_ascii=False)
    return P


def _write_backlog(cfg, folder, snapshot_from=None, as_of=None, replan=None):
    """backlog_in.csv + backlog_pieces_in.csv of a build / what-if folder. snapshot_from = an earlier folder of the same
    plan (Generate nesting): its files are copied, so the nested plan is scheduled from the same backlog as its preview
    (audit 03-12). Refused while an accepted plan waits for its actual cuts (backlog.PendingActuals). as_of = the build
    day (default today): an accepted plan keeps the units of its days from then on (ADR 0032). replan (ADR 0072) =
    dict(of, frozen): the build plans again what the accepted plan `of` has not cut and does not keep on its frozen day."""
    if snapshot_from:
        for f in ('backlog_in.csv', 'backlog_pieces_in.csv'):
            if os.path.exists(os.path.join(snapshot_from, f)):
                shutil.copy(os.path.join(snapshot_from, f), os.path.join(folder, f))
        return
    from . import backlog, db
    c = db.connect()
    try:
        db.migrate(c)
        backlog.write_input(c, folder, future=futures(cfg, c, as_of, replan), replan=_replan_ctx(cfg, c, replan))
    finally:
        c.close()


def futures(cfg, conn, as_of=None, replan=None):
    """ADR 0032: {plan_id: {key: units}} each open accepted plan's workshop file schedules on as_of or later -- the units
    of its days still to come, which stay its own (a plan built meanwhile takes only its past days' shortfall). A plan
    whose folder is gone keeps nothing. as_of: default today. ADR 0072: a plan a re-plan took over keeps its days up to
    its frozen day only; for the build that re-plans a plan (replan = dict(of, frozen)) that plan keeps what it still has
    to cut on its frozen day (backlog.frozen_units)."""
    from . import backlog
    as_of = as_of or dt.date.today(); out = {}; kept = backlog.replanned(conn)
    for (pid,) in conn.execute("SELECT DISTINCT plan_id FROM open_demand WHERE status='open'"):
        folder = _folder_of_run(cfg, pid)
        if folder:
            f = (backlog.frozen_units(conn, pid, folder, dt.date.fromisoformat(replan['frozen'])) if replan and pid == replan['of']
                 else backlog.future_units(folder, as_of, kept.get(pid)))
            if f:
                out[pid] = f
    return out


def _folder_of_run(cfg, run_id):
    """the plan folder of an app run, None when it is gone"""
    rel = excel_of_run(cfg, run_id)
    return os.path.dirname(os.path.join(cfg['library_root'], rel)) if rel else None


def _replan_ctx(cfg, conn, replan):
    """ADR 0072: what a re-plan reads beside the backlog (backlog.replan_of), from a build's `replan` = dict(of = the
    accepted plan's run id, frozen = the ISO day it keeps); None for any other build"""
    if not replan:
        return None
    from . import backlog
    folder = _folder_of_run(cfg, replan['of'])
    if not folder:
        raise ValueError(f"Plan {replan['of']}, which this plan re-plans, is gone")
    own = [(replan['of'], folder, [d for _, d in built_days(folder)])] if (_folder_json(folder, 'app_run_params.json') or {}).get('nesting') else []
    return backlog.replan_of(conn, replan['of'], folder, dt.date.fromisoformat(replan['frozen']), own or nests_of(cfg, replan['of']))


def backlog_as_of(p):
    """the day a build read the backlog (its app_run_params.json), None for a build made before ADR 0032 (it read every
    plan's units as owed: its accept reads them the same way)"""
    return dt.date.fromisoformat(p['backlog_as_of'][:10]) if p.get('backlog_as_of') else None


def _futures_of(cfg, conn, p):
    """futures() as the build p read the backlog, None for a build made before ADR 0032"""
    d = backlog_as_of(p)
    return futures(cfg, conn, d, p.get('replan')) if d else None


def pending_actuals():
    from . import backlog, db
    c = db.connect()
    try:
        db.migrate(c)
        return backlog.pending_actuals(c)
    finally:
        c.close()


def pull_actuals(cfg, only=None, conn=None):
    """spec #124 decision 18: with Production Control connected, the actual cuts of every accepted plan with open rows
    are read live from its machine records (no Send; one call for all, by plan id) and saved (set_actuals). A plan not
    on the machines there keeps its rows as they are (still waiting, the build says so). None when not connected;
    RuntimeError when Production Control does not answer. conn = the caller's connection. -> [{plan_id, on_machines,
    updated}] (only = save that plan alone; every open plan is read, since they share the papers).
    ADR 0032 (Beda 10-12): everything the papers cut for an order counts, inside or outside a plan's window: the
    order's complete units across the plans (orders) go to the plans' rows oldest plan first, so what one plan's rows
    cannot hold (the units a later plan carried) is credited to the later plan.
    ADR 0071 (#463): the pieces those papers recorded beyond the complete units are saved with them, per part
    (backlog.paper_pieces), when every plan is read (not with `only`): a build takes them off the plan. They are replaced
    at every such read, so pieces Production Control no longer names are never taken off a later plan.
    ADR 0072 (#518): an accepted re-plan comes onto the machines there on its first day. Until then a plan it
    re-planned is the one on the machines (the nearest one up its chain: a re-plan of a re-plan too): those plans are
    read with it, and what the papers cut beyond their rows is the re-plan's (0 on the day it is accepted), so the
    re-plan does not wait for its actual cuts."""
    from . import backlog, db, main_app
    if not main_app.configured():
        return None
    c = conn or db.connect()
    try:
        if conn is None:
            db.migrate(c)
        ids = [r[0] for r in c.execute("SELECT DISTINCT plan_id FROM open_demand WHERE status='open' ORDER BY plan_id")]
        ids = sorted({p for i in ids for p in backlog.replan_chain(c, i)})      # ADR 0072: with the plans each of them re-planned
        got = main_app.plan_units(ids) if ids else dict(plans={}, orders=None)
        shared = backlog.units_left(got['orders']) if got.get('orders') is not None else None
        on = lambda pid: bool((got['plans'].get(pid) or {}).get('onMachines'))
        out = []
        for pid in ids:
            a = got['plans'].get(pid) or {}
            if not on(pid) and not (shared is not None and any(map(on, backlog.replan_chain(c, pid)[1:]))):
                out.append(dict(plan_id=pid, on_machines=False, updated=0))
                continue
            rows = [dict(r) for r in c.execute('SELECT * FROM open_demand WHERE plan_id=?', (pid,))]
            cuts = backlog.live_cuts(rows, a.get('units'), shared)      # an earlier plan takes its share before `only`
            if only and pid != only:
                continue
            r = backlog.set_actuals(c, pid, cuts, by='Production Control (machine records)')
            out.append(dict(plan_id=pid, on_machines=on(pid), updated=r['updated']))
            if only:
                break
        if not only:      # ADR 0071: the pieces beyond the complete units, after the cuts; an answer that names none (a
            backlog.paper_pieces(c, got.get('pieces'))           # Production Control from before them too) clears the old ones
        return [o for o in out if not only or o['plan_id'] == only]
    finally:
        if conn is None:
            c.close()


def _sim_proc(cfg, folder, script='simulate.py', args=(), log='sim.log'):
    """an engine script of the scheduler folder run in `folder` in the background, its output in `log`"""
    lf = open(os.path.join(folder, log), 'w', encoding='utf-8')
    cmd, kw = background([cfg['python'], '-u', os.path.join(cfg['scheduler_dir'], script), *args, folder])
    proc = subprocess.Popen(cmd, cwd=folder, env=engine_env(), stdout=lf, stderr=subprocess.STDOUT, **kw)
    threading.Thread(target=lambda: (proc.wait(), lf.close()), daemon=True).start()
    return proc


def _sim_check(cfg, did, start_date, first, sheet):
    pv = preview(cfg, did, sheet)
    if not pv['ok']:
        raise ValueError('The demand file has errors: ' + ' | '.join(pv['errors']))
    if dt.date.fromisoformat(start_date).weekday() == 4:
        raise ValueError('The first day is a Friday (day off). Pick another day')
    models = {r['model'] for r in pv['rows'] if r['sets'] > 0}
    return pv, [m for m in first if m in models]


def simulate(cfg, did, start_date, first, weights='balanced', tracker_id=None, scenario=None, lead_days=4, sheet=None, per_day_units=None,
             plan_method=None, nest_method=None, nest=False, fit=None):
    """99_Scripts/tx/scheduler/simulate.py in 97_App/data/sims/<id>: base plan vs the what-if (urgent order, lower
    capacity, material shortage, laser down). Writes simulation.json; nothing in the library or 90_Plans. nest (ADR 0056):
    also nest base and what-if with Repeat + fill (the rough nesting, each day's laser), off by default."""
    ms = sim_machines(scenario)               # a read of Production Control: before the lock
    with _LOCK:
        p = _SIM['proc']
        if _alive(p):
            raise RuntimeError('a simulation is already running')
        pv, first = _sim_check(cfg, did, start_date, first, sheet)
        sid = 'S' + dt.datetime.now().strftime('%Y%m%d-%H%M%S')
        folder = os.path.join(DATA_DIR, 'sims', sid)
        if plan_method == 'manual': plan_method = None    # D190: a what-if changes the demand, so it plans automatically
        _sim_folder(cfg, did, pv, folder, start_date, first, weights, tracker_id, scenario, lead_days, per_day_units, plan_method, nest_method,
                    nest_whatif=nest, machines=ms, fit=fit)
        proc = _sim_proc(cfg, folder)
        _SIM.update(proc=proc, id=sid, folder=folder, started=dt.datetime.now().isoformat(timespec='seconds'))
        return dict(sim_id=sid)


# ---------------- compare plan methods x nesting methods (Beda 03-12, D079 / D080 / D081) ----------------
OBJECTIVES = AUTO_PLAN_METHODS + (FIT_METHOD,)   # one compare folder per plan method; each also previews the four nesting methods
_CMP = dict(id=None, procs={})


def compare_objectives(cfg, did, start_date, first, tracker_id=None, lead_days=4, sheet=None, per_day_units=None, nest_method=None, fit=None):
    """The same demand planned once per plan method, in parallel (scheduler + fast rough nesting preview of the
    four nesting methods, no Excel): 97_App/data/compares/<id>/<plan method>/simulation.json -> plan x nesting
    combinations. fit = the settings of Fit the nesting (ADR 0067; None = its defaults). Nothing in the library or 90_Plans."""
    ms = sim_machines(None)                   # a read of Production Control: before the lock
    with _LOCK:
        if any(p.poll() is None for p in _CMP['procs'].values()):
            raise RuntimeError('a comparison is already running')
        pv, first = _sim_check(cfg, did, start_date, first, sheet)
        cid = 'C' + dt.datetime.now().strftime('%Y%m%d-%H%M%S')
        root = os.path.join(DATA_DIR, 'compares', cid)
        procs = {}
        for w in OBJECTIVES:
            _sim_folder(cfg, did, pv, os.path.join(root, w), start_date, first, 'balanced', tracker_id, None, lead_days, per_day_units,
                        w, nest_method, 'all', machines=ms, fit=fit if w == FIT_METHOD else None)
        for w in OBJECTIVES:
            procs[w] = _sim_proc(cfg, os.path.join(root, w))
        _CMP.update(id=cid, procs=procs)
        return dict(compare_id=cid)


def compare_status(cid=None):
    cid = os.path.basename(cid or _CMP['id'] or '')
    if not cid:
        return dict(compare_id=None, running=False, rows=[])
    root = os.path.join(DATA_DIR, 'compares', cid)
    if not os.path.isdir(root):
        raise FileNotFoundError(cid)
    rows, params = [], None
    for w in OBJECTIVES:
        f = os.path.join(root, w)
        if w == FIT_METHOD and not os.path.isdir(f): continue      # a comparison made before ADR 0067 has the four
        p = _CMP['procs'].get(w) if _CMP['id'] == cid else None
        running = _alive(p)
        r = dict(objective=w, plan_method=w, running=running)
        js = os.path.join(f, 'simulation.json')
        if not running and os.path.exists(js):
            J = json.load(open(js, encoding='utf-8')); base = J['base']
            k = dict(base.get('kpis') or {})
            pdays = base.get('per_day') or []
            k['complete_sets_total'] = sum(int(x.get('complete_sets') or 0) for x in pdays)
            k['complete_sets_per_day'] = round(k['complete_sets_total'] / max(len(pdays), 1), 1)
            r.update(kpis=k, per_day=pdays, score=base.get('score'), seed=base.get('seed'), nest=J.get('nest_compare'),
                     seconds=J.get('seconds'), nest_seconds=J.get('nest_preview_seconds'))
        elif not running:
            lg = os.path.join(f, 'sim.log')
            r['error'] = open(lg, encoding='utf-8', errors='replace').read()[-800:] if os.path.exists(lg) else 'not found'
        if params is None and os.path.exists(os.path.join(f, 'sched_params.json')):
            params = json.load(open(os.path.join(f, 'sched_params.json'), encoding='utf-8'))
        rows.append(r)
    return dict(compare_id=cid, running=any(r['running'] for r in rows), rows=rows, params=params)


def list_compares():
    d = os.path.join(DATA_DIR, 'compares')
    return sorted(os.listdir(d), reverse=True)[:30] if os.path.isdir(d) else []


def sim_status(sid=None):
    sid = os.path.basename(sid or _SIM['id'] or '')
    if not sid:
        return dict(running=False, sim_id=None)
    folder = os.path.join(DATA_DIR, 'sims', sid)
    running = _SIM['id'] == sid and _SIM['proc'] is not None and _SIM['proc'].poll() is None
    out = dict(sim_id=sid, running=running)
    js = os.path.join(folder, 'simulation.json')
    if not running and os.path.exists(js):
        out['result'] = json.load(open(js, encoding='utf-8'))
        out['params'] = json.load(open(os.path.join(folder, 'sched_params.json'), encoding='utf-8'))
    elif not running:
        lg = os.path.join(folder, 'sim.log')
        out['error'] = open(lg, encoding='utf-8', errors='replace').read()[-1500:] if os.path.exists(lg) else 'not found'
    return out


def list_sims():
    d = os.path.join(DATA_DIR, 'sims')
    return sorted(os.listdir(d), reverse=True)[:30] if os.path.isdir(d) else []


# ---------------- run ----------------
def _sub_once(src, old, new, label):
    n = src.count(old) if isinstance(old, str) else len(old.findall(src))
    if n != 1:
        raise RuntimeError(f'The runner script changed: "{label}" not found exactly once ({n}). The app needs an update.')
    return src.replace(old, new) if isinstance(old, str) else old.sub(lambda m: new, src)


def _alive(p):
    return p is not None and p.poll() is None


def busy():
    """what runs now (the stop / update scripts check this before they end the app): build, simulation, compare, redraw,
    one-day sheet"""
    out = dict(run=_alive(_STATE['proc']), sim=_alive(_SIM['proc']), compare=any(_alive(p) for p in list(_CMP['procs'].values())),
               redraw=_REDRAW.locked(), day_sheet=_DAY_RUNS > 0, manual=_manual_running(), dxf=_dxf_running(),
               free_nest=_free_running())
    out['busy'] = any(out.values())
    return out


def _dxf_running():
    from . import nesting
    return nesting.dxf_running()


def _free_running():
    from . import free_nest
    return free_nest.running()


def _manual_running():
    from . import manual_plan
    return manual_plan.running()


def status():
    p = _STATE['proc']
    running = _alive(p)
    log = ''
    if _STATE['log'] and os.path.exists(_STATE['log']):
        log = open(_STATE['log'], encoding='utf-8', errors='replace').read()[-15000:]
    return dict(running=running, run_id=_STATE['run_id'], started=_STATE['started'], log=log, progress=progress(log) if running else '',
                elapsed_s=int((dt.datetime.now() - dt.datetime.fromisoformat(_STATE['started'])).total_seconds()) if running and _STATE['started'] else None,
                runs=[r for r in reversed(read_csv(RUNS_CSV)[1]) if r.get('status') != 'deleted'][:30])


def progress(log):
    """#377 where a running build is: its last step or nesting line (run_thu 'step: ', nesting.progress 'nesting: '), as said there."""
    m = re.findall(r'^(?:step|nesting): (.+)$', log, re.M)
    return m[-1].strip() if m else ''


def start(cfg, did, mode, per_day, start_date, first, nesting, weights='balanced', tracker_id=None, scenario=None,
          nest_vals=None, db_conn=None, lead_days=4, sheet=None, per_day_units=None, snapshot_from=None,
          plan_method=None, nest_method=None, build_days=None, manual_days=None, batch_picks=None, nest_of=None, fit=None,
          replan=None):
    """mode 'auto' (default in the app) = the scheduler decides the days (delivery dates / complete sets / sheet use,
    Beda 02-12 11:35); 'sets' / 'sheets' = the fixed per-day split of the demand-file runner. snapshot_from = the
    preview folder whose backlog files and pinned scheduler this build reuses (Generate nesting). nest_of (#429) = the run
    id of the plan this build nests (Generate nesting): when that plan is accepted, a done nesting is linked to it.
    replan (ADR 0072, replan_plan) = dict(of, frozen): the build is a re-plan of the accepted plan `of`."""
    with _LOCK:
        p = _STATE['proc']
        if _alive(p):
            raise RuntimeError('A plan is being built now; wait until it finishes')
        if _free_running():          # #378 the 2-core server nests one thing at a time
            raise RuntimeError('A free nesting is running (Planning > Free nesting); wait until it finishes')
        try: reap_excel(cfg)
        except Exception as e: print('Excel cleanup failed (the build goes on):', e)
        if not snapshot_from:
            try:     # spec #124: the backlog is what the machines did, read now (a stale one would cut parts twice)
                live = pull_actuals(cfg)
            except RuntimeError as e:
                raise ValueError(f'{e}. The actual cuts come from the machines there: the plan waits for it')
            wait = ', '.join(w['plan_id'] for w in pending_actuals())
            if wait:
                raise ValueError((f'Bring the accepted plan {wait} onto the machines in Production Control first (Machine plan '
                                  '-> From Planning): its actual cuts come from there' if live is not None else
                                  f'Enter the actual cuts of the accepted plan {wait} first (Plans -> that plan -> Actual cuts)') +
                                 ' and its open units are the backlog of this plan')
        pv = preview(cfg, did, sheet)
        if not pv['ok']:
            raise ValueError('The demand file has errors: ' + ' | '.join(pv['errors']))
        sd = dt.date.fromisoformat(start_date)
        if sd.weekday() == 4:
            raise ValueError('The first plan day is a Friday (day off). Pick another day')
        per_day = int(per_day or 0) if mode != 'auto' else 0
        plan_method = plan_method_value(plan_method) if mode == 'auto' else None
        nest_method = nest_method_value(nest_method)
        nenv = nest_method_env(cfg, nest_method)
        build_days = build_days_value(build_days) if mode == 'auto' else None
        if plan_method == 'manual':      # D190: refused before the plan folder is made
            from .manual_plan import layout_value
            manual_days = layout_value(manual_days)
        fit = fit_value(cfg, plan_method, fit) if mode == 'auto' else None      # ADR 0067: refused before the plan folder is made
        if snapshot_from and build_days and build_days != build_days_value(None):
            # D082: a nesting range = days the preview built (never a day the preview does not have)
            have = {d for _, d in built_days(snapshot_from)}
            if build_days['mode'] != 'dates' or not set(build_days['dates']) <= have:
                raise ValueError('Nesting days must be days of the plan: ' + ', '.join(sorted(have)))
        if mode not in ('auto', 'sets', 'sheets') or (mode != 'auto' and (per_day <= 0 or per_day > 1000)):
            raise ValueError('Invalid mode or per-day number')
        models = {r['model'] for r in pv['rows'] if r['sets'] > 0}
        first = [m for m in first if m in models]
        prev = (_folder_json(snapshot_from, 'app_run_params.json') or {}) if snapshot_from else None
        machines = plan_machines(prev)      # #256: read before anything is saved; a nested build keeps its preview's
        if nesting and nest_vals:      # Beda 02-12 13:16: nesting choices of this plan -> nest_settings.json, read by the build
            from . import nest_settings
            nest_settings.save(cfg, nest_vals, busy=False, conn=db_conn)
        src_dir = cfg['runner_dir']
        for f in cfg['runner_files']:
            if not os.path.exists(os.path.join(src_dir, f)):
                raise FileNotFoundError(f'Runner script not found: {f}')
        # ADR 0032: the day the backlog is read (a nested build keeps its preview's)
        as_of = backlog_as_of(prev) if snapshot_from else dt.date.today()
        orig = os.path.basename(did).split('__', 1)[-1]
        stem = re.sub(r'[^\w-]', '', os.path.splitext(orig)[0].replace(' ', ''))[:20] or 'demand'
        now = dt.datetime.now()
        run_id = 'R' + now.strftime('%Y%m%d-%H%M%S')
        folder = os.path.join(cfg['library_root'], '90_Plans', f"TX_APP_{now:%Y-%m-%d_%H%M%S}_{stem}")
        os.makedirs(os.path.join(folder, 'input'))
        shutil.copy(_demand_path(did), os.path.join(folder, 'input', orig))           # as received
        _write_demand(did, pv, os.path.join(folder, 'input', 'pLAN 1.xlsx'))           # the runner reads input/pLAN 1.xlsx
        for f in cfg['runner_files']:
            shutil.copy(os.path.join(src_dir, f), folder)
        # run parameters (exact replacements in this folder's copy only)
        rt = open(os.path.join(folder, 'run_thu.py'), encoding='utf-8').read()
        rt = _sub_once(rt, re.compile(r"PLAN_ISSUE='\d\d-[A-Z][a-z]{2}-\d{4}'"), f"PLAN_ISSUE='{now:%d-%b-%Y}'", 'PLAN_ISSUE')
        nn = open(os.path.join(folder, 'nonest.py'), encoding='utf-8').read()
        if nesting:     # nesting = the adopted hybrid engine of the ONE build (D060), not the old rectangle engine
            nn = _sub_once(nn, "if NEST: nesting.ENGINE = 'maxrects'", "if NEST: pass                     # app: engine of the build = hybrid (D060)", 'NEST engine')
            nn = _sub_once(nn, "if k.startswith(('Nesting engine', 'True-shape', 'Sparrow', 'spyrrow')):", "if not NEST and k.startswith(('Nesting engine', 'True-shape', 'Sparrow', 'spyrrow')):", 'engine label')   # keep the build's own engine rows
            nn = _sub_once(nn, "'nesting = old rectangle engine (MaxRects), no pull-ahead' if NEST", "'nesting = library engine (NR15 hybrid, D060), pull-ahead ' + ('on' if os.environ.get('PULL_AHEAD') == '1' else 'off') if NEST", 'mode label')
        tracker_file = None
        if mode == 'auto':
            if tracker_id:
                shutil.copy(_tracker_path(cfg, tracker_id), os.path.join(folder, 'input', 'tracker.xlsx')); tracker_file = 'input/tracker.xlsx'
            shutil.copy(os.path.join(cfg['scheduler_dir'], 'make_demand.py'), os.path.join(folder, 'make_demand.py'))   # scheduler adapter
            wpf = None
            if pv.get('kind') == 'weekly_plan':
                wpf = 'input/weekly_plan.xlsx'; shutil.copy(_demand_path(did), os.path.join(folder, wpf))
            SP = sched_params(cfg, start_date, first, weights, tracker_file, scenario, lead_days, wpf, per_day_units, plan_method, build_days,
                              manual_days, fit)
            if wpf: SP['weekly_sheet'] = pv['weekly']['sheet']        # the week sheet Beda picked (D069)
            json.dump(SP, open(os.path.join(folder, 'sched_params.json'), 'w', encoding='utf-8', newline='\n'), indent=1, ensure_ascii=False)
            # release item 6: the day target is the scheduler's planned complete sets of that day (not a fixed 30)
            nn = _sub_once(nn, "\"if U['SET'][2 + k] != min(SETS_PER_DAY, int(SETS.sets.sum()) - SETS_PER_DAY * k):\"",
                           "\"if U['SET'][2 + k] != int(SETS[SETS.day == d].sets.sum()):\"", 'item 6 target')
            nn = _sub_once(nn, "('mrow.get(m, [None] * 7)[6]', 'mrow.get(m, [None] * 99)[3 + len(DAYS)]'),",
                           "('mrow.get(m, [None] * 7)[6]', 'mrow.get(m, [None] * 99)[3 + len(DAYS)]'),\n        (\"res[6].append((d, 'complete sets', U['SET'][2 + k], 'target', SETS_PER_DAY))\", \"res[6].append((d, 'complete sets', U['SET'][2 + k], 'target (scheduler)', int(SETS[SETS.day == d].sets.sum())))\"),",
                           'item 6 message')
            # the day range is known only after the scheduler ran: title text from schedule_report.json
            rt = _sub_once(rt, "print(open(os.path.join(HERE, f'{NAME}_{VER}_day_grouping.txt'), encoding='utf-8').read())\n",
                           "print(open(os.path.join(HERE, f'{NAME}_{VER}_day_grouping.txt'), encoding='utf-8').read())\n"
                           "import datetime as _dt; _R = json.load(open(os.path.join(HERE, 'schedule_report.json'), encoding='utf-8')); _W = set(_R.get('workshop_days') or [x['day'] for x in _R['per_day']]); _D = [_dt.date.fromisoformat(x['date']) for x in _R['per_day'] if x['day'] in _W]\n"
                           "env['PLAN_DAYTXT'] = f'{_D[0]:%a %d-%b-%Y}' + (f' to {_D[-1]:%a %d-%b-%Y}' if len(_D) > 1 else '')\n", 'day text')
        else:
            md = open(os.path.join(folder, 'make_demand.py'), encoding='utf-8').read()
            md = _sub_once(md, re.compile(r'^SETS_PER_DAY = \d+; START = dt\.date\(\d+, \d+, \d+\)$', re.M),
                           f'SETS_PER_DAY = {per_day if mode == "sets" else 30}; START = dt.date({sd.year}, {sd.month}, {sd.day})', 'SETS_PER_DAY / START')
            md = _sub_once(md, re.compile(r'^FIRST = \[[^\]]*\]', re.M), 'FIRST = ' + json.dumps(first), 'FIRST')
            open(os.path.join(folder, 'make_demand.py'), 'w', encoding='utf-8', newline='\n').write(md)
        open(os.path.join(folder, 'run_thu.py'), 'w', encoding='utf-8', newline='\n').write(rt)
        open(os.path.join(folder, 'nonest.py'), 'w', encoding='utf-8', newline='\n').write(nn)
        if mode == 'auto':
            daytxt = f"from {sd:%a %d-%b-%Y}"           # replaced by the scheduler's real day range during the run
        elif mode == 'sets':
            ndays = math.ceil(pv['total_sets'] / per_day); days = work_days(sd, ndays)
            daytxt = f"{days[0]:%a %d-%b-%Y}" + (f" to {days[-1]:%a %d-%b-%Y}" if len(days) > 1 else '')
        else:
            daytxt = f"from {sd:%a %d-%b-%Y}"
        wtag = plan_method
        name = ((f"{stem}_{wtag}-{nest_method}{build_days_tag(build_days)}" if mode == 'auto' else f"{stem}_{per_day}{'sets' if mode == 'sets' else 'sheets'}") +
                ('_replan' if replan else '') + ('_nest' if nesting else ''))
        env = engine_env(PLAN_NAME=name, PLAN_DAYTXT=daytxt, NEST='1' if nesting else '0', PULL_AHEAD='1' if nesting else '0')
        if nesting: env.update(nenv)                   # D080: the nesting method's engine switches (env > nest_settings.json)
        if nesting and not os.environ.get('NEST_CACHE'):
            os.makedirs(NEST_CACHE_DIR, exist_ok=True); env['NEST_CACHE'] = NEST_CACHE_DIR   # D082 shared by every build
        env['NEST_METHOD'] = nest_method               # D081: the preview build's rough nest uses the same method
        env.update(_batch_setup(folder, snapshot_from, batch_picks))    # D211 batch per model
        if mode == 'sheets':
            env['SHEETS_PER_DAY'] = str(per_day)
        if machines:
            env['PLAN_MACHINES'] = json.dumps(machines, sort_keys=True)
        from . import nest_settings
        json.dump(dict(run_id=run_id, demand=orig, mode=mode, per_day=per_day, nest_settings=nest_settings.read(cfg)['values'] if nesting else None, weights=weights if mode == 'auto' else None,
                       tracker=tracker_id if mode == 'auto' else None, scenario=scenario if mode == 'auto' else None,
                       start_date=start_date, priority_first=first, nesting=bool(nesting), plan_name=name, day_text=daytxt,
                       runner_source=os.path.relpath(src_dir, cfg['library_root']), created=now.isoformat(timespec='seconds'),
                       demand_id=did, lead_days=lead_days, sheet=sheet, per_day_units=per_day_units, nest_vals=nest_vals,
                       plan_method=plan_method, nest_method=nest_method, nest_env=nenv if nesting else None, build_days=build_days,
                       manual_days=SP.get('manual_days') if mode == 'auto' else None, batch_picks=batch_picks or None,
                       **({'fit': fit} if fit else {}),               # ADR 0067: kept for a rebuild (Generate nesting, batch picks)
                       **({'replan': replan} if replan else {}),      # ADR 0072: the accepted plan it plans again and the day that plan keeps
                       snapshot_from=os.path.relpath(snapshot_from, cfg['library_root']) if snapshot_from else None,
                       backlog_as_of=as_of and as_of.isoformat(), machines=machines, nest_of=nest_of),
                  open(os.path.join(folder, 'app_run_params.json'), 'w', encoding='utf-8', newline='\n'), indent=1, ensure_ascii=False)
        # rolling carry-over (Beda 03-12): open units of older plans. A failure stops the build (a plan without its
        # backlog would lose units); Generate nesting reuses the preview's files and pinned scheduler (audit 03-12)
        try:
            _write_backlog(cfg, folder, snapshot_from, as_of, replan)
            if snapshot_from and os.path.isdir(os.path.join(snapshot_from, '_scheduler')):
                shutil.copytree(os.path.join(snapshot_from, '_scheduler'), os.path.join(folder, '_scheduler'))
        except Exception:
            shutil.rmtree(folder, ignore_errors=True)
            raise
        log = os.path.join(folder, 'app_run.log')
        lf = open(log, 'w', encoding='utf-8')
        cmd, kw = background([cfg['python'], '-u', 'run_thu.py', 'v1'])
        proc = subprocess.Popen(cmd, cwd=folder, env=env, stdout=lf, stderr=subprocess.STDOUT, **kw)
        _STATE.update(run_id=run_id, proc=proc, log=log, started=now.isoformat(timespec='seconds'), folder=folder)
        row = dict(run_id=run_id, created_at=now.isoformat(timespec='seconds'), demand_file=orig,
                   mode=mode, per_day=per_day, start_date=start_date, priority_first=' '.join(first), nesting='yes' if nesting else 'no',
                   folder=os.path.relpath(folder, cfg['library_root']), status='running', exit_code='', seconds='', excel='')
        append_row(RUNS_CSV, RUN_COLS, row)
        xl = os.path.join(folder, f'Cutting_Plan_TX_{name}_v1.xlsx')

        def wait():
            t0 = time.time(); rc = proc.wait(); lf.close()
            ck = os.path.join(folder, f'{name}_v1_release_check.txt')
            # D082: a nesting build is scheduled as its preview (a D211 new-batch build moves days on purpose: not compared)
            st, err, rel = finish_status(rc, xl, ck, log, os.path.join(snapshot_from, '_run', 'plan', 'sched.json') if snapshot_from and nesting else None,
                                         os.path.join(folder, '_run', 'plan', 'sched.json'))
            update_row(RUNS_CSV, RUN_COLS, 'run_id', run_id, dict(status=st, exit_code=str(rc), seconds=str(int(time.time() - t0)),
                                                                  excel=os.path.relpath(xl, cfg['library_root']) if os.path.exists(xl) else '',
                                                                  release=rel, error=err))
            if st == 'done' and nest_of:     # #429: the nesting of an accepted plan (its row reads done now): its pieces cut ahead go on that plan
                try: link_nests(cfg, nest_of)
                except Exception as e:
                    update_row(RUNS_CSV, RUN_COLS, 'run_id', run_id, dict(error=f'nested, but its pieces cut ahead are not recorded on plan {nest_of}: {e}'))
            end_excel_helper(cfg)
        threading.Thread(target=wait, daemon=True).start()
        return dict(run_id=run_id, folder=row['folder'])


def _sha(p):
    import hashlib
    return hashlib.sha256(open(p, 'rb').read()).hexdigest() if p and os.path.exists(p) else None


def _same_days(preview_sched, own_sched):
    """D082: every day of the nested build is scheduled exactly as in its preview (a nesting range = some of its days)"""
    try:
        pv, own = json.load(open(preview_sched, encoding='utf-8')), json.load(open(own_sched, encoding='utf-8'))
    except (OSError, ValueError):
        return False
    return bool(own) and all(d in pv and pv[d] == own[d] for d in own)


def finish_status(rc, xl, ck, log, preview_sched=None, own_sched=None):
    """-> (status, error, release line) of a finished build (audit 03-12: a release check that stopped left 'done').
    done = plan file + a release verdict that is OK; release_failed = the verdict is not OK, or the check gave none;
    failed = the build stopped. A nesting build whose schedule differs from its preview is release_failed too."""
    rel = next((l.strip() for l in open(ck, encoding='utf-8', errors='replace') if l.startswith('RELEASE')), '') if os.path.exists(ck) else ''
    tail = ''
    if log and os.path.exists(log):
        tail = ' | '.join(x.strip() for x in open(log, encoding='utf-8', errors='replace').read().splitlines()[-6:] if x.strip())[-600:]
    if rc != 0 or not os.path.exists(xl):
        return 'failed', f'build stopped (exit {rc}): {tail}', rel
    if not rel:
        return 'release_failed', f'the release check gave no verdict: {tail}', ''
    if 'OK' not in rel or 'BLOCKED' in rel:
        return 'release_failed', rel, rel
    if preview_sched and _sha(preview_sched) and not _same_days(preview_sched, own_sched):
        return 'release_failed', 'the nested plan is not scheduled like its preview (same inputs must give the same days)', rel
    return 'done', '', rel


_ACCEPT_LOCK = threading.Lock()      # one accept at a time: a retry that comes while the first still runs waits for it
ACCEPTED_JSON = 'accepted.json'      # in the plan folder: who asked (request_id) and what the accept recorded


def accept_plan(cfg, rel, conn, request_id=None):
    """Beda accepts a plan as the one being cut: its units become open demand and the backlog it took is settled.
    An app plan (scheduler, auto) whose release check is OK, with or without nesting (#429, ADR 0046: the plan first, the
    nesting after it, linked to it by nest_of). One accepted record per plan.
    request_id (the Idempotency-Key Production Control sends, audit DEBT-22): the same request sent again, after its
    answer was lost to a timeout, gets the first answer back with already=True; any other second accept is refused."""
    rid = (request_id or '').strip()[:100] or None
    with _ACCEPT_LOCK:
        return _accept_plan(cfg, rel, conn, rid)


def _accept_plan(cfg, rel, conn, rid):
    from . import backlog
    from .db import _atomic_write
    xl = plan_file(cfg, rel)
    folder = os.path.dirname(xl)
    p = _folder_json(folder, 'app_run_params.json')
    if p is None:
        raise ValueError('Only a plan built by the app can be accepted')
    done = os.path.join(folder, ACCEPTED_JSON)
    if rid and os.path.exists(done) and backlog.is_accepted(conn, p['run_id']):
        try:
            with open(done, encoding='utf-8') as f:
                was = json.load(f)
        except (OSError, ValueError):
            was = {}
        if was.get('request_id') == rid and was.get('plan_id') == p['run_id'] and isinstance(was.get('result'), dict):
            return dict(was['result'], already=True)
    src, week = _accept_guards(xl, folder, p)
    # PLN-1 (ADR 0030): another accepted plan of the same week (a second preview, or D082 another day range of the same
    # preview), or a backlog that changed since the build, is refused in the accept's own transaction
    res = backlog.after_release(conn, p['run_id'], folder, src, check=True, week=week, future=_futures_of(cfg, conn, p),
                                replan=_replan_ctx(cfg, conn, p.get('replan')))
    try:            # #429: nestings made before the accept (the accept is committed: a failure here is told, not raised)
        res['pieces'] += link_nests(cfg, p['run_id'], conn)
    except Exception as e:
        res['pieces_error'] = f'its nesting\'s pieces cut ahead are not recorded: {e}'
    try:            # the accept is recorded; this note only lets the same request be answered again
        _atomic_write(done, json.dumps(dict(request_id=rid, plan_id=p['run_id'], result=res, at=dt.datetime.now().isoformat(timespec='seconds')),
                                       ensure_ascii=False).encode('utf-8'))
    except OSError as e:
        print('accepted.json not written:', e)
    return res


def _accept_guards(xl, folder, p):
    """the plan's own reasons it cannot be accepted (ValueError) -> (its source = demand file / week sheet, the same when
    the week sheet is known else None)"""
    if (p.get('mode') or 'auto') != 'auto':
        raise ValueError('Only a plan built by the scheduler (auto) can be accepted')
    m = re.fullmatch(r'Cutting_Plan_TX_(.+)\.xlsx', os.path.basename(xl))
    ck = os.path.join(folder, f'{m.group(1)}_release_check.txt') if m else ''
    rel_line = next((l.strip() for l in open(ck, encoding='utf-8', errors='replace') if l.startswith('RELEASE')), '') if ck and os.path.exists(ck) else ''
    if 'OK' not in rel_line or 'BLOCKED' in rel_line:
        raise ValueError(f'The release check is not OK ({rel_line or "no check"})')
    # D184: a build of later days of the week without the days before them: the pieces those days cut for its units are in no
    # file (cut_on_earlier_day.csv of the build), so cutting from it alone would leave the units short
    early = read_csv(os.path.join(folder, 'cut_on_earlier_day.csv'))[1]
    if early:
        n = sum(int(float(r.get('qty') or 0)) for r in early); ds = ', '.join(sorted({r.get('cut_day') or '' for r in early}))
        raise ValueError(f'This plan is cut out of the week plan without its earlier days: {n} pieces of its units are cut on {ds} in the week plan '
                         '(pull-ahead) and are in no file. Generate nesting from the first day of the week up to these days, and accept that plan')
    sheet = _week_sheet(folder, p)
    src = (p.get('demand') or '') + (f' / {sheet}' if sheet else '')
    if p.get('nest_of'):    # #429: a nesting made on a plan is never accepted itself: the plan is, its nesting is linked to it
        raise ValueError(f"This is the nesting of plan {p['nest_of']}: accept that plan (Accept plan on it); its open units, actual "
                         'cuts and pieces cut ahead are recorded there')
    return src, (src if sheet else None)


def nests_of(cfg, run_id):
    """#429: the done nesting builds of plan run_id (Generate nesting on it), oldest first -> [(run id, folder, [ISO days])].
    A nested plan is never nested again (_built_params), so the plan itself has no pieces of its own to keep."""
    out = []
    for r in read_csv(RUNS_CSV)[1]:
        if r.get('status') != 'done' or r.get('nesting') != 'yes' or not r.get('folder'): continue
        folder = os.path.join(cfg['library_root'], r['folder'])
        if (_folder_json(folder, 'app_run_params.json') or {}).get('nest_of') == run_id:
            out.append((r['run_id'], folder, [d for _, d in built_days(folder)]))
    return sorted(out, key=lambda x: x[0])


def link_nests(cfg, run_id, conn=None):
    """#429 (ADR 0046): an accepted plan's done nestings -> its pieces cut ahead (backlog.record_nest_pieces). Nothing when the
    plan is not accepted (its accept links them). -> pieces rows recorded"""
    from . import backlog, db
    c = conn or db.connect()
    try:
        if conn is None: db.migrate(c)
        if not backlog.is_accepted(c, run_id): return 0
        if backlog.taken_by_later(c, run_id):
            raise ValueError(f'a later plan already took the backlog of plan {run_id}: its pieces cut ahead stay as they were')
        return backlog.record_nest_pieces(c, run_id, nests_of(cfg, run_id))
    finally:
        if conn is None: c.close()


def accept_check(cfg, rel, conn):
    """would an accept of this plan go through now? -> {ok, reason}: the accept's own checks, read only (the approval card
    of Production Control asks before it offers the accept; the accept checks again)"""
    from . import backlog
    try:
        xl = plan_file(cfg, rel); folder = os.path.dirname(xl)
        p = _folder_json(folder, 'app_run_params.json')
        if p is None:
            raise ValueError('Only a plan built by the app can be accepted')
        week = _accept_guards(xl, folder, p)[1]
        if backlog.is_accepted(conn, p['run_id']):
            raise ValueError('This plan is already accepted')
        why = backlog.accept_refusal(conn, p['run_id'], folder, week, _futures_of(cfg, conn, p), _replan_ctx(cfg, conn, p.get('replan')))
    except (ValueError, KeyError, OSError) as e:      # a plan folder it cannot read is a reason too, never a 500
        why = str(e) if isinstance(e, ValueError) else f'The plan cannot be read ({e})'
    return dict(ok=not why, reason=why or None)


def _week_sheet(folder, p):
    """the week sheet a build read: the one picked, else the newest the scheduler took (sched_params.json, D069)"""
    return p.get('sheet') or (_folder_json(folder, 'sched_params.json') or {}).get('weekly_sheet')


def _accepted(cfg, rel, conn):
    """(plan folder, run id) of an app plan, from its Excel path. #429: the nesting of an accepted plan answers for that plan
    (its folder and id: one record of open units and actual cuts)."""
    from . import backlog
    xl = plan_file(cfg, rel)
    p = _folder_json(os.path.dirname(xl), 'app_run_params.json')
    if p is None:
        raise ValueError('Only a plan built by the app has actual cuts')
    if p.get('nest_of') and p.get('snapshot_from') and backlog.is_accepted(conn, p['nest_of']):
        return os.path.join(cfg['library_root'], p['snapshot_from']), p['nest_of']
    return os.path.dirname(xl), p['run_id']


def excel_of_run(cfg, run_id):
    """the plan Excel (relative to library_root) of an app run: from app_runs.csv, else from the plan folders'
    app_run_params.json (a builds row may be gone)"""
    for r in read_csv(RUNS_CSV)[1]:
        if r.get('run_id') == run_id and r.get('excel'):
            return r['excel']
    import glob
    for pj in glob.glob(os.path.join(cfg['library_root'], '90_Plans', '*', 'app_run_params.json')):
        try:
            if json.load(open(pj, encoding='utf-8')).get('run_id') != run_id:
                continue
        except Exception:
            continue
        xs = [x for x in glob.glob(os.path.join(os.path.dirname(pj), 'Cutting_Plan*.xlsx')) if not os.path.basename(x).startswith('~$')]
        if xs:
            return os.path.relpath(max(xs, key=os.path.getmtime), cfg['library_root'])
    return None


def pull_actuals_quietly(cfg, only=None, conn=None):
    """pull_actuals for a screen: never fails the page -> the reason it could not read the machines, else None"""
    try:
        pull_actuals(cfg, only, conn)
        return None
    except Exception as e:      # a page shows the last saved cuts and says why they may be old
        return str(e)


def plan_actuals(cfg, rel, conn, live=False):
    """the Actual cuts table of an accepted plan (empty rows = not accepted); live = read the machines first"""
    from . import backlog
    folder, rid = _accepted(cfg, rel, conn)
    live_error = pull_actuals_quietly(cfg, rid, conn) if live else None
    out = backlog.actuals(conn, rid, folder)
    out['accepted'] = bool(out['rows'])
    out['live_error'] = live_error
    rp = conn.execute('SELECT plan_id, kept_until FROM plan_replans WHERE replaced_by=?', (rid,)).fetchone()
    if rp:      # ADR 0072: Production Control brings a re-plan onto the machines from the day after the one that plan keeps
        out['replan'] = dict(of=rp[0], kept_until=rp[1])
    return out


def save_actuals(cfg, rel, cuts, conn, by='Beda'):
    from . import backlog
    _, rid = _accepted(cfg, rel, conn)
    return backlog.set_actuals(conn, rid, cuts or [], by)


def nest_existing(cfg, rel, db_conn=None, nest_vals=None, nest_method=None, days=None):
    """Beda 03-12 two-step flow: the plan is built first without nesting (scheduler only, fast); 'Generate nesting'
    builds the same plan again with nesting, from the same inputs (app_run_params.json). Same inputs = same days.
    Until the engine's nest_plan.py lands this is a full rebuild with NEST=1. days (D082) = ISO dates of the plan to
    nest (default: every day the preview built). D184: each of them is that day of the preview's plan (the week): it takes
    pieces of any later day of the week and has lost what the earlier days take, nested or not."""
    xl = plan_file(cfg, rel)
    folder = os.path.dirname(xl); p = _built_params(folder)
    if db_conn is not None:              # #429: an accepted plan is nested while it is cut, not once the next plan took its backlog
        from . import backlog
        if backlog.taken_by_later(db_conn, p['run_id']):
            raise ValueError('A later plan already took the backlog of this plan: it is cut, there is nothing left to nest')
    return _rebuild(cfg, folder, p, True, nest_vals=nest_vals or p.get('nest_vals'), db_conn=db_conn,
                    nest_method=nest_method or p.get('nest_method'), build_days=_nest_days(folder, p.get('build_days'), days),
                    batch_picks=p.get('batch_picks'), nest_of=p['run_id'])


def _built_params(folder):
    """app_run_params.json of a preview build that can be built again (Generate nesting, D211 new batch sizes)"""
    p = _folder_json(folder, 'app_run_params.json')
    if p is None:
        raise ValueError('This plan was not built by the app, so its inputs are unknown')
    if p.get('nesting'):
        raise ValueError('This plan already has nesting')
    if not p.get('demand_id'):
        raise ValueError('This plan was built before the two-step flow; build it again from New plan')
    if (p.get('mode') or 'auto') == 'auto' and not p.get('plan_method'):
        raise ValueError('This plan was built before the plan methods (D079); build it again from New plan')
    return p


def _rebuild(cfg, folder, p, nesting, **over):
    """the plan of `folder` built again from its own inputs (p = its app_run_params.json, the same backlog and pinned
    scheduler), with nesting or not; `over` = the start() arguments that change (demand_id and start_date too)"""
    kw = dict(weights=p.get('weights') or 'balanced', tracker_id=p.get('tracker'), scenario=p.get('scenario'), nest_vals=p.get('nest_vals'),
              lead_days=p.get('lead_days', 4), sheet=p.get('sheet'), per_day_units=p.get('per_day_units'), snapshot_from=folder,
              plan_method=p.get('plan_method'), nest_method=p.get('nest_method'), manual_days=p.get('manual_days'),
              build_days=p.get('build_days'), fit=p.get('fit'), replan=p.get('replan'))
    kw.update(over)
    return start(cfg, kw.pop('demand_id', p['demand_id']), p.get('mode') or 'auto', p.get('per_day'), kw.pop('start_date', p['start_date']),
                 p.get('priority_first') or [], nesting, **kw)


# ---------------- ADR 0072 a re-plan of an accepted plan ----------------
def replan_check(cfg, rel, conn, today=None):
    """ADR 0072: can the accepted plan of this path be re-planned now? -> dict(ok, reason, offer = it is an accepted plan
    of the method Fit the nesting (the action is its own), plan, frozen_day = the day it keeps (its first day still to
    come), first_day = the re-plan's first day (the working day after it), units = what the re-plan would take by the
    cuts last read; replaced_by / kept_until when an accepted re-plan took its later days over). Read only; replan_plan
    checks again."""
    from . import backlog
    folder, rid = _accepted(cfg, rel, conn)
    acc = backlog.is_accepted(conn, rid); fit = (_folder_json(folder, 'app_run_params.json') or {}).get('plan_method') == FIT_METHOD
    by = conn.execute('SELECT replaced_by, kept_until FROM plan_replans WHERE plan_id=?', (rid,)).fetchone()
    day = backlog.frozen_day(folder, today or dt.date.today())
    why = ('Only an accepted plan is planned again: accept it first' if not acc else
           'Only a plan of the method Fit the nesting is planned again' if not fit else
           f'Plan {by[0]} already planned this plan again: re-plan that one' if by else
           'A later plan already took units of this plan: re-plan that one' if backlog.taken_by_later(conn, rid) else
           'This plan has no day still to come: build a new plan' if day is None else None)
    out = dict(ok=not why, reason=why, offer=acc and fit, plan=rid, frozen_day=None, first_day=None, units=None)
    if by:
        out.update(replaced_by=by[0], kept_until=by[1])
    if not why:
        rp = dict(of=rid, frozen=day.isoformat())
        chain = backlog.replan_chain(conn, rid); units = dict.fromkeys(ASSY, 0)
        for b in backlog.open_rows(conn, None, futures(cfg, conn, today, rp)):
            if b['plan_id'] in chain: units[b['assy']] += b['open_units']
        out.update(frozen_day=rp['frozen'], first_day=work_days(day + dt.timedelta(days=1), 1)[0].isoformat(), units=units)
    return out


def replan_plan(cfg, rel, conn):
    """ADR 0072 "Re-plan from recorded production" on an accepted Fit-the-nesting plan: a new plan of its own inputs
    (demand file and week sheet, method and settings; the machines as they are now) from the working day after the
    day it keeps, of the units it has not cut and does not keep (start: the cuts are read first). No nesting: it is a
    plan like any other (Accept, then Generate nesting)."""
    chk = replan_check(cfg, rel, conn)
    if not chk['ok']:
        raise ValueError(chk['reason'])
    folder, rid = _accepted(cfg, rel, conn)
    p = _folder_json(folder, 'app_run_params.json')
    try:
        did = os.path.basename(_demand_path(p.get('demand_id') or ''))
    except FileNotFoundError:        # the upload was deleted: the plan's own copy of it
        with open(os.path.join(folder, 'input', p['demand']), 'rb') as f:
            did = save_upload(p['demand'], f.read())
    days = p.get('build_days') if (p.get('build_days') or {}).get('mode') == 'all' else None      # a range of days is the plan's own
    return _rebuild(cfg, folder, p, False, snapshot_from=None, demand_id=did, start_date=chk['first_day'], db_conn=conn, build_days=days,
                    sheet=_week_sheet(folder, p), replan=dict(of=rid, frozen=chk['frozen_day']))


def _line_days(folder, after=None):
    """{(model, so, mo, assy): {ISO day: units}} of a plan's workshop file on the days after `after` (ISO; None = all),
    with the units it leaves past its week (overflow.csv) under ''"""
    out = {}
    for r in read_csv(os.path.join(folder, 'demand_days.csv'))[1]:
        if after is None or r['date'] > after:
            d = out.setdefault((r['model'], r['so'], r['mo'], r['assy']), {}); d[r['date']] = d.get(r['date'], 0) + int(float(r['units'] or 0))
    for r in read_csv(os.path.join(folder, 'overflow.csv'))[1]:
        d = out.setdefault((r['model'], r['so'], r['mo'], r['assy']), {}); d[''] = d.get('', 0) + int(float(r['units'] or 0))
    return out


def _day_label(iso):
    """an ISO day as the plans name their days ('14-Dec Mon'); '' = the units a plan leaves past its week"""
    return dt.date.fromisoformat(iso).strftime('%d-%b %a') if iso else 'Past the week'


def replan_moved(old, new, frozen):
    """ADR 0072 decision 8: what a re-plan (folder `new`) moved against the accepted plan (folder `old`) on its days after
    the frozen one -> dict(days = per day the units before / after per assembly (date '' = past the week), lines = the
    lines whose days or units changed (before / after = [{date, day, units}]; change: more = units the accepted plan had
    not cut, fewer = units cut ahead, else sooner / later by the day the line ends, days = other days with the same end;
    ends: sooner / later / same = the day the line ends, whatever its units; the lines that end later first, then by
    change in that order), totals (sooner / later = the lines by `ends`: every changed line counts, a line with more or
    fewer units too))."""
    A, B = _line_days(old, frozen), _line_days(new)
    days = {}
    for side, plan in (('before', A), ('after', B)):
        for k, ds in plan.items():
            for d, n in ds.items():
                x = days.setdefault(d, dict(date=d, day=_day_label(d), before={a: 0 for a in ASSY}, after={a: 0 for a in ASSY}))
                x[side][k[3]] = x[side].get(k[3], 0) + n
    end = lambda ds: max((d or '9999' for d, n in ds.items() if n), default='')      # past the week ends last
    cut = lambda ds: [dict(date=d, day=_day_label(d), units=n) for d, n in sorted(ds.items(), key=lambda x: x[0] or '9999')]
    lines, tot = [], dict(lines=0, sooner=0, later=0, more_units=0, fewer_units=0)
    for k in sorted({*A, *B}):
        a, b = A.get(k, {}), B.get(k, {})
        if a == b:
            continue
        ua, ub = sum(a.values()), sum(b.values())
        ends = 'sooner' if end(b) < end(a) else 'later' if end(b) > end(a) else 'same'
        change = 'more' if ub > ua else 'fewer' if ub < ua else 'days' if ends == 'same' else ends
        lines.append(dict(model=k[0], so=k[1], mo=k[2], assy=k[3], units_before=ua, units_after=ub, change=change, ends=ends,
                          before=cut(a), after=cut(b)))
        tot['lines'] += 1; tot['more_units'] += max(0, ub - ua); tot['fewer_units'] += max(0, ua - ub)
        if ends != 'same': tot[ends] += 1
    lines.sort(key=lambda x: -1 if x['ends'] == 'later' else ('more', 'fewer', 'sooner', 'days').index(x['change']))      # stable: by line inside
    return dict(days=sorted(days.values(), key=lambda x: x['date'] or '9999'), lines=lines, totals=tot)


def plan_replan(cfg, rel, conn):
    """ADR 0072 the re-plan side of a plan page -> replan_check (can it be planned again), with
    - replaced_by / replaced_by_path / kept_until when an accepted re-plan took its later days over;
    - of = dict(plan, path, frozen_day, first_day, moved = replan_moved, None while that plan is gone) when the plan is
      itself a re-plan (or the nesting of one: what moved is read from the re-plan itself, since a nesting made for some
      of its days holds only those days), else None."""
    here = os.path.dirname(plan_file(cfg, rel))
    p = _folder_json(here, 'app_run_params.json') or {}
    if p.get('nest_of') and p.get('snapshot_from'):
        here = os.path.join(cfg['library_root'], p['snapshot_from'])
    try:
        out = replan_check(cfg, rel, conn)
    except ValueError as e:         # not a plan of the app
        return dict(ok=False, reason=str(e), offer=False, of=None)
    if out.get('replaced_by'):
        out['replaced_by_path'] = excel_of_run(cfg, out['replaced_by'])
    rp = p.get('replan'); xl = excel_of_run(cfg, rp['of']) if rp else None
    out['of'] = rp and dict(plan=rp['of'], path=xl, frozen_day=rp['frozen'], first_day=p.get('start_date'),
                            moved=replan_moved(os.path.dirname(os.path.join(cfg['library_root'], xl)), here, rp['frozen']) if xl else None)
    return out


# ---------------- D211 batch per model ----------------
def _batch_env(folder):
    """the env of an engine process on a plan folder: its batch size per model (batch_k.json, D211) when it has one"""
    f = os.path.join(folder, 'batch_k.json')
    return {'NEST_BATCH_K': open(f, encoding='utf-8').read()} if os.path.exists(f) else {}


def _batch_setup(folder, snapshot_from, picks):
    """D211: a new build of a plan (Generate nesting, new batch picks) reuses its batch study (same inputs); a plan made
    before D211 (no study) is built again without batches, as it was. picks {model: K} -> batch_picks.json. -> env."""
    if picks: json.dump({str(m): int(k) for m, k in picks.items()}, open(os.path.join(folder, 'batch_picks.json'), 'w', encoding='utf-8', newline='\n'), sort_keys=True)
    if not snapshot_from: return {}
    f = os.path.join(snapshot_from, 'batch_study.json')
    if not os.path.exists(f): return {'BATCH_STUDY': '0'}
    shutil.copy(f, os.path.join(folder, 'batch_study.json'))
    return {}


def plan_batch(cfg, rel):
    """D211 the plan's batch study: per model the options of K (sheets, utilization, scrap, programs), the best K, Beda's
    pick and the K the plan was built with; what the scheduler could not put on one day."""
    folder = os.path.dirname(plan_file(cfg, rel))
    st = _folder_json(folder, 'batch_study.json')
    if st is None: return dict(available=False)
    picks, used = _folder_json(folder, 'batch_picks.json') or {}, _folder_json(folder, 'batch_k.json') or {}
    rep = (_schedule_report(folder) or {}).get('batch') or {}
    nob = lambda o: {k: v for k, v in o.items() if k != 'blocks'}
    models = [dict(model=m, units=r['units'], best_k=r['best_k'], picked=picks.get(m), used_k=used.get(m),
                   options=[nob(o) for o in r['options']], today=nob(r['today'])) for m, r in st.items()]
    return dict(available=True, models=models, split=rep.get('split') or [],
                nested=bool((_folder_json(folder, 'app_run_params.json') or {}).get('nesting')))


def rebatch(cfg, rel, picks):
    """D211: Beda's batch sizes {model: K} (0 / empty = back to the best K) -> the same plan built again (no nesting) with
    them: same demand, days, method and backlog; the new plan is a new folder, as every build."""
    folder = os.path.dirname(plan_file(cfg, rel))
    st = _folder_json(folder, 'batch_study.json')
    if st is None: raise ValueError('This plan has no batch study; build it again from New plan')
    p = _built_params(folder)
    clean = {}
    for m, k in (picks or {}).items():
        if m not in st: raise ValueError(f'{m} is not a model of this plan')
        try: k = int(k)
        except (TypeError, ValueError): raise ValueError(f'{m}: the batch size must be a whole number')
        top = min(int(st[m]['units']), 30)                  # Beda may type any K (D211); a batch above 30 cannot be one day
        if k < 0 or k > top: raise ValueError(f'{m}: the batch size must be 1 to {top} (0 = the best)')
        if k: clean[m] = k
    return _rebuild(cfg, folder, p, False, build_days=_nest_days(folder, p.get('build_days'), None), batch_picks=clean)


def _plan_is_all(folder, pv):
    """D184: is the preview's plan the whole quantity (days after the week end too)? Its build days say so (mode / plan 'all'),
    or its schedule report does (plan_all: chosen days after the week end made the plan every scheduled day)."""
    return 'all' in (pv.get('mode'), pv.get('plan')) or bool((_schedule_report(folder) or {}).get('plan_all'))


def _nest_days(folder, preview_days, days):
    """D082 build days of a Generate nesting: the chosen dates, else every day the preview built. D184: they stay days of
    the preview's plan: the whole quantity when the preview made it ('plan': 'all'), else the week."""
    pv = preview_days or {}
    plan = {'plan': 'all'} if _plan_is_all(folder, pv) else {}
    if days: return {'mode': 'dates', 'dates': list(days), **plan}
    if pv.get('mode') in (None, 'week'): return preview_days
    return {'mode': 'dates', 'dates': [d for _, d in built_days(folder)], **plan}


# ---------------- one-day Excel ----------------
def day_excel(cfg, rel, day):
    """Beda's 'tomorrow's sheet only': the plan folder's make_day.py (Excel COM) on a delivered plan."""
    src = os.path.join(cfg['library_root'], rel)
    if not inside(os.path.join(cfg['library_root'], '90_Plans'), src) or not os.path.exists(src):
        raise FileNotFoundError(rel)
    if not re.fullmatch(r'\d\d-[A-Z][a-z]{2} [A-Z][a-z]{2}', day):
        raise ValueError('Invalid day name')
    folder = os.path.dirname(src)
    md = os.path.join(folder, 'make_day.py')
    if not os.path.exists(md):
        md = os.path.join(cfg['runner_dir'], 'make_day.py')
    outdir = os.path.join(DATA_DIR, 'day_exports'); os.makedirs(outdir, exist_ok=True)
    base = os.path.splitext(os.path.basename(src))[0]
    # audit 03-12: two plans with the same file name in different folders shared one export. The key = the plan's own
    # folder and the content hash of its Excel, so a day sheet always comes from the plan asked for.
    import hashlib
    tag = hashlib.sha256((os.path.normcase(os.path.relpath(folder, cfg['library_root'])) + '|' + (_sha(src) or '')).encode()).hexdigest()[:12]
    out = os.path.join(outdir, f"{base}_{tag}_{day.replace(' ', '_')}.xlsx")
    if os.path.exists(out):
        return out
    global _DAY_RUNS
    with _LOCK: _DAY_RUNS += 1
    try:
        r = subprocess.run([cfg['python'], md, src, day, out], cwd=folder, capture_output=True, text=True, timeout=600,
                           env=engine_env(), creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    finally:
        with _LOCK: _DAY_RUNS -= 1
        threading.Thread(target=end_excel_helper, args=(cfg,), daemon=True).start()     # the sheet does not wait for it
    if r.returncode != 0 or not os.path.exists(out):
        raise RuntimeError('Could not make the one-day sheet: ' + (r.stderr or r.stdout)[-400:])
    return out


# ---------------- D081 rough nesting preview of a built plan ----------------
_REDRAW = threading.Lock()


def _preview_inputs(folder):
    pl = os.path.join(folder, '_run', 'plan')
    return pl, all(os.path.exists(os.path.join(pl, n)) for n in ('L_rates.pkl', 'sched.json'))


def redraw_nest_preview(cfg, rel):
    """Beda 03-12 'pictures here': a preview made before the sheet pictures existed has no piece rectangles. Run the rough
    preview again on the plan's own inputs (_run/plan/L_rates.pkl + sched.json, same method, the build's env) and take
    over only the rectangles, when every sheet is the same as before (~20 s, one at a time)."""
    from .db import _atomic_write
    folder = os.path.dirname(plan_file(cfg, rel)); f = os.path.join(folder, 'nest_preview.json')
    if not os.path.exists(f):
        raise ValueError('This plan has no rough nesting preview')
    with open(f, encoding='utf-8') as fh:
        old = json.load(fh)
    if old.get('pictures'):
        return dict(redrawn=False)
    pl, ok = _preview_inputs(folder)
    if not ok:
        raise ValueError('The plan inputs are not kept; build the plan again to see the sheets')
    if not _REDRAW.acquire(blocking=False):
        raise RuntimeError('Another sheet drawing is running; try again in a minute')
    tmp = f + '.redraw.tmp'
    try:
        script = os.path.join(cfg['engine_dir'], 'plan_build', 'plan', 'nest_preview.py')
        try:
            cmd, kw = background([cfg['python'], script, os.path.join(pl, 'L_rates.pkl'), os.path.join(pl, 'sched.json'), old['method'], tmp])
            r = subprocess.run(cmd, cwd=pl, capture_output=True, text=True, timeout=900,
                               env=engine_env(CL_ROOT=cfg['library_root'], **_batch_env(folder)), **kw)
        except subprocess.TimeoutExpired:
            raise RuntimeError('Drawing the sheets took more than 15 minutes and was stopped')
        if r.returncode or not os.path.exists(tmp):
            raise RuntimeError('Drawing the sheets failed: ' + ((r.stdout or '') + (r.stderr or '')).strip()[-400:])
        with open(tmp, encoding='utf-8') as fh:
            new = json.load(fh)
        # the picture must be of THIS preview: every sheet the same (day, machine, sheet, number, contents); only the piece
        # rectangles are taken over, the stored table stays as it was built
        ident = lambda x: {k: x[k] for k in ('day', 'machine', 'mat', 'thk', 'size', 'n', 'of', 'parts')}
        os_, ns_ = old.get('sheets') or [], new.get('sheets') or []
        if len(os_) != len(ns_) or any(ident(a) != ident(b) for a, b in zip(os_, ns_)):
            raise ValueError('The engine gives a different preview now than when this plan was built; build the plan again to see the sheets')
        for a, b in zip(os_, ns_):
            a['rects'] = b['rects']
        old['pictures'] = True
        _atomic_write(f, json.dumps(old, ensure_ascii=False, separators=(',', ':'), default=str).encode('utf-8'))
        return dict(redrawn=True, sheets=len(os_))
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
        _REDRAW.release()


def plan_fit(cfg, rel):
    """ADR 0067 a Fit-the-nesting plan as the operator will meet it: per day the rule's sheets, the units brought
    forward, the rough preview's expected sheets / use / programs / change time and the days that would nest badly
    (the engine's own reading, scheduler/fit_nesting.day_check). available False = a plan of another method."""
    folder = os.path.dirname(plan_file(cfg, rel))
    r = _schedule_report(folder)
    if not r or not r.get('fit'):
        return dict(available=False)
    out = _fit(cfg).day_check(r, _folder_json(folder, 'nest_preview.json'))
    out['available'] = True
    return out


def plan_nest_preview(cfg, rel):
    """nest_preview.json of an app plan folder (written by run_thu.py for a preview build): per expected sheet the day,
    machine, material + thk + size, contents and approx utilization, plus the totals and the expected gap to the final nest."""
    xl = plan_file(cfg, rel)
    f = os.path.join(os.path.dirname(xl), 'nest_preview.json')
    days = [dict(day=d, date=x) for d, x in built_days(os.path.dirname(xl))]      # D082: the days Generate nesting can take
    if not os.path.exists(f):
        return dict(available=False, days=days)
    with open(f, encoding='utf-8') as fh:
        out = json.load(fh)
    out.update(available=True, days=days)
    if not out.get('pictures'):         # an older preview: its pictures can be drawn while its inputs are kept
        out['can_draw'] = _preview_inputs(os.path.dirname(xl))[1]
    return out
