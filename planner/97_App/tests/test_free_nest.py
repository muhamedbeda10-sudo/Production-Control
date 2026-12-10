"""#378 Free nesting in the app (core/free_nest.py): the lines are checked and merged, one job runs at a time (and not while a
plan is built), at a lower CPU priority with the shared nest cache, and the job list says running / done / failed."""
import json, os, subprocess, sys, tempfile, unittest
from unittest import mock
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from core import free_nest as F, runner

LINE = dict(model='M1', assy='CB', part='Front cover', thk=3, mat='MS HR', size='1500x3000', qty=2, units=1)


class Lines(unittest.TestCase):
    def test_same_part_twice_is_one_line(self):
        out = F.lines_value([LINE, dict(LINE, qty=3), dict(LINE, part='Back cover')])
        self.assertEqual([(x['part'], x['qty'], x['units']) for x in out], [('Front cover', 5, 2), ('Back cover', 2, 1)])
        self.assertEqual(F.lines_value([LINE, dict(LINE, units=0)])[0]['units'], 0)

    def test_refused_plainly(self):
        for bad, msg in ((dict(LINE, qty=0), 'pieces'), (dict(LINE, qty=2.5), 'whole'), (dict(LINE, size='A4'), 'sheet size'),
                         (dict(LINE, assy='XX'), 'assembly'), (dict(LINE, model=''), 'model'), (dict(LINE, thk='x'), 'number')):
            with self.assertRaisesRegex(ValueError, msg): F.lines_value([bad])
        with self.assertRaisesRegex(ValueError, 'at least one'): F.lines_value([])
        with self.assertRaisesRegex(ValueError, 'At most'): F.lines_value([dict(LINE, part=str(i)) for i in range(F.MAX_LINES + 1)])


class Jobs(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.p = [mock.patch.object(F, 'ROOT', self.d), mock.patch.dict(F._JOB, id=None, proc=None, started=None),
                  mock.patch.object(runner, 'NEST_CACHE_DIR', os.path.join(self.d, 'cache')), mock.patch.dict(F._DONE, clear=True)]
        for x in self.p: x.start()
        self.cfg = dict(python=sys.executable, engine_dir=self.d, library_root=self.d)

    def tearDown(self):
        for x in self.p: x.stop()

    def test_start_runs_in_the_background_one_at_a_time(self):
        seen = {}
        class P:
            def __init__(self, cmd, **kw): seen.update(cmd=cmd, kw=kw)
            def poll(self): return None
            def wait(self, timeout=None): return 0
        with mock.patch.object(subprocess, 'Popen', P), mock.patch.dict(runner._STATE, proc=None):
            jid = F.start(self.cfg, [LINE], 'operator')['id']
            self.assertTrue(F.running())
            with self.assertRaisesRegex(RuntimeError, 'free nesting is running'): F.start(self.cfg, [LINE], 'operator')
        if os.name != 'nt':
            self.assertEqual(os.path.basename(seen['cmd'][0]), 'nice')
            self.assertTrue(seen['kw']['start_new_session'])
        self.assertEqual(seen['cmd'][-2:], ['nest', os.path.join(self.d, jid)])
        self.assertEqual(seen['kw']['env']['NEST_CACHE'], os.path.join(self.d, 'cache'))
        J = json.load(open(os.path.join(self.d, jid, 'job.json'), encoding='utf-8'))
        self.assertEqual((J['method'], J['lines'][0]['part']), ('operator', 'Front cover'))
        job = F.jobs()['jobs'][0]
        self.assertEqual((job['id'], job['state'], job['pieces']), (jid, 'running', 2))

    def test_waits_for_a_plan_build(self):
        alive = mock.Mock(); alive.poll.return_value = None
        with mock.patch.dict(runner._STATE, proc=alive):
            with self.assertRaisesRegex(RuntimeError, 'plan is being built'): F.start(self.cfg, [LINE], 'operator')
        with self.assertRaisesRegex(ValueError, 'nesting method'): F.start(self.cfg, [LINE], 'nope')
        with mock.patch.object(runner, 'busy', return_value=dict(run=False, sim=True, busy=True)):
            with self.assertRaisesRegex(RuntimeError, 'what-if runs'): F.start(self.cfg, [LINE], 'operator')

    def test_done_and_failed_jobs(self):
        for jid, res, log in (('F20261210-100000', dict(totals=dict(sheets=3, pieces=9, placed=9, layouts=2), seconds=12.5, missing=[],
                                                     blocks=[dict(layouts=[dict(image='nest_img/N01_L01.png', dxf=None), dict(image='nest_img/N01_L02.png', dxf='nest_dxf/a.dxf')])]), ''),
                              ('F20261210-110000', None, 'Traceback (most recent call last):\nValueError: bad part\n')):
            os.makedirs(os.path.join(self.d, jid, 'out'))
            json.dump(dict(method='operator', lines=[LINE], created='2026-12-10T10:00:00'), open(os.path.join(self.d, jid, 'job.json'), 'w'))
            open(os.path.join(self.d, jid, 'job.log'), 'w').write(log)
            if res: json.dump(res, open(os.path.join(self.d, jid, 'out', 'result.json'), 'w'))
        J = F.jobs()['jobs']
        self.assertEqual([j['state'] for j in J], ['failed', 'done'])
        self.assertIs(F.jobs()['jobs'][1], J[1])                    # a finished job is read once
        self.assertIn('ValueError: bad part', J[0]['error'])
        self.assertEqual((J[1]['totals']['sheets'], J[1]['seconds']), (3, 12.5))
        R = F.result(self.cfg, 'F20261210-100000')
        self.assertEqual((R['base'], R['all_dxf'], R['lines'][0]['part']), ('F20261210-100000/out', '', 'Front cover'))
        self.assertEqual([(l['image'], l['dxf']) for l in R['blocks'][0]['layouts']],
                         [('F20261210-100000/out/nest_img/N01_L01.png', None), ('F20261210-100000/out/nest_img/N01_L02.png', 'F20261210-100000/out/nest_dxf/a.dxf')])
        with self.assertRaisesRegex(RuntimeError, 'no result'): F.result(self.cfg, 'F20261210-110000')
        with self.assertRaises(FileNotFoundError): F.result(self.cfg, '../etc')

    def test_keeps_the_newest(self):
        for i in range(F.KEEP + 3): os.makedirs(os.path.join(self.d, f'F20261210-{i:06d}'))
        F._prune()
        self.assertEqual(len(F._ids()), F.KEEP)
        self.assertEqual(F._ids()[-1], 'F20261210-000003')

    def test_parts_of_a_model_not_in_the_library(self):
        with mock.patch.object(F, 'model_ids', return_value={'M1': {}}):
            with self.assertRaisesRegex(ValueError, 'not a model of the library'): F.parts(self.cfg, 'X9')


class PartsOfTheLibrary(unittest.TestCase):
    def test_a_models_parts_as_a_plan_makes_them(self):
        from core.common import load_config
        cfg = load_config()
        with mock.patch.object(F, 'PARTS_DIR', tempfile.mkdtemp()), mock.patch.dict(F._PARTS, clear=True):
            P = F.parts(cfg, '14002E13M13')['parts']
            self.assertGreater(len(P), 10)
            self.assertIs(F.parts(cfg, '14002E13M13')['parts'], P)        # read once per library change
        self.assertIn('14002E13M13', F.models(cfg))


if __name__ == '__main__':
    unittest.main()
