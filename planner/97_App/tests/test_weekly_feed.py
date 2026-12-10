"""#257 probe of the weekly plan feed: Production Control's weekly plan, written as the WEEK-nn workbook
(main_app.weekly_workbook) and read back by the one demand reader (engine/scheduler/weekly_plan.py).
- an order row whose BOM is no library model id (a USS 'US05-S134M12') is listed under not_in_library, never dropped;
- a remark with two balances (a repeated MO's remarks, joined by the app) gives two balance orders and a warning;
- a chosen week is asked for by number, and a week Production Control does not have is said plainly."""
import os, sys, tempfile, unittest
from unittest import mock
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, 'engine', 'scheduler'))
from core import main_app, runner
import weekly_plan as W

WP = dict(week=49, start='2026-11-29', end='2026-12-03', ovenDays=['2026-11-30', '2026-12-01'], rows=[
    dict(model='12011E13M12', so='S1', mo='MO1', kva='1000', kv='11', total=10,
         days={'2026-11-30': dict(CF=2, TC=2, TN=2, CB=0)}, balance=None,
         remark='3 CF BLNC FRM WEEK-47 · 4 TN & TC BLNC FRM WEEK-48'),
    dict(model='US05-S134M12', so='S2', mo='MO2', kva='', kv='', total=1, days={'2026-12-01': dict(CF=1, TC=0, TN=0, CB=0)},
         balance=None, remark=''),
])


class WeeklyFeed(unittest.TestCase):
    def read(self):
        d = tempfile.mkdtemp(); p = os.path.join(d, 'w.xlsx')
        main_app.weekly_workbook(WP, p)
        return W.read_weekly_plan(p, {'12011E13M12'})

    def test_a_bom_that_is_no_model_id_is_listed(self):
        wp = self.read()
        self.assertEqual([(x['model'], x['mo']) for x in wp['not_in_library']], [('US05-S134M12', 'MO2')])
        self.assertTrue(all(o['model'] == '12011E13M12' for o in wp['orders']))

    def test_both_balances_are_planned_and_said(self):
        wp = self.read()
        bal = sorted((o['kind'], tuple(sorted(o['open'].items()))) for o in wp['orders'] if o['kind'] != 'day')
        self.assertEqual(bal, [('balance wk47', (('CF', 3),)), ('balance wk48', (('TC', 4), ('TN', 4)))])
        self.assertTrue(any('2 balances' in w for w in wp['warnings']), wp['warnings'])

    def test_one_balance_reads_as_before(self):
        self.assertEqual(W.parse_balances("26 CF, 7-TN & TC BLNC FRM WEEK-48"), [({'CF': 26, 'TN': 7, 'TC': 7}, 48)])
        self.assertEqual(W.parse_balances("11 CF FRM WEEK-48"), [({'CF': 11}, 48)])
        self.assertEqual(W.parse_balances("urgent"), [])


class ChosenWeek(unittest.TestCase):
    def test_the_week_asked_for_is_read(self):
        with mock.patch.object(main_app, '_get', return_value=None) as g:
            main_app.weekly_plan(week=47)
        self.assertEqual(g.call_args[0][0], '/api/planning/weekly-plan?week=47')

    def test_a_week_not_imported_is_said_plainly(self):
        with mock.patch.object(main_app, 'configured', return_value=True), \
                mock.patch.object(main_app, 'weekly_plan', side_effect=RuntimeError('Production Control answered 404 on /x')):
            with self.assertRaisesRegex(RuntimeError, 'Week 47 is not imported'):
                runner.demand_from_main_app({}, 47)

    def test_a_week_that_is_no_week_is_refused(self):
        for v in ('0', '54', 'x'):
            with self.assertRaises(ValueError):
                runner.week_value(v)
        self.assertIsNone(runner.week_value(''))
        self.assertEqual(runner.week_value('48'), 48)


if __name__ == '__main__':
    unittest.main()
