# The laser time of pieces cut (#526, ADR 0068): what the app's cutting papers made on a laser, timed by the ONE rule
# (cut_time.py) and sized like the plan (the library's parts, their outlines, the utilization the nesting learned).
# A paper row is either a parts row (pieces of one part: the app sends the part names its parts map gives the Parts #)
# or a whole component (units: every laser part of that component of the BOM, times its pieces a unit).
# Per row: the rule's cut minutes at the parameter speed (100 %: the app fits the speed setting) and pierce minutes
# (cut_time.terms over the part's outline, as a plan row is timed), and the sheets the pieces take (their area over a
# 1220 x 2440 sheet at the learned utilization of that plate). Nothing is fitted here.
#   python piece_times.py <in.json> <out.json>
#   in  = {"rows": [{"machine": "BOD1", "model": "14002E13M13", "item": "TN", "qty": 8, "names": ["tankbase"]}]}
#   out = {"rows": [{"found": true, "cut_mm": .., "pierces": .., "cut_min": .., "pierce_min": .., "sheets": .., "how": [..]}]}
import json, re, sys
import cut_time as CT, materials, parts_source

SIZE = '1220x2440'
SHEET_MM2 = 1220 * 2440
# the app's components (lib/domain/constants.ts ITEMS) as the library's groups: MB inside TN, AR inside TC (parts_source.GRP)
OWN_SET = {'MB', 'AR'}
INSIDE = {'TN': 'MB', 'TC': 'AR'}
FIGURES = ('cut_mm', 'pierces', 'cut_min', 'pierce_min', 'sheets')


def key(s):
    """a part name compared as the app compares it (lib/tracking/cutPlanFeed.ts norm): letters and digits only"""
    return re.sub(r'[^a-z0-9]', '', str(s).lower())


def of_item(P, item):
    """the library rows of an app component"""
    if item in OWN_SET:
        return P[P.set_group == item]
    rows = P[P.grp == item]
    return rows[rows.set_group != INSIDE[item]] if item in INSIDE else rows


def _pick(on, names):
    """the library part a parts row names: its own name first, else one holding the other (the Machine plan's reading,
    lib/tracking/cutPlanFeed.ts lineCuts); None when none"""
    names = [x for x in map(key, names) if x]
    for hit in ([r for r in on if r.k == x] for x in names):
        if hit: return hit[0]
    return next((r for x in names for r in on if x in r.k or r.k in x), None)


def timed(rows, lib=None, tab=None, parts=None):
    """each row's figures, in the order given; a row none of whose parts the library's laser cut set holds is
    {'found': False, 'why': ..}"""
    if lib is None:
        import nesting                    # here: the tests give a library of their own
        lib = nesting.library()
    tab = CT.table() if tab is None else tab
    P = parts_source.load() if parts is None else parts
    P = P[P.machine.astype(str).str.startswith(parts_source.LASER)].assign(k=lambda d: d.part.map(key), m=lambda d: d.model.astype(str).str.strip().str.lower())
    by_model = {m: g for m, g in P.groupby('m')}
    parts_of, piece_of, unit_of = {}, {}, {}

    def one(machine, r):
        """(figures of ONE piece of library row r on a laser, how its parameters were read)"""
        if (machine, r.part_id) not in piece_of:
            mat, thk = materials.plate(r.material, r.part), float(r.thk_mm)
            row = _Row(model=r.model, part=r.part, L=r.L_mm, W=r.W_mm, thk=thk, assy=r.grp, size=SIZE, sheets=0.0, qty=1.0, material=r.material)
            mm, n, shape = CT.shaped(lib, row)
            speed, pierce_s, how = CT.figure(tab, machine, CT.material_class(mat), thk)
            util, _ = lib.util(mat, thk, SIZE)
            piece_of[(machine, r.part_id)] = ((mm, n, *CT.terms(mm, n, speed, pierce_s), shape['area'] / (SHEET_MM2 * util)),
                                              f'{mat} {thk:g} mm: {how}' if how else '')
        return piece_of[(machine, r.part_id)]

    def unit(machine, model, item, names):
        """the figures of one piece (a parts row) or one unit (a whole component), or the reason there are none"""
        k = (machine, model, item, names)
        if k not in unit_of:
            if (model, item) not in parts_of:
                g = by_model.get(model)
                parts_of[(model, item)] = [] if g is None else list(of_item(g, item).itertuples(index=False))
            on = parts_of[(model, item)]
            if names:
                hit = _pick(on, names)
                pcs = [] if hit is None else [(hit, 1.0)]
                why = 'no laser part of that name in the library'
            else:
                pcs = [(r, float(r.qty_per_unit or 0)) for r in on]
                why = 'no laser parts of that component in the library'
            if not pcs:
                unit_of[k] = why
            else:
                t, how = [0.0] * len(FIGURES), set()
                for r, m in pcs:
                    f, h = one(machine, r)
                    t = [a + b * m for a, b in zip(t, f)]
                    if h: how.add(h)
                unit_of[k] = (t, sorted(how))
        return unit_of[k]

    out = []
    for q in rows:
        u = unit(q['machine'], str(q['model']).strip().lower(), str(q['item']).upper(), tuple(q.get('names') or ()))
        if isinstance(u, str):
            out.append(dict(found=False, why=u)); continue
        n = float(q['qty'])
        out.append(dict(found=True, **{f: v * n for f, v in zip(FIGURES, u[0])}, how=u[1]))
    return out


class _Row(dict):
    """a plan row as nesting.Library.shape reads it (attribute and item access)"""
    def __getattr__(self, k):
        try:
            return self[k]
        except KeyError:
            raise AttributeError(k) from None


def main(src, dst):
    with open(src, encoding='utf-8') as f:
        rows = json.load(f)['rows']
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(dict(rows=timed(rows)), f)


if __name__ == '__main__':
    main(*sys.argv[1:3])
