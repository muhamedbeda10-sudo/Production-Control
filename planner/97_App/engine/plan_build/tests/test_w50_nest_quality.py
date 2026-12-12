# Week 50 nest review (Beda 12-12, #428): the cases Beda found on the v1 nests, kept as regressions.
#   #430 overlaps: a drawing a few tenths over its plan size was nested at the plan size and cut at its own size, so it ran
#        into its gap-0 neighbour (17-12 N05 8 mm: TN Base channel outer short side of 14003E16M17, drawing 1132.16 x 348.32,
#        plan 1132 x 348).
#   #431 pairs: angled / cut-corner parts placed one per box, all the same way (12-12 N17 8 mm: #470 rib of 44004E13M12;
#        #206 rib and #208 stiffener of 14006E16M16; #180 stiffener of 14006E15M16).
import os, sys, tempfile, types, unittest
PLAN = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'plan')
sys.path.insert(0, PLAN)
import pandas as pd
import nest_engine as ne
import nesting as N
import nest_dxf as X
import nest_sparrow_adapter as nsa


def row(model, part, L, W, thk):
    return types.SimpleNamespace(model=model, part=part, L=L, W=W, thk=thk, rid=1)


class Overlap430(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lib = N.library()

    def test_base_channel_is_nested_at_its_drawing_size(self):
        s = self.lib.shape(row('14003E16M17', 'Base channel outer short side', 1132.0, 348.0, 8.0), 'TN')
        self.assertEqual(s['outline'], 'geo:GC7CA3D20E2')
        self.assertEqual((s['L'], s['W']), (1132.16, 348.32))

    def test_turned_plan_size_keeps_the_plan_turn(self):
        s = self.lib.shape(row('14003E16M17', 'Base channel outer short side', 348.0, 1132.0, 8.0), 'TN')
        self.assertEqual((s['L'], s['W']), (348.32, 1132.16))

    def test_w50_sheet_cuts_with_no_overlap(self):
        # four base channels stacked on a common line (gap 0), as on 17-12 N05: every one exact, none overlapping
        s = self.lib.shape(row('14003E16M17', 'Base channel outer short side', 1132.0, 348.0, 8.0), 'TN')
        b = ne.Bin(1220, 2440, m=3.0)
        b.placed = [ne.Placed(k, 3.0, 3.0 + (k - 1) * s['W'], s['L'], s['W'], False) for k in range(1, 5)]
        R = pd.DataFrame([dict(no=k, model='14003E16M17', assy='TN', part='Base channel outer short side', L=s['L'], W=s['W'],
                               outline=s['outline'], conf='High', geo_conf='High') for k in range(1, 5)])
        bk = dict(day='17-Dec Thu', machine='Bodor 2', mat='MS HR', thk=8.0, size='1220x2440', W=1220, H=2440, i=5,
                  tab='17- N05 B2 MS8 1220x2440', rows=R, lay=[(b, 1)])
        pcs = X.layout(bk, b, self.lib.O)
        self.assertTrue(all(x['exact'] for _, x in pcs), [x['reason'] for _, x in pcs])
        self.assertEqual(X.overlaps([x for _, x in pcs]), [])
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(X.write_all([bk], d, self.lib.O)[0]['check_pieces'], 0)


def rows(lib, specs):
    """block rows (the columns the rectangle engine reads) of [(model, assy, part, L, W, qty, units)]"""
    out = []
    for i, (model, assy, part, L, W, qty, units) in enumerate(specs, 1):
        s = lib.shape(row(model, part, L, W, 8.0), assy)
        out.append(dict(rid=i, no=i, model=model, assy=assy, part=part, L=s['L'], W=s['W'], qty=qty, units=units, filler=False,
                        outline=s['outline'], area=s['area'], conf='High', geo_conf='High'))
    return pd.DataFrame(out)


class Pairs431(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lib = N.library()

    def test_w50_angled_parts_pair(self):
        # (model, part, L, W) -> the pair box is at most this share of two single boxes
        for model, part, L, W, most in [('44004E13M12', 'Inner/Outer Supporting Rod Angle Rib', 75, 65, 0.6),       # #470
                                        ('14006E16M16', 'Inner/Outer Supporting Rod Rib', 140, 70, 0.6),            # #206
                                        ('14006E16M16', 'Lower Pressing Beam Stiffener', 147, 140, 0.8),           # #208
                                        ('14006E15M16', 'Lower Pressing Beam Stiffener', 150, 147, 0.75)]:         # #180
            R = rows(self.lib, [(model, 'CF', part, L, W, 2, 1)])
            x = next(R.itertuples()); pr = N.pair_of(x.outline, x.L, x.W)
            self.assertIsNotNone(pr, part)
            self.assertLessEqual(pr.w * pr.h, most * 2 * L * W, part)
            a, b = pr.shapes
            self.assertLessEqual(a.intersection(b).area, 1e-6, part)      # touching on a common line, never overlapping

    def test_a_rectangular_part_is_not_paired(self):
        R = rows(self.lib, [('14003E16M17', 'TN', 'Base channel outer short side', 1132, 348, 2, 1)])
        x = next(R.itertuples()); self.assertIsNone(N.pair_of(x.outline, x.L, x.W))

    def test_w50_ribs_nest_in_pairs_and_cut_exact(self):
        # 89 #470 ribs (12-12 N17: one per 75 x 65 box, 88 boxes) -> 44 pairs + 1 alone, true shapes, no overlap, all exact
        R = rows(self.lib, [('44004E13M12', 'CF', 'Inner/Outer Supporting Rod Angle Rib', 75, 65, 89, 89)])
        bins = N._rect_solve(R, 1220, 2440)
        placed = [p for b in bins for p in b.placed]
        self.assertEqual(len(placed), 89)
        self.assertEqual(len({id(p.pair) for p in placed if getattr(p, 'pair', None)}), 44)
        self.assertEqual(nsa.check(bins, {1: 89}), [])
        self.assertLess(sum(b.used() for b in bins), 89 * 75 * 65 * 0.6)                   # true area, not 89 boxes
        bk = dict(day='12-Dec Sat', machine='Bodor 2', mat='MS HR', thk=8.0, size='1220x2440', W=1220, H=2440, i=17,
                  tab='12- N17 B2 MS8 1220x2440', rows=R, lay=[(b, 1) for b in bins])
        for b, _ in bk['lay']:
            pcs = X.layout(bk, b, self.lib.O)
            self.assertTrue(all(x['exact'] for _, x in pcs), [x['reason'] for _, x in pcs if not x['exact']][:3])
            self.assertEqual(X.overlaps([x for _, x in pcs]), [])

    def test_pairs_come_back_as_pairs(self):
        # a tail sheet re-nested (nest_block) or a repeat kit keeps its pairs: unplace gives one pair piece per pair
        R = rows(self.lib, [('14006E16M16', 'CF', 'Inner/Outer Supporting Rod Rib', 140, 70, 5, 5)])
        bins = N._rect_solve(R, 1220, 2440)
        again = N.ne.unplace([p for b in bins for p in b.placed])
        self.assertEqual(sorted(p.pair is not None for p in again), [False, True, True])


if __name__ == '__main__':
    unittest.main()
