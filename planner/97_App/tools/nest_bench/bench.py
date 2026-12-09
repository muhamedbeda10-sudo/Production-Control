# Nesting bench (09-12): re-nest EVERY operator CypNest file x sheet size (153 blocks, 2,338 sheets) with our engine, on the SAME
# geometry the operator cut (his exact piece outlines from tx_nest_patterns.json.gz, injected as library outlines).
#   python bench.py <method> <block> <out_dir> [variant]
#   method : rect | hybrid | repeat_fill | auto | kK (fixed kit of K whole units, e.g. k1 k2 k3 k4 k6 k8: batch study)
#   block  : B### id from blocks.csv (make_blocks.py)
#   variant: new (default) = the order's own programs are NOT reused (a new order); all = every program reusable
#   env SHAPES=lib: the part's LIBRARY outline where one matches the operator's piece (bbox + area), else its rectangle
#   (closer to a real plan, which nests library / drawing outlines); default = the operator's own outlines.
# env CL_ROOT = planner root (the Production-Control/planner folder); NESTBOLT = binary when not in engine/nestbolt.
# Read-only on the library: caches and results go to out_dir.
import os, sys, json, time, math, re, gzip
METHOD, BID, OUT = sys.argv[1:4]
VAR = sys.argv[4] if len(sys.argv) > 4 else 'new'
CL = os.environ['CL_ROOT']
PLAN = os.path.join(CL, '97_App', 'engine', 'plan_build', 'plan')
sys.path.insert(0, PLAN)
os.makedirs(OUT, exist_ok=True)
TAG = f'{METHOD}__{BID}__{VAR}' + ('__lib' if os.environ.get('SHAPES') == 'lib' else '')
os.environ['NEST_CACHE'] = os.path.join(OUT, 'cache', TAG)
import nest_modes as NM
_m = re.fullmatch(r'k(\d+)', METHOD)
KFIX = int(_m.group(1)) if _m else 0
os.environ.update(NM.method_env('hybrid' if METHOD == 'rect' else 'repeat_fill' if KFIX else METHOD))
os.chdir(OUT)
import pandas as pd
from shapely.geometry import Polygon
from shapely import affinity
import nesting, nest_patterns as NP

if METHOD == 'rect': nesting.TRUE_SHAPES = False
if KFIX: nesting.NM_KS = (KFIX,); nesting.NSET['nest_mode'] = 'repeat_first'

HERE = os.path.dirname(os.path.abspath(__file__))
BL = pd.read_csv(os.path.join(HERE, 'blocks.csv')).set_index('block'); b = BL.loc[BID]
FILE, SIZE, THK, U = b['file'], b['sheet'], float(b['thk']), int(b['units'])
SW, SH = map(int, SIZE.split('x'))
D = json.load(gzip.open(os.path.join(CL, '10_TX_Library', 'nesting', 'patterns', 'tx_nest_patterns.json.gz'), 'rt'))
progs = [p for p in D['programs'] if p['file'] == FILE and f"{int(min(p['W'], p['H']))}x{int(max(p['W'], p['H']))}" == SIZE]
assert progs, BID
op_sheets = sum(int(p['plan']) for p in progs)

if VAR == 'new':                                      # leave the order's own programs out of the reuse library
    lib0 = NP.library()
    NP._LIB[NP.PATH] = [p for p in lib0 if p['file'] != FILE]


def frame(P):
    c = list(P.minimum_rotated_rectangle.exterior.coords)
    e = sorted(zip(c, c[1:3]), key=lambda s: -math.dist(*s))
    return math.degrees(math.atan2(e[0][1][1] - e[0][0][1], e[0][1][0] - e[0][0][0]))


GRP = json.loads(b['grp_map']) if isinstance(b.get('grp_map'), str) else {}
lib = nesting.Library(); O = lib.O
types = {}                                            # shape signature -> dict(outline key, pcs, L, W, area)
for p in progs:
    for pc in p['pieces']:
        sig = (round(float(pc['area']) / 50) * 50, round(pc['size'][0]), round(pc['size'][1]), len(pc.get('holes') or []))
        if sig not in types:
            P = Polygon(pc['outer'], [h for h in pc.get('holes') or [] if len(h) > 2]).buffer(0)
            if P.geom_type != 'Polygon': P = max(P.geoms, key=lambda g: g.area)
            a = frame(Polygon(P.exterior)); c = P.centroid
            Q = affinity.rotate(P, -a, origin=c); x0, y0, x1, y1 = Q.bounds
            Q = affinity.translate(Q, -x0, -y0); w, h = x1 - x0, y1 - y0
            key = f'OP:{BID}:{len(types)}'
            O[key] = dict(bbox=[round(w, 2), round(h, 2)], outer=[list(map(float, xy)) for xy in Q.exterior.coords],
                          holes=[[list(map(float, xy)) for xy in i.coords] for i in Q.interiors], circles=[],
                          true_area_mm2=float(P.area), flags=[])
            gk = f'{round(max(w, h))}x{round(min(w, h))}'
            types[sig] = dict(key=key, pcs=0, L=max(w, h), W=min(w, h), area=float(P.area), grp=GRP.get(gk, 'UNK'))
        types[sig]['pcs'] += int(p['plan'])

MODEL = str(b['model'])
LIBV = os.environ.get('SHAPES', 'op') == 'lib'      # lib: the LIBRARY outline of the part (as a real plan nests), else a rectangle
if LIBV:
    LP = pd.read_csv(os.path.join(CL, '10_TX_Library', 'nesting', 'tx_nest_layout_parts.csv'))
    LL = pd.read_csv(os.path.join(CL, '10_TX_Library', 'nesting', 'tx_nest_layouts.csv'))
    LP = LP[LP.layout_id.isin(LL[LL.file == FILE].layout_id)].drop_duplicates('part_key')
    nlib = 0
    for t in types.values():
        hit = None
        for r in LP.itertuples():
            a, c = sorted((r.bbox_w, r.bbox_h), reverse=True)
            if abs(a - t['L']) > max(3, 0.02 * t['L']) or abs(c - t['W']) > max(3, 0.02 * t['W']): continue
            for kk in (f'{r.part_key}@{THK:g}{b["mat"][:2]}', r.part_key):
                o = O.get(kk)
                if o and 'outer_from_bbox' not in (o.get('flags') or []) and abs(float(o.get('true_area_mm2') or 0) - t['area']) <= 0.03 * t['area']:
                    hit = kk; break
            if hit: break
        if hit: t['key'] = hit; nlib += 1
        else: t['key'] = None                       # no library outline: the plan draws its rectangle
    print('library outlines', nlib, 'of', len(types))
tot = sum(t['area'] * t['pcs'] for t in types.values())
ROWS = {}
for i, t in enumerate(sorted(types.values(), key=lambda t: (-t['area'], t['key']))):
    ROWS[i] = dict(rid=i, model=MODEL, so='SO', mo='MO1', assy=t['grp'], grp=t['grp'], part=f"P{i} ({t['L']:.0f}x{t['W']:.0f})",
                   units=U, qty=int(t['pcs']), sheets=op_sheets * t['area'] * t['pcs'] / tot, filler=nesting.is_filler(t['grp'], THK),
                   pull_from='', L=float(t['L']), W=float(t['W']), area=t['area'], outline=t['key'], conf='High', src='operator piece',
                   thk=THK)
nesting._row = lambda lib_, r, t: ROWS[int(r.rid)]
blk = pd.DataFrame({'rid': list(ROWS)})
t0 = time.time(); err = ''
try:
    bk = nesting._nest(lib, 'D1', 'Bodor', 'MS HR', THK, SIZE, blk)
except Exception as e:
    import traceback; err = traceback.format_exc()
    bk = None
dt = time.time() - t0
if bk is None:
    res = dict(method=METHOD, block=BID, variant=VAR, error=err, runtime_s=round(dt, 1), op_sheets=op_sheets)
else:
    R = bk['rows']; bins = bk['bins']
    sig = nesting._gsig(R); sigs = [sig(x) for x in bins]
    ta = float((R.area * R.qty).sum())
    res = dict(method=METHOD, block=BID, variant=VAR, file=FILE, size=SIZE, thk=THK, units=U, op_sheets=op_sheets,
               op_programs=len(progs), true_area=ta, lb=math.ceil(ta / (SW * SH) - 1e-6),
               sheets=len(bins), programs=len(set(sigs)), util=round(100 * ta / (len(bins) * SW * SH), 2),
               op_util=round(100 * ta / (op_sheets * SW * SH), 2), engine=nesting.ENGINE, true_shapes=nesting.TRUE_SHAPES,
               edge=bk['edge'], runtime_s=round(dt, 1), choice=bk.get('nest_choice'), note=bk.get('engine_note'),
               review=bk['review'], bad=[str(x) for x in bk['bad'][:5]], n_bad=len(bk['bad']),
               pattern_sheets=sum(1 for x in bins if getattr(x, 'program', None)),
               true_pieces=sum(1 for x in bins for p in x.placed if getattr(p, 'geom', None) is not None),
               pieces=sum(len(x.placed) for x in bins), qty=int(R.qty.sum()),
               placed_ok=sum(len(x.placed) for x in bins) == int(R.qty.sum()))
json.dump(res, open(os.path.join(OUT, f'{TAG}.json'), 'w'), default=str)
print(TAG, {k: res.get(k) for k in ('sheets', 'op_sheets', 'lb', 'programs', 'util', 'op_util', 'runtime_s', 'n_bad', 'note')})
if err: print(err)
