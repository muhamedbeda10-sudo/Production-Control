# blocks.csv: one block per operator CypNest file x sheet size (from tx_nest_patterns.json.gz), with the units inferred
# (the count that makes the most piece area come in whole units per unit) and a bbox -> plan group map from the layout
# parts table. python make_blocks.py <CL_ROOT> [out_csv]   (default: blocks.csv next to this script, which bench.py reads)
import os, sys, json, collections
import pandas as pd
CL = sys.argv[1]; NEST = os.path.join(CL, '10_TX_Library', 'nesting')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import keys
sys.path.insert(0, os.path.join(CL, '97_App', 'engine', 'plan_build', 'plan'))
import nest_patterns as NP
# same file as the bench reads (NP.PATH, env NEST_PATTERNS overrides), else this root's library
D = keys.patterns(os.environ.get('NEST_PATTERNS') or os.path.join(NEST, 'patterns', 'tx_nest_patterns.json.gz'), NP.FILE_VERSION)
L = pd.read_csv(os.path.join(NEST, 'tx_nest_layouts.csv')); P = pd.read_csv(os.path.join(NEST, 'tx_nest_layout_parts.csv'))
by = collections.defaultdict(list)
for p in D['programs']:
    by[(p['file'], keys.size_key(p))].append(p)
out = []
for i, ((f, size), progs) in enumerate(sorted(by.items())):
    lay = L[(L.file == f)]
    uf = int(lay.units.iloc[0]) if len(lay) and lay.units.notna().any() else 1
    pp = P[P.layout_id.isin(lay.layout_id)]
    gm = {}
    for r in pp.itertuples():
        if isinstance(r.grp, str) and r.grp != 'UNK':
            gm.setdefault(keys.bbox_key(r.bbox_w, r.bbox_h), r.grp)
    types = collections.Counter(); area = {}
    for p in progs:
        for pc in p['pieces']:
            sig = keys.piece_sig(pc)
            types[sig] += int(p['plan']); area[sig] = float(pc['area'])
    tot = sum(area[s] * q for s, q in types.items())
    def whole(u): return sum(area[s] * q for s, q in types.items() if q % u == 0) / tot
    big = sorted(types, key=lambda s: -area[s] * types[s])[:6]
    cands = sorted(({uf} | {types[s] for s in big} | {types[s] // 2 for s in big if types[s] % 2 == 0}) - {0})
    best = max(cands, key=lambda u: (round(whole(u), 2), u >= 2, -abs(u - uf)))
    models = sorted({m for p in progs for m in p.get('models') or []})
    out.append(dict(block=f'B{i:03d}', file=f, sheet=size, thk=progs[0]['thk'], mat=progs[0]['mat'], model=models[0] if models else '?',
                    n_models=len(models), units=best, units_folder=uf, whole_share=round(whole(best), 3),
                    op_sheets=sum(int(p['plan']) for p in progs), op_programs=len(progs), piece_types=len(types),
                    pieces=sum(types.values()), true_area=round(tot), grp_map=json.dumps(gm)))
B = pd.DataFrame(out)
B.to_csv(sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'blocks.csv'), index=False)
print(len(B), int(B.op_sheets.sum()), B[['units', 'whole_share', 'op_sheets', 'pieces']].describe().round(2).to_string())
