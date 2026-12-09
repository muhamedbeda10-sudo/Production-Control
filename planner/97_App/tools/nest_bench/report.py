# python report.py <out_dir>          -> per method: blocks, our sheets vs the operator's, lower bound, programs, failures
# python report.py <out_dir> kits     -> batch study: per block, sheets / programs / scrap of every kit size K and the mix
import json, glob, os, sys
import pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import keys
OUT = sys.argv[1]
R = pd.DataFrame([json.load(open(f)) for f in sorted(glob.glob(os.path.join(OUT, '*.json')))])
if 'error' not in R: R['error'] = None
fail, R = R[R.error.notna()], R[R.error.isna()]
for b in fail.itertuples(): print('FAILED', b.method, b.block, str(b.error).strip().splitlines()[-1][:120])
if len(sys.argv) > 2 and sys.argv[2] == 'kits':
    for b, g in R.groupby('block'):
        r0 = g.iloc[0]; SW, SH = map(int, r0['size'].split('x')); SA = SW * SH
        print(f"{b} {r0.file.split('/')[-1][:40]} units {r0.units} | operator {r0.op_sheets} sheets / {r0.op_programs} programs, "
              f"scrap {100 - r0.op_util:.1f}% | lower bound {r0.lb}")
        for r in g.sort_values('method', key=lambda s: s.map(keys.kit_k)).itertuples():
            c = r.choice if isinstance(r.choice, dict) else {}
            k = keys.kit_k(r.method)
            if not k: s, p = r.sheets, r.programs
            else:                                  # the K layout itself (the run's choice may be the mixed layout)
                x = [t for t in (c.get('cands') or '').split('; ') if t.startswith(f'unit_repeat_{k} ')]
                if not x: print(f'   {r.method:12s} (no unit_repeat_{k} layout in the run\'s candidates)'); continue
                s, p = map(int, x[0].split(' ')[1].split('/'))
            print(f"   {r.method:12s} sheets {s:3d} programs {p:3d} scrap {100 - 100 * r.true_area / (s * SA):5.1f}%  ({r.runtime_s:.0f} s)")
    sys.exit()
for m, g in R.groupby('method'):
    d = g.sheets - g.op_sheets
    print(f"{m:12s} blocks {len(g):3d} | ours {g.sheets.sum()} operator {g.op_sheets.sum()} lower bound {g.lb.sum()} "
          f"({100 * (g.sheets.sum() / g.op_sheets.sum() - 1):+.1f}%) | fewer {(d < 0).sum()} same {(d == 0).sum()} more {(d > 0).sum()} "
          f"| programs {g.programs.sum()} vs {g.op_programs.sum()} | overlaps {(g.n_bad > 0).sum()} unplaced {(~g.placed_ok).sum()} "
          f"| seconds median {g.runtime_s.median():.0f} max {g.runtime_s.max():.0f}")
    g = g.assign(d=d)
    print(g[g.d != 0].sort_values('d')[['block', 'thk', 'size', 'units', 'sheets', 'op_sheets', 'lb', 'programs', 'op_programs', 'runtime_s']].to_string(index=False))
