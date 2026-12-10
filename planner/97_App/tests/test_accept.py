"""Only an accepted, nested, released app plan becomes open demand: a preview / auto build never records (UI thread 03-12)."""
import inspect, json, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from core import db, runner


def _w(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(text)


class Accept(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(); self.cfg = dict(library_root=self.root)
        self.c = db.connect(':memory:'); db.migrate(self.c)

    def plan(self, name, nesting, release, sheet='WEEK-49'):
        f = os.path.join(self.root, '90_Plans', name)
        _w(os.path.join(f, 'backlog_in.csv'), 'model,so,mo,assy,open_units,source,due,kind\n')
        _w(os.path.join(f, f'Cutting_Plan_TX_{name}_v1.xlsx'), 'x')
        _w(os.path.join(f, f'{name}_v1_release_check.txt'), f'item 1 PASS\n{release}\n')
        _w(os.path.join(f, 'demand_all.csv'), 'model,so,mo,assy,open_units,source,due,kind\nM1,S1,MO1,CF,2,weekly plan,2026-12-05,new\n')
        _w(os.path.join(f, 'app_run_params.json'), json.dumps(dict(run_id=f'R_{name}', demand='WEEK.xlsx', mode='auto', nesting=nesting, sheet=sheet)))
        return f'90_Plans/{name}/Cutting_Plan_TX_{name}_v1.xlsx'

    def rows(self):
        return self.c.execute('SELECT COUNT(*) FROM open_demand').fetchone()[0] + self.c.execute('SELECT COUNT(*) FROM open_demand_pieces').fetchone()[0]

    def test_preview_never_records(self):
        rel = self.plan('PREV', False, 'RELEASE OK (8/8)')
        with self.assertRaises(ValueError):
            runner.accept_plan(self.cfg, rel, self.c)
        self.assertEqual(self.rows(), 0)

    def test_build_end_does_not_record(self):
        src = inspect.getsource(runner.start)                      # the build's wait() must not touch the backlog
        self.assertNotIn('after_release', src); self.assertNotIn('record_plan', src)

    def test_blocked_refused(self):
        rel = self.plan('BLK', True, 'RELEASE BLOCKED (7/8)')
        with self.assertRaises(ValueError):
            runner.accept_plan(self.cfg, rel, self.c)
        self.assertEqual(self.rows(), 0)

    def test_nested_ok_records_once(self):
        rel = self.plan('NEST', True, 'RELEASE OK (8/8)')
        r = runner.accept_plan(self.cfg, rel, self.c)
        self.assertEqual(r['recorded'], 1)
        self.assertEqual(self.c.execute('SELECT plan_id, source_plan FROM open_demand').fetchone()[:], ('R_NEST', 'WEEK.xlsx / WEEK-49'))
        with self.assertRaises(RuntimeError):
            runner.accept_plan(self.cfg, rel, self.c)

    def test_same_request_again_gets_the_first_answer(self):
        # DEBT-22: Production Control timed out waiting and sent the same accept again (same Idempotency-Key)
        rel = self.plan('IDEM', True, 'RELEASE OK (8/8)')
        first = runner.accept_plan(self.cfg, rel, self.c, request_id='req-1')
        again = runner.accept_plan(self.cfg, rel, self.c, request_id='req-1')
        self.assertTrue(again.pop('already')); self.assertEqual(again, first)
        self.assertEqual(self.c.execute('SELECT COUNT(*) FROM open_demand').fetchone()[0], 1)   # recorded once
        with self.assertRaises(RuntimeError):                                            # another request: refused
            runner.accept_plan(self.cfg, rel, self.c, request_id='req-2')
        with self.assertRaises(RuntimeError):                                            # no key: refused as before
            runner.accept_plan(self.cfg, rel, self.c)

    def test_failed_accept_keeps_no_answer(self):
        # a refused accept stores nothing: the same key after the fix accepts for real
        rel = self.plan('FIX', True, 'RELEASE BLOCKED (7/8)')
        with self.assertRaises(ValueError):
            runner.accept_plan(self.cfg, rel, self.c, request_id='req-1')
        _w(os.path.join(self.root, '90_Plans', 'FIX', 'FIX_v1_release_check.txt'), 'RELEASE OK (8/8)\n')
        r = runner.accept_plan(self.cfg, rel, self.c, request_id='req-1')
        self.assertNotIn('already', r); self.assertEqual(r['recorded'], 1)

    def test_later_days_without_the_earlier_ones_refused(self):
        # D184: pieces of its units are cut on an earlier day of the week plan that this build does not make
        rel = self.plan('LATE', True, 'RELEASE OK (8/8)'); f = os.path.join(self.root, '90_Plans', 'LATE', 'cut_on_earlier_day.csv')
        _w(f, 'model,so,mo,assy,part_id,qty,day,cut_day\nM1,S1,MO1,CF,Plate,4,2026-12-07,2026-12-06\n')
        with self.assertRaisesRegex(ValueError, '4 pieces .* 2026-12-06'):
            runner.accept_plan(self.cfg, rel, self.c)
        self.assertEqual(self.rows(), 0)
        _w(f, 'model,so,mo,assy,part_id,qty,day,cut_day\n')                # header only = complete on its own
        self.assertEqual(runner.accept_plan(self.cfg, rel, self.c)['recorded'], 1)

    def test_second_plan_of_the_same_week_refused(self):
        # PLN-1 probe A -> B -> C: two previews of one week (by_model, complete_sets) both nested before either is accepted
        a, b = self.plan('A', True, 'RELEASE OK (8/8)'), self.plan('B', True, 'RELEASE OK (8/8)')
        self.assertEqual(runner.accept_check(self.cfg, b, self.c), dict(ok=True, reason=None))
        runner.accept_plan(self.cfg, a, self.c)
        chk = runner.accept_check(self.cfg, b, self.c)
        self.assertFalse(chk['ok']); self.assertIn('R_A', chk['reason'])
        with self.assertRaisesRegex(ValueError, 'R_A .*same parts twice'):
            runner.accept_plan(self.cfg, b, self.c)
        self.assertEqual(self.c.execute("SELECT DISTINCT plan_id FROM open_demand").fetchall()[0][0], 'R_A')
        self.assertEqual(self.c.execute("SELECT COUNT(*) FROM open_demand").fetchone()[0], 1)      # the week's units once
        self.assertEqual(runner.accept_check(self.cfg, a, self.c)['reason'], 'This plan is already accepted')

    def test_backlog_changed_since_the_build_refused(self):
        # PLN-1: plan C of the next week was built while plan A waited; A accepted after C's build -> C reads a stale backlog
        a = self.plan('A', True, 'RELEASE OK (8/8)')
        c = self.plan('C', True, 'RELEASE OK (8/8)', sheet='WEEK-50')
        runner.accept_plan(self.cfg, a, self.c)
        with self.assertRaisesRegex(ValueError, 'R_A was accepted after this plan read the backlog'):
            runner.accept_plan(self.cfg, c, self.c)
        from core import backlog
        backlog.set_actuals(self.c, 'R_A', [dict(model='M1', so='S1', mo='MO1', assy='CF', cut=1)])   # 1 of 2 cut
        with self.assertRaisesRegex(ValueError, 'backlog changed since this plan was built'):
            runner.accept_plan(self.cfg, c, self.c)
        self.assertEqual(self.c.execute("SELECT COUNT(*) FROM open_demand WHERE plan_id='R_C'").fetchone()[0], 0)
        # built again from the backlog as it is now: accepted
        backlog.write_input(self.c, os.path.join(self.root, '90_Plans', 'C'), exclude_plan='R_C')
        self.assertTrue(runner.accept_check(self.cfg, c, self.c)['ok'])
        self.assertEqual(runner.accept_plan(self.cfg, c, self.c)['recorded'], 1)

    def test_week_sheet_the_build_read(self):
        # no sheet picked: the week is the sheet the scheduler took (sched_params.json); a demand file with no week sheet
        # (its name may stay the same every week) is never refused as "the same week", only by its backlog
        a, b = self.plan('A', True, 'RELEASE OK (8/8)', sheet=None), self.plan('B', True, 'RELEASE OK (8/8)', sheet=None)
        for n in ('A', 'B'):
            _w(os.path.join(self.root, '90_Plans', n, 'sched_params.json'), json.dumps(dict(weekly_sheet='WEEK-50')))
        runner.accept_plan(self.cfg, a, self.c)
        self.assertEqual(self.c.execute('SELECT DISTINCT source_plan FROM open_demand').fetchone()[0], 'WEEK.xlsx / WEEK-50')
        self.assertRegex(runner.accept_check(self.cfg, b, self.c)['reason'], 'same week plan')
        self.assertEqual(runner._accept_guards(*self._xl('B'), dict(nesting=True, mode='auto', demand='plan.xlsx')), ('plan.xlsx / WEEK-50', 'plan.xlsx / WEEK-50'))
        os.remove(os.path.join(self.root, '90_Plans', 'B', 'sched_params.json'))
        self.assertEqual(runner._accept_guards(*self._xl('B'), dict(nesting=True, mode='auto', demand='plan.xlsx')), ('plan.xlsx', None))
        self.assertRegex(runner.accept_check(self.cfg, b, self.c)['reason'], 'R_A was accepted after this plan read the backlog')

    def _xl(self, name):
        f = os.path.join(self.root, '90_Plans', name)
        return os.path.join(f, f'Cutting_Plan_TX_{name}_v1.xlsx'), f

    def test_unreadable_plan_is_a_reason(self):
        rel = self.plan('BAD', True, 'RELEASE OK (8/8)')
        _w(os.path.join(self.root, '90_Plans', 'BAD', 'app_run_params.json'), json.dumps(dict(demand='WEEK.xlsx', mode='auto', nesting=True)))
        self.assertRegex(runner.accept_check(self.cfg, rel, self.c)['reason'], 'cannot be read')

    def test_no_backlog_record_refused(self):
        rel = self.plan('OLD', True, 'RELEASE OK (8/8)')
        os.remove(os.path.join(self.root, '90_Plans', 'OLD', 'backlog_in.csv'))
        with self.assertRaisesRegex(ValueError, 'no record of the backlog'):
            runner.accept_plan(self.cfg, rel, self.c)


if __name__ == '__main__':
    unittest.main()
