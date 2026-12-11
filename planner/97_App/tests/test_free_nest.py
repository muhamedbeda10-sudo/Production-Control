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


def _row(part, assy='CB', per_unit=1, thk=3.0, size='1220x2440', model='M1'):
    return dict(model=model, assy=assy, part=part, thk=thk, mat='MS HR', size=size, per_unit=per_unit, L=100.0, W=50.0)


def _lib(*rows):
    return dict(rows=[dict(model_id='M1', assembly=a, part_name=n) for a, n in rows])


class FromOrders(unittest.TestCase):
    """#392: Production Control's pieces left per MO and part # become free nesting lines through each part #'s drawings"""
    ROWS = [_row('Gland plate 1 (588×83)', per_unit=1), _row('Gland plate 2 (588×202)', per_unit=1), _row('Front cover'), _row('Lid', 'TC', 2),
            _row('Non magnetic plate (1KV_4500A)', 'CB'), _row('Mono box side', 'TN', 2), _row('Tank wall', 'TN', 4)]
    LIB = _lib(('CB Cable Box', 'Gland plate 1'), ('CB Cable Box', 'Gland plate 2'), ('CB Cable Box', 'Front cover'), ('TC Top Cover', 'Lid'),
               ('CB Cable Box', '(1KV_4500A) Non magnetic plate'), ('MB Mono Box', 'Mono box side'), ('TN Tank', 'Tank wall'))

    def run_with(self, orders, mos=('MO1',)):
        with mock.patch.object(F.main_app, 'cutting_orders', return_value=dict(orders=orders, countedTo='2026-12-09')) as call, \
             mock.patch.object(F, 'model_ids', return_value={'M1': {}}), mock.patch.object(F, 'get_table', return_value=self.LIB) as lib, \
             mock.patch.object(F, 'parts_of', side_effect=lambda cfg, models: {m: self.ROWS for m in models}):
            out = F.orders_lines({}, list(mos))
            call.assert_called_once_with(list(mos))
            self.assertLessEqual(lib.call_count, 1)                             # the library read once a call
            return out

    @staticmethod
    def order(*components, bom='M1'):
        return dict(so='S1-1', mo='MO1', bom=bom, month='Dec-2026', qty=21, status='In Progress', components=list(components))

    @staticmethod
    def part(no, left, names, per=2, needed=42):
        return dict(no=no, name=f'part {no}', perUnit=per, needed=needed, cut=needed - left, left=left, libNames=names)

    def test_a_part_left_is_split_over_its_drawings(self):
        c = dict(component='Cable Box', plan=21, cut=14, left=7, parts=[self.part(7, 14, ['Gland plate 1', 'gland plate 2'])])
        out = self.run_with([self.order(c)])
        self.assertEqual([(l['part'], l['qty'], l['units']) for l in out['lines']], [('Gland plate 1 (588×83)', 7, 0), ('Gland plate 2 (588×202)', 7, 0)])
        self.assertEqual([(r['mo'], r['no'], r['needed'], r['cut'], r['left'], r['pieces'], r['why']) for r in out['report']], [('MO1', 7, 42, 28, 14, 14, '')])
        self.assertEqual(out['countedTo'], '2026-12-09')

    def test_loose_pieces_round_up_and_a_rating_tag_matches(self):
        c = dict(component='Cable Box', plan=21, cut=14, left=7, parts=[self.part(3, 3, ['(1KV_4500A) Non magnetic plate'], per=2)])
        self.assertEqual([(l['part'], l['qty']) for l in self.run_with([self.order(c)])['lines']], [('Non magnetic plate (1KV_4500A)', 2)])

    def test_why_a_part_adds_nothing(self):
        c = dict(component='Cable Box', plan=21, cut=14, left=7, parts=[
            self.part(1, 0, ['Front cover']), self.part(2, 5, []), self.part(4, 5, ['Bought gasket'])])
        out = self.run_with([self.order(c)])
        self.assertEqual(out['lines'], [])
        self.assertEqual([r['state'] for r in out['report']], ['cut', 'none', 'none'])
        self.assertEqual([r['why'] for r in out['report']], ['cut in full', 'no drawing linked to this part # (Parts maps)', 'not cut on the Bodor laser (angles and bars go to the saw)'])
        out = self.run_with([self.order(c, bom='X9')])
        self.assertTrue(all('not a model of the cutting library' in r['why'] for r in out['report'] if r['left'] > 0))
        self.assertEqual(len(self.run_with([self.order(dict(c, parts=[self.part(7, 14, ['Gland plate 1'])]), bom='m1')])['lines']), 1)   # BoM case left out

    def test_a_component_with_no_part_lines_is_cut_by_whole_units(self):
        out = self.run_with([self.order(dict(component='Mono Box', plan=21, cut=18, left=3, parts=[]))])
        self.assertEqual([(l['part'], l['qty'], l['units']) for l in out['lines']], [('Mono box side', 6, 3)])     # not the tank's rows
        self.assertEqual(out['report'][0]['unit'], 'units')

    def test_a_name_of_another_component_is_not_taken(self):
        c = dict(component='Top Cover', plan=21, cut=14, left=7, parts=[self.part(1, 4, ['Gland plate 1'])])
        self.assertEqual(self.run_with([self.order(c)])['lines'], [])      # a cable box drawing, linked on a top cover line

    def test_more_than_one_job_takes_is_refused_now(self):
        c = dict(component='Cable Box', plan=21, cut=14, left=7, parts=[self.part(7, 20000, ['Gland plate 1'], per=1, needed=20000)])
        with self.assertRaisesRegex(ValueError, 'pick fewer orders'): self.run_with([self.order(c)])

    def test_refused_plainly(self):
        with self.assertRaisesRegex(ValueError, 'at least one'): F.orders_lines({}, [])
        with self.assertRaisesRegex(ValueError, 'At most'): F.orders_lines({}, [str(i) for i in range(F.MAX_ORDERS + 1)])
        with mock.patch.object(F.main_app, 'cutting_orders', return_value=None):
            with self.assertRaisesRegex(RuntimeError, 'not connected'): F.orders_lines({}, ['MO1'])
            with self.assertRaisesRegex(RuntimeError, 'not connected'): F.order_list()

    def test_lines_from_orders_are_a_job_s_lines(self):
        c = dict(component='Cable Box', plan=21, cut=14, left=7, parts=[self.part(7, 14, ['Gland plate 1', 'Gland plate 2'])])
        lines = self.run_with([self.order(c), self.order(c)])['lines']                 # two MOs: one line per part
        self.assertEqual([(l['qty'], l['units']) for l in lines], [(14, 0), (14, 0)])
        self.assertEqual(F.lines_value(lines), lines)


class NamesOfTheLibrary(unittest.TestCase):
    def test_every_bodor_row_is_a_library_name(self):
        """a part # links library names; plan.py names its rows from them (D073): canon_name must give the same name"""
        from core.common import load_config
        cfg = load_config()
        with mock.patch.object(F, 'PARTS_DIR', tempfile.mkdtemp()), mock.patch.dict(F._PARTS, clear=True):
            rows = F.parts(cfg, '14002E13M13')['parts']
        names = {F._low(F.canon_name(r['part_name'])) for r in F.get_table(cfg, 'parts')['rows'] if r['model_id'] == '14002E13M13'}
        self.assertEqual([r['part'] for r in rows if F._row_name(r['part']) not in names], [])
        self.assertEqual(F.canon_name('(1KV_4500A) Non magnetic plate'), 'Non magnetic plate (1KV_4500A)')
        self.assertEqual(F._row_name('Earthing lug strip (cut) (50×40)'), 'earthing lug strip (cut)')


if __name__ == '__main__':
    unittest.main()
