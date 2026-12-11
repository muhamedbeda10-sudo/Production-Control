"""#378 Free nesting (ADR 0039): a free list of Bodor parts and quantities nested, drawn and exported as DXF, with no weekly
plan. The engine does the work (engine/plan_build/plan/free_nest.py: the plan's own rows of the parts, the plan's own
nest); the app keeps the jobs in 97_App/data/free_nest/<id>/ (job.json, job.log, work/, out/) and runs one at a time, in
the background at a lower CPU priority. A job never writes to a plan, the backlog or the machines."""
import datetime as dt, json, math, os, re, shutil, signal, subprocess, tempfile, threading, time
from .common import DATA_DIR, background
from . import main_app, runner
from .library import get_table, model_ids

ROOT = os.path.join(DATA_DIR, 'free_nest')
PARTS_DIR = os.path.join(ROOT, '_parts')
KEEP = 20                       # jobs kept on disk, newest first
MAX_LINES, MAX_QTY, MAX_UNITS = 400, 10000, 1000
PARTS_TIMEOUT_S, JOB_TIMEOUT_S = 120, 3 * 3600
ASSYS = tuple(runner.ASSY)
_JOB = dict(id=None, proc=None, started=None)
_DONE = {}                      # (id, mtime of its result / log) -> the list's row of a finished job (it never changes)
_PARTS = {}                     # (model, library stamp) -> parts: the plan's rows of one unit do not change between two library edits
_PARTS_LOCK = threading.Lock()  # one reading at a time (requests come on the server's threads)
BUSY = dict(run='a plan is being built', sim='a what-if runs', compare='a method comparison runs', redraw='sheets are being redrawn',
            manual='a manual plan session is being prepared', dxf='DXF files are being made')   # runner.busy() keys that hold a nesting


def _script(cfg):
    return os.path.join(cfg['engine_dir'], 'plan_build', 'plan', 'free_nest.py')


def _env(cfg, **extra):
    return runner.engine_env(CL_ROOT=cfg['library_root'], **extra)


def running():
    return runner._alive(_JOB['proc'])


def models(cfg):
    """the library's TX models, for the model pick"""
    return sorted(model_ids(cfg))


def _stamp(cfg):
    """the engine's library pickles as one stamp: a library change (Setup / Library) gives new parts"""
    base = os.path.join(cfg['engine_dir'], 'plan_build')
    return tuple(int(os.path.getmtime(os.path.join(base, f))) for f in ('P.pkl', 'A.pkl', 'B.pkl') if os.path.exists(os.path.join(base, f)))


def parts(cfg, model):
    """{model, parts: [{model, assy, part, thk, mat, size, per_unit, L, W}]}: the Bodor parts of ONE unit of the model, as a plan
    makes them (plan.py). Refused for a model the library does not have."""
    model = str(model or '').strip()
    if model not in model_ids(cfg): raise ValueError(f'{model or "(no model)"} is not a model of the library')
    return dict(model=model, parts=parts_of(cfg, [model])[model])


def parts_of(cfg, models):
    """{model: parts} of library models (checked by the caller): the ones not read since the last library edit are read
    in ONE engine run (the plan's rows of one unit do not change between two library edits)"""
    stamp = _stamp(cfg)
    if all((m, stamp) in _PARTS for m in models): return {m: _PARTS[(m, stamp)] for m in models}
    with _PARTS_LOCK:
        for k in [k for k in _PARTS if k[1] != stamp]: del _PARTS[k]       # read before the last library edit
        missing = [m for m in dict.fromkeys(models) if (m, stamp) not in _PARTS]
        if missing:
            what = ', '.join(missing)
            os.makedirs(PARTS_DIR, exist_ok=True)
            tmp = tempfile.mkdtemp(dir=PARTS_DIR); work = os.path.join(tmp, 'work')
            try:
                try:
                    r = subprocess.run([cfg['python'], _script(cfg), 'parts', work, *missing], cwd=tmp, env=_env(cfg), capture_output=True,
                                       text=True, timeout=PARTS_TIMEOUT_S, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
                except subprocess.TimeoutExpired:
                    raise RuntimeError(f'Reading the parts of {what} took more than {PARTS_TIMEOUT_S // 60} minutes')
                out = os.path.join(work, 'parts.json')
                if r.returncode or not os.path.exists(out):
                    raise RuntimeError(f'Could not read the parts of {what}: ' + ((r.stdout or '') + (r.stderr or '')).strip()[-400:])
                got = json.load(open(out, encoding='utf-8'))
                for m in missing: _PARTS[(m, stamp)] = got.get(m, [])
            finally:
                shutil.rmtree(tmp, ignore_errors=True)
    return {m: _PARTS[(m, stamp)] for m in models}


def _num(v, name, lo, hi, whole=True):
    try: x = float(v)
    except (TypeError, ValueError): raise ValueError(f'{name}: {v!r} is not a number')
    if whole and x != int(x): raise ValueError(f'{name}: {v!r} is not a whole number')
    if not lo <= x <= hi: raise ValueError(f'{name}: {v!r} is not between {lo} and {hi}')
    return int(x) if whole else x


def lines_value(lines):
    """the lines as the engine takes them; the same part twice becomes one line (pieces and whole units added)"""
    if not isinstance(lines, list) or not lines: raise ValueError('Add at least one part to nest')
    if len(lines) > MAX_LINES: raise ValueError(f'At most {MAX_LINES} lines in one free nesting')
    out = {}
    for i, x in enumerate(lines, 1):
        if not isinstance(x, dict): raise ValueError(f'Line {i}: not a part line')
        ln = dict(model=str(x.get('model') or '').strip(), assy=str(x.get('assy') or ''), part=str(x.get('part') or '').strip(),
                  thk=_num(x.get('thk'), f'Line {i} thickness', 0.1, 100, whole=False), mat=str(x.get('mat') or '').strip(),
                  size=str(x.get('size') or '').strip(), qty=_num(x.get('qty'), f'Line {i} pieces', 1, MAX_QTY),
                  units=_num(x.get('units') or 0, f'Line {i} units', 0, MAX_UNITS))
        if not ln['model'] or not ln['part'] or not ln['mat']: raise ValueError(f'Line {i}: model, part and material are needed')
        if ln['assy'] not in ASSYS: raise ValueError(f'Line {i}: assembly {ln["assy"]!r} is not one of {", ".join(ASSYS)}')
        if not re.fullmatch(r'\d{3,4}x\d{3,4}', ln['size']): raise ValueError(f'Line {i}: sheet size {ln["size"]!r} is not like 1220x2440')
        if _add(out, ln)['qty'] > MAX_QTY: raise ValueError(f'{ln["part"]}: more than {MAX_QTY} pieces')
    return list(out.values())


def _line_key(ln):
    return tuple(ln[f] for f in ('model', 'assy', 'part', 'thk', 'mat', 'size'))


def _add(out, ln):
    """ln into {key: line}: two whole-unit lines of one part add their units; with loose pieces the line is loose -> the line"""
    k = _line_key(ln)
    if k not in out: out[k] = dict(ln); return out[k]
    o = out[k]; o['units'] = o['units'] + ln['units'] if o['units'] and ln['units'] else 0; o['qty'] += ln['qty']
    return o


def start(cfg, lines, method=None):
    """a new free nesting of the lines with the nesting method -> {id}. One at a time, and not while the planner nests
    anything else (a plan build, a what-if, ...): the server has 2 cores."""
    method = runner.nest_method_value(method)
    lines = lines_value(lines)
    with runner._LOCK:                           # runner.start checks a running free nesting under the same lock
        if running(): raise RuntimeError('A free nesting is running; wait until it finishes')
        now = runner.busy()
        held = [why for k, why in BUSY.items() if now.get(k)]
        if held: raise RuntimeError(f'The planner is busy ({held[0]}); free nesting waits until it finishes')
        jid = base = 'F' + dt.datetime.now().strftime('%Y%m%d-%H%M%S'); n = 2
        while os.path.exists(os.path.join(ROOT, jid)): jid = f'{base}-{n}'; n += 1
        folder = os.path.join(ROOT, jid)
        os.makedirs(folder)
        with open(os.path.join(folder, 'job.json'), 'w', encoding='utf-8', newline='\n') as f:
            json.dump(dict(method=method, lines=lines, created=dt.datetime.now().isoformat(timespec='seconds')), f, indent=1)
        os.makedirs(runner.NEST_CACHE_DIR, exist_ok=True)
        lf = open(os.path.join(folder, 'job.log'), 'w', encoding='utf-8')
        cmd, kw = background([cfg['python'], '-u', _script(cfg), 'nest', folder])
        if os.name != 'nt': kw['start_new_session'] = True        # its own group: a stop ends its solver workers too
        try:
            proc = subprocess.Popen(cmd, cwd=folder, env=_env(cfg, NEST_CACHE=runner.NEST_CACHE_DIR), stdout=lf, stderr=subprocess.STDOUT, **kw)
        except OSError:
            lf.close(); shutil.rmtree(folder, ignore_errors=True)
            raise
        _JOB.update(id=jid, proc=proc, started=time.time())
        threading.Thread(target=_wait, args=(proc, lf), daemon=True).start()
        _prune()
        return dict(id=jid)


def _wait(proc, lf):
    try:
        proc.wait(timeout=JOB_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        try: os.killpg(proc.pid, signal.SIGKILL) if os.name != 'nt' else proc.kill()
        except OSError: proc.kill()
        proc.wait()
        lf.write(f'\nStopped after {JOB_TIMEOUT_S // 3600} hours\n')
    lf.close()


def _prune():
    for jid in _ids()[KEEP:]:
        if jid != _JOB['id']: shutil.rmtree(os.path.join(ROOT, jid), ignore_errors=True)


def _ids():
    return sorted((d for d in os.listdir(ROOT) if d.startswith('F')), reverse=True) if os.path.isdir(ROOT) else []


def _folder(jid):
    jid = os.path.basename(str(jid or ''))
    f = os.path.join(ROOT, jid)
    if not jid.startswith('F') or not os.path.isdir(f): raise FileNotFoundError(f'free nesting {jid!r}')
    return jid, f


def _tail(p, n=15000):
    """the last n bytes of a log (it grows through a run of hours)"""
    if not os.path.exists(p): return ''
    with open(p, 'rb') as f:
        f.seek(max(0, os.path.getsize(p) - n))
        return f.read().decode('utf-8', errors='replace')


def _mtime(p):
    return os.path.getmtime(p) if os.path.exists(p) else 0


def _job(jid, f):
    """one job as the list shows it: state running / done / failed, its lines, what it gave. A finished job is read once."""
    res, lg = os.path.join(f, 'out', 'result.json'), os.path.join(f, 'job.log')
    live = jid == _JOB['id'] and running()
    key = (jid, _mtime(res), _mtime(lg))
    if not live and key in _DONE: return _DONE[key]
    J = json.load(open(os.path.join(f, 'job.json'), encoding='utf-8'))
    log = _tail(lg)
    out = dict(id=jid, created=J.get('created'), method=J['method'], lines=len(J['lines']), pieces=sum(int(x['qty']) for x in J['lines']),
               models=sorted({x['model'] for x in J['lines']}), state='running' if live else 'done' if os.path.exists(res) else 'failed')
    if live:
        out.update(progress=runner.progress(log), elapsed_s=int(time.time() - _JOB['started']))
    elif out['state'] == 'done':
        R = json.load(open(res, encoding='utf-8'))
        out.update(totals=R.get('totals'), seconds=R.get('seconds'), missing=len(R.get('missing') or []))
    else:
        out['error'] = ' | '.join(x.strip() for x in log.splitlines()[-4:] if x.strip())[-400:] or 'it stopped before it began'
    if not live:
        for k in [k for k in _DONE if k[0] == jid]: del _DONE[k]
        _DONE[key] = out
    return out


def jobs():
    """the kept free nestings, newest first, and whether one runs now"""
    out = []
    for jid in _ids():
        try: out.append(_job(jid, os.path.join(ROOT, jid)))
        except (OSError, ValueError, KeyError): continue        # a job folder half written or removed meanwhile
    return dict(running=running(), jobs=out)


def result(cfg, jid):
    """a done job's result: its blocks (figures, parts, each layout's drawing and DXF file) and the lines it took; paths of
    the drawings and files are relative to the library root (read by /api/image and /api/download)"""
    jid, f = _folder(jid)
    p = os.path.join(f, 'out', 'result.json')
    if not os.path.exists(p): raise RuntimeError('This free nesting has no result yet')
    R = json.load(open(p, encoding='utf-8'))
    base = os.path.relpath(os.path.join(f, 'out'), cfg['library_root']).replace(os.sep, '/')
    zp = os.path.join(f, 'out', 'nest_dxf', 'ALL_DXF.zip')
    for b in R['blocks']:
        for l in b['layouts']:
            l['image'] = f"{base}/{l['image']}"
            if l['dxf']: l['dxf'] = f"{base}/{l['dxf']}"
    R.update(id=jid, base=base, all_dxf=f'{base}/nest_dxf/ALL_DXF.zip' if os.path.exists(zp) else '',
             lines=json.load(open(os.path.join(f, 'job.json'), encoding='utf-8'))['lines'])
    return R


# ---------------- from orders (#392, ADR 0039 addendum) ----------------
# Production Control says what is left to cut per MO and part # (the pieces recorded at Cutting on the cutting papers, loose
# pieces included: its figure is the only "cut") and which library drawings each part # is (its Parts Map line, #391); here
# the drawings become the plan's own Bodor rows of the model, so a job from orders nests as any free job.
COMPONENT = {'CF': 'Core', 'TC': 'Top Cover', 'TN': 'Tank', 'CB': 'Cable Box', 'MB': 'Mono Box', 'AR': 'Arrester Bracket'}  # library assembly -> plan component (lib/tracking/partsMap.ts)
GROUP = {'core': 'CF', 'top cover': 'TC', 'arrester bracket': 'TC', 'tank': 'TN', 'mono box': 'TN', 'cable box': 'CB'}  # component (_comp) -> plan.py group (plan.py GRP)
MAX_ORDERS = 200


def _low(v):
    return re.sub(r'\s+', ' ', str(v or '')).strip().lower()


def _comp(v):
    """a plan component as one text (the engine reads "Core Frame" as "Core")"""
    c = _low(v)
    return 'core' if c == 'core frame' else c


def canon_name(p):
    """a library part name as plan.py names its row (D073: a leading rating tag goes to the end)"""
    return re.sub(r'^\s*\((\d[^)]*)\)\s*(\S.*)$', r'\2 (\1)', str(p)).strip()


def _row_name(part):
    """a plan row's part as the library names it: canon_name, without the drawing size plan.py adds (nm: ' (L×W)')"""
    return _low(re.sub(r'\s*\(\d+×\d+\)$', '', str(part)))


def _connected(got):
    if got is None: raise RuntimeError('Production Control is not connected (PLANNING_SHARED_KEY): its orders cannot be read')
    return got


def order_list():
    """the TR plan orders still to cut, to pick from: {orders: [{so, mo, bom, month, qty, status, components: [{component,
    plan, cut, left}]}], countedTo}"""
    return _connected(main_app.cutting_orders())


def _units(cfg, models):
    """{model: (rows, error)} of the orders' library models: each Bodor row of one unit with its name as the library
    writes it (_row_name) and the components that name is a part of (the library's assemblies; none known = any)"""
    comps = {}
    for r in get_table(cfg, 'parts')['rows']:
        c = COMPONENT.get(str(r.get('assembly') or '').strip()[:2].upper())
        if c: comps.setdefault((_low(r.get('model_id')), _low(canon_name(r.get('part_name')))), set()).add(_comp(c))
    try: read = parts_of(cfg, models)
    except RuntimeError:                       # one model that cannot be read stops only its own orders
        read = {}
        for m in models:
            try: read.update(parts_of(cfg, [m]))
            except RuntimeError as e: read[m] = str(e)
    out = {}
    for m, rows in read.items():
        if isinstance(rows, str): out[m] = ([], rows); continue
        out[m] = ([(r, _row_name(r['part']), comps.get((_low(m), _row_name(r['part'])))) for r in rows], '')
    return out


def orders_lines(cfg, mos):
    """the picked MOs' pieces left to cut as free nesting lines (one per part, as a job takes them), and what each part #
    gave: {lines, report, countedTo}.
    A part # left is split over the Bodor rows of its drawings (in its own component) by their pieces per unit, rounded up;
    a component with no part # lines (its parts map unknown) is cut by whole units: every Bodor row of it x the units left.
    report = one row per MO + component + part #: needed / cut / left, the pieces it adds, its state (added / cut: cut in
    full / none) and, when it adds none, why. Refused when the lines are more than one job takes (pick fewer orders)."""
    mos = [str(m).strip() for m in (mos or []) if str(m).strip()]
    if not mos: raise ValueError('Pick at least one order')
    if len(mos) > MAX_ORDERS: raise ValueError(f'At most {MAX_ORDERS} orders at once')
    got = _connected(main_app.cutting_orders(mos))
    orders = got.get('orders') or []
    known = {_low(m): m for m in model_ids(cfg)}
    units = _units(cfg, sorted({known[_low(o.get('bom'))] for o in orders if _low(o.get('bom')) in known}))
    lines, report = {}, []

    def add(base, made, whole=0):
        pcs = 0
        for r, q in made:
            if q > 0: _add(lines, dict(model=r['model'], assy=r['assy'], part=r['part'], thk=r['thk'], mat=r['mat'], size=r['size'], qty=q, units=whole)); pcs += q
        report.append(dict(base, pieces=pcs, state='added' if pcs else 'none', why='' if pcs else 'not cut on the Bodor laser (angles and bars go to the saw)'))

    for o in orders:
        model = str(o.get('bom') or '').strip()
        head = dict(so=o.get('so', ''), mo=o.get('mo', ''), bom=model)
        rows, err = units.get(known.get(_low(model)), ([], f'{model or "(no BoM)"} is not a model of the cutting library'))
        for c in o.get('components') or []:
            group, own = GROUP.get(_comp(c['component'])), _comp(c['component'])
            mine = [(r, n, cs) for r, n, cs in rows if group in (None, r['assy']) and (cs is None or own in cs)]   # the component's rows
            if not c.get('parts'):          # whole units: the component's every Bodor row
                base = dict(head, component=c['component'], no=None, name='whole units (no parts map)', needed=c['plan'], cut=c['cut'], left=c['left'], unit='units')
                if err: report.append(dict(base, pieces=0, state='none', why=err)); continue
                add(base, [(r, r['per_unit'] * c['left']) for r, _, cs in mine if cs], c['left']); continue   # only rows the library names it a part of
            for p in c['parts']:
                base = dict(head, component=c['component'], no=p.get('no'), name=p.get('name', ''), needed=p['needed'], cut=p['cut'], left=p['left'], unit='pcs')
                if p['left'] <= 0: report.append(dict(base, pieces=0, state='cut', why='cut in full')); continue
                if err: report.append(dict(base, pieces=0, state='none', why=err)); continue
                names = {_low(canon_name(n)) for n in p.get('libNames') or []}
                if not names: report.append(dict(base, pieces=0, state='none', why='no drawing linked to this part # (Parts maps)')); continue
                hit = [r for r, n, _ in mine if n in names]
                per = p.get('perUnit') or sum(r['per_unit'] for r in hit) or 1
                add(base, [(r, math.ceil(p['left'] * r['per_unit'] / per - 1e-9)) for r in hit])
    out = list(lines.values())
    if out:
        try: lines_value(out)                      # the job's limits now, not at Start
        except ValueError as e: raise ValueError(f'{e}: pick fewer orders at once')
    return dict(lines=out, report=report, countedTo=got.get('countedTo'))
