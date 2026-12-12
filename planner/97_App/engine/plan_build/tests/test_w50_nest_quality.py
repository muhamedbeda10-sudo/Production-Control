# Week 50 nest review (Beda 12-12, #428): the cases Beda found on the v1 nests, kept as regressions.
#   #430 overlaps: a drawing a few tenths over its plan size was nested at the plan size and cut at its own size, so it ran
#        into its gap-0 neighbour (17-12 N05 8 mm: TN Base channel outer short side of 14003E16M17, drawing 1132.16 x 348.32,
#        plan 1132 x 348).
import os, sys, tempfile, types, unittest
PLAN = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'plan')
sys.path.insert(0, PLAN)
import pandas as pd
import nest_engine as ne
import nesting as N
import nest_dxf as X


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


if __name__ == '__main__':
    unittest.main()
