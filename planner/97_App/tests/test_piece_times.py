"""core/piece_times.py (#526, ADR 0066): the rows the app sends are checked, the engine times them in a folder of its own."""
import os, sys, unittest
from unittest import mock
APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, APP)
from core import piece_times as T

ROW = dict(machine='BOD1', model='14002E13M13', item='tn', qty=2, names=['Tank base'])


class PieceTimes(unittest.TestCase):
    def test_rows_are_checked(self):
        self.assertEqual(T.rows_value([ROW]), [dict(machine='BOD1', model='14002E13M13', item='TN', qty=2.0, names=['Tank base'])])
        for bad, why in [({**ROW, 'item': 'XX'}, 'component'), ({**ROW, 'qty': 'a'}, 'not a number'), ({**ROW, 'qty': 0}, 'between'),
                         ({**ROW, 'model': ''}, 'needed'), ({**ROW, 'names': 'x'}, 'list'), ('x', 'not a row')]:
            with self.assertRaisesRegex(ValueError, why): T.rows_value([bad])
        with self.assertRaisesRegex(ValueError, 'list'): T.rows_value(None)

    def test_the_engine_times_them(self):
        cfg = dict(python=sys.executable, engine_dir=os.path.join(APP, 'engine'), library_root=os.path.normpath(os.path.join(APP, '..')))
        with mock.patch.object(T.runner, 'engine_env', lambda **e: dict(os.environ, **e)):
            got = T.timed(cfg, [ROW, {**ROW, 'names': ['zzz']}])['rows']
        self.assertTrue(got[0]['found'] and got[0]['travel_min'] > 0 and got[0]['sheets'] > 0)
        self.assertFalse(got[1]['found'])
        self.assertEqual(T.timed(cfg, []), dict(rows=[]))


if __name__ == '__main__':
    unittest.main()
