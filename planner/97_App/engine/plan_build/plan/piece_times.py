# The laser time of pieces cut (#526, ADR 0066): what the app's cutting papers made on a laser, timed by the ONE rule
# (cut_time.py) and sized like the plan (the library's parts, their outlines, the utilization the nesting learned).
# A paper row is either a parts row (pieces of one part: the app sends the part names its parts map gives the Parts #)
# or a whole component (units: every laser part of that component of the BOM, times its pieces a unit).
# Per row: the cut length and pierces (cut_time.piece over the part's outline, as a plan row is timed), the travel
# minutes at the parameter speed (100 %: the app fits the speed setting), the pierce minutes, and the sheets the pieces
# take (their area over a 1220 x 2440 sheet at the learned utilization of that plate). Nothing is fitted here.
#   python piece_times.py <in.json> <out.json>
#   in  = {"rows": [{"machine": "BOD1", "model": "14002E13M13", "item": "TN", "qty": 8, "names": ["tankbottom"]}]}
#   out = {"rows": [{"found": true, "cut_mm": .., "pierces": .., "travel_min": .., "pierce_min": .., "sheets": .., "how": [..]}]}
import json, re, sys
import cut_time as CT, materials, parts_source

SIZE = '1220x2440'
SHEET_MM2 = 1220 * 2440
# the app's components (lib/domain/constants.ts ITEMS) as the library's groups: MB inside TN, AR inside TC (parts_source.GRP)
OWN_SET = {'MB': 'MB', 'AR': 'AR'}
INSIDE = {'TN': 'MB', 'TC': 'AR'}


def key(s):
    """a part name compared as the app compares it (lib/tracking/cutPlanFeed.ts norm): letters and digits only"""
    return re.sub(r'[^a-z0-9]', '', str(s).lower())


def of_item(P, item):
    """the library rows of an app component"""
    if item in OWN_SET:
        return P[P.set_group == OWN_SET[item]]
    rows = P[P.grp == item]
    return rows[rows.set_group != INSIDE[item]] if item in INSIDE else rows


def timed(rows, lib=None, tab=None, parts=None):
    """each row's figures, in the order given; a row none of whose parts the library's laser cut set holds is
    {'found': False, 'why': ..}"""
    if lib is None:
        import nesting                    # here: the tests give a library of their own
        lib = nesting.library()
    from nesting import group_of
    tab = CT.table() if tab is None else tab
    P = parts_source.load() if parts is None else parts
    P = P[P.machine.astype(str).str.startswith(parts_source.LASER)].assign(k=lambda d: d.part.map(key), m=lambda d: d.model.astype(str).str.strip().str.lower())
    seen = {}

    def one(r):
        """(cut mm, pierces, travel min at 100 %, pierce min, sheets, how) of ONE piece of library row r on a laser"""
        ck = (q['machine'], r.part_id)
        if ck not in seen:
            mat, thk = materials.plate(r.material, r.part), float(r.thk_mm)
            row = _Row(model=r.model, part=r.part, L=r.L_mm, W=r.W_mm, thk=thk, assy=r.grp, size=SIZE, sheets=0.0, qty=1.0, material=r.material)
            shape = lib.shape(row, group_of(row))
            mm, n = CT.piece(shape, lib.O.get(shape.get('outline')))
            speed, pierce_s, how = CT.figure(tab, q['machine'], CT.material_class(mat), thk)
            util, _ = lib.util(mat, thk, SIZE)
            seen[ck] = (mm, n, mm / speed / 60 if speed else 0.0, n * pierce_s / 60, shape['area'] / (SHEET_MM2 * util),
                        f'{mat} {thk:g} mm: {how}' if how else '')
        return seen[ck]

    out = []
    for q in rows:
        on = of_item(P[P.m == str(q['model']).strip().lower()], str(q['item']).upper())
        n = float(q['qty'])
        if q.get('names'):
            names = [x for x in map(key, q['names']) if x]
            hit = next((on[on.k == x] for x in names if (on.k == x).any()), None)                 # its own name first,
            if hit is None:                                                                         # else one holding the
                hit = next((h for x in names for h in [on[on.k.map(lambda k: x in k or k in x)]] if len(h)), None)   # other (the Machine plan's reading)
            pcs = [] if hit is None else [(hit.iloc[0], n)]
            why = 'no laser part of that name in the library'
        else:
            pcs = [(r, n * float(r.qty_per_unit or 0)) for r in on.itertuples(index=False)]
            why = 'no laser parts of that component in the library'
        if not pcs:
            out.append(dict(found=False, why=why)); continue
        t, how = [0.0] * 5, set()
        for r, m in pcs:
            f = one(r)
            t = [a + b * m for a, b in zip(t, f[:5])]
            if f[5]: how.add(f[5])
        out.append(dict(found=True, cut_mm=t[0], pierces=t[1], travel_min=t[2], pierce_min=t[3], sheets=t[4], how=sorted(how)))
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
