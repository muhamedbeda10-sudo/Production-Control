"""D085-D087 Production-Control as the one source of machines, actual cuts and the weekly plan (a fake main app here)."""
import json, os, sys, tempfile, threading, unittest, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, APP)
import app  # noqa: E402
from core import capacity, library, main_app as M, runner as R  # noqa: E402

KEY = 'test-key-123'
MACHINES = [dict(planCode='BOD1', name='Bodor 3K (B4-10)', dept='Cut', center='Cutting', thkMinMm=1, thkMaxMm=16, lines=['TR', 'LV'], active=True,
                 rate='', rateSource=None, rateConfidence='High'),
            dict(planCode='BOD2', name='Bodor 6K', dept='Cut', center='Cutting', thkMinMm=1, thkMaxMm=20, lines=['TR'], active=False, cutSpeedPct=35, handlingMinPerSheet=6.5),
            dict(planCode='NEW1', name='New laser', dept='Cut', center='Cutting', thkMinMm=None, thkMaxMm=None, lines=['LV'], active=True,
                 hoursPerDay=16.5, rate='120', rateUnit='parts/day', rateSource=None),
            dict(planCode=None, name='Welding robot', dept='Welding', center='Line', lines=['TR'], active=True)]

LIBRARY = []    # what the fake app answers on /api/planning/library (empty: it fails)


def _models(n):
    import csv
    return [r['model_id'] for r in csv.DictReader(open(os.path.join(app.CFG['library_root'], '10_TX_Library', 'tx_models.csv'), encoding='utf-8-sig'))][:n]


def _week():
    m = _models(2)
    return {'week': 49, 'start': '2026-11-29', 'end': '2026-12-05', 'ovenDays': ['2026-11-30', '2026-12-01'],
            'rows': [{'model': m[0], 'so': 'SO1', 'mo': 'MO1', 'total': 15, 'days': {'2026-11-30': {'CF': 10, 'TC': 10, 'TN': 10, 'CB': 10},
                                                                                     '2026-12-01': {'CF': 5, 'TC': 5, 'TN': 5}}},
                     {'model': m[1], 'so': 'SO2', 'mo': 'MO2', 'total': 30, 'days': {}, 'balance': {'CF': 26, 'TN': 7, 'TC': 7, 'fromWeek': 48}}]}


def _fake_pc():
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.headers.get('X-Planning-Key') != KEY:
                return self._out(403, {'error': 'key'})
            if self.path == '/api/planning/machines':
                return self._out(200, MACHINES)
            if self.path == '/api/planning/weekly-plan':
                return self._out(200, _week())
            if self.path == '/api/planning/library':
                return self._out(200, LIBRARY[0]) if LIBRARY else self._out(500, {'error': 'down'})
            self._out(404, {})

        def _out(self, code, body):
            b = json.dumps(body).encode(); self.send_response(code); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)

        def log_message(self, *a): pass
    s = ThreadingHTTPServer(('127.0.0.1', 0), H); threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


class MainAppTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pc = _fake_pc()

    @classmethod
    def tearDownClass(cls):
        cls.pc.shutdown(); cls.pc.server_close()

    def setUp(self):
        self.env = {k: os.environ.get(k) for k in ('ATC_APP_URL', 'PLANNING_SHARED_KEY')}
        os.environ['ATC_APP_URL'] = f'http://127.0.0.1:{self.pc.server_address[1]}'
        os.environ['PLANNING_SHARED_KEY'] = KEY
        M._CACHE.clear()

    def tearDown(self):
        for k, v in self.env.items():
            if v is None: os.environ.pop(k, None)
            else: os.environ[k] = v
        M._CACHE.clear()

    def test_not_connected_keeps_library(self):
        """ADR 0014: not connected to the app, the planner's own machine list is the offline fallback, labelled 'library'."""
        os.environ.pop('PLANNING_SHARED_KEY')
        t = library.get_table(app.CFG, 'machines')
        self.assertEqual(t['source'], 'library'); self.assertEqual(t['readonly_columns'], [])
        self.assertIn('BOD1', [r['machine_id'] for r in t['rows']])

    def test_machines_from_plant_setup(self):
        """ADR 0014: the machine list is the app's (Plant setup, read over HTTP with PLANNING_SHARED_KEY): its names,
        thickness range and active flag are read-only here; its hours a day and rate are Plant setup's too (ADR 0043 step 5),
        an app that sends none leaves the library's."""
        t = library.get_table(app.CFG, 'machines')
        self.assertEqual(t['source'], 'Production Control')
        by = {r['machine_id']: r for r in t['rows']}
        self.assertEqual(sorted(by), ['BOD1', 'BOD2', 'NEW1'])            # no planning code -> not a planning machine
        self.assertEqual(by['BOD1']['machine_name'], 'Bodor 3K (B4-10)')
        self.assertEqual(by['BOD1']['thickness_range_mm'], '1-16')
        self.assertEqual(by['BOD1']['hours_per_day'], '22')                # none sent: the library's stays
        self.assertEqual(by['NEW1']['hours_per_day'], '16.5')              # Plant setup's (ADR 0043 step 5)
        self.assertEqual((by['NEW1']['rate_value'], by['NEW1']['rate_unit']), ('120', 'parts/day'))
        self.assertTrue(by['BOD1']['rate_source'].startswith('Speeds in'))  # null / blank sent: the file's stays
        self.assertEqual(by['BOD1']['confidence'], 'High')                   # sent: Plant setup's wins over the file's
        self.assertEqual(by['BOD2']['active'], 'no')
        self.assertIn('machine_name', t['readonly_columns'])
        self.assertFalse(any('NEW1' in n for n in t['notes']))              # its hours come from Plant setup now
        self.assertTrue(any('left out' in n and 'HEG' in n for n in t['notes']))

    def test_a_plan_build_gets_each_machines_active_flag_thickness_range_speed_and_handling(self):
        """#256, #492, #493 (ADR 0033, 0054, 0057): what a build knows of Plant setup's machines, by plan code; a range
        not typed is open, a speed setting not typed (or an app that sends none yet) is none"""
        self.assertEqual(M.plan_machines(), dict(BOD1=dict(active=True, thk=[1, 16], speed=None, handling=None),
                                                 BOD2=dict(active=False, thk=[1, 20], speed=35, handling=6.5),
                                                 NEW1=dict(active=True, thk=[None, None], speed=None, handling=None)))

    def test_alone_a_build_reads_the_planners_own_machines_file(self):
        """ADR 0110: with no Production Control key a build reads the planner's own 02_Machines/machines.csv: the active
        flag, the thickness range as the file writes it, the speed setting and the handling per sheet"""
        os.environ.pop('PLANNING_SHARED_KEY')
        with tempfile.TemporaryDirectory() as root:
            os.makedirs(os.path.join(root, '02_Machines'))
            with open(os.path.join(root, '02_Machines', 'machines.csv'), 'w', encoding='utf-8') as f:
                f.write('machine_id,thickness_range_mm,active,speed_pct,handling_min_sheet\n'
                        'BOD1,>=1,yes,35,\nBOD2,1-5,no,35,6.5\nFIN,1.2-1.5,,,\nHEG,,yes,,\n')
            self.assertEqual(library.plan_machines(root), dict(BOD1=dict(active=True, thk=[1, None], speed=35, handling=None),
                                                               BOD2=dict(active=False, thk=[1, 5], speed=35, handling=6.5),
                                                               FIN=dict(active=True, thk=[1.2, 1.5], speed=None, handling=None),
                                                               HEG=dict(active=True, thk=[None, None], speed=None, handling=None)))
        self.assertEqual(R.plan_machines(), library.plan_machines())      # the build's own read, alone

    def test_capacity_inactive_machine_has_no_hours(self):
        lib = capacity.library(app.CFG)
        plan = dict(days=['30-Nov Mon'], issue={}, fins=[], profiles=[], finished=[])
        out = capacity.compute(plan, lib, {'30-Nov Mon': {a: 30 for a in capacity.ASSY}}, {'30-Nov Mon': {'Bodor 2': 5}})
        cell = next(c for c in out['cells'] if c['resource'] == 'BOD2')
        self.assertEqual(cell['capacity'], 0.0)
        self.assertTrue(any('Not active' in n for n in out['notes']))

    def test_wrong_key_falls_back_with_reason(self):
        """ADR 0014: the app refuses a wrong shared key; the planner falls back to its own copy and says why."""
        os.environ['PLANNING_SHARED_KEY'] = 'wrong'
        rows, src, notes = M.merge_machines([{'machine_id': 'BOD1'}])
        self.assertEqual(src, 'library'); self.assertIn('403', notes[0])

    def test_weekly_plan_as_demand_file(self):
        """ADR 0014: the week's orders are the app's weekly plan, read over HTTP with the shared key into a demand file."""
        d = tempfile.mkdtemp(); inbox = R.inbox; R.inbox = lambda: d
        try:
            a = R.demand_from_main_app(app.CFG)
            self.assertTrue(a['new']); self.assertEqual(a['rows'], 2)
            b = R.demand_from_main_app(app.CFG)
            self.assertEqual(b['id'], a['id']); self.assertFalse(b['new'])        # same plan again: no second copy
            pv = R.preview(app.CFG, a['id'])
            self.assertTrue(pv['ok'], pv)
            self.assertEqual(pv['weekly']['week'], 49); self.assertEqual(pv['weekly']['balances'], 1)
            self.assertEqual(pv['totals']['CF'], 10 + 5 + 26)
        finally:
            R.inbox = inbox

    def test_actuals_only_from_production_control(self):
        s = ThreadingHTTPServer(('127.0.0.1', 0), app.H); threading.Thread(target=s.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{s.server_address[1]}/api/plan/actuals'

        def post(headers):
            req = urllib.request.Request(url, data=json.dumps({'path': '90_Plans/none/x.xlsx', 'cuts': []}).encode(),
                                         headers=dict({'Content-Type': 'application/json'}, **headers), method='POST')
            try:
                return urllib.request.urlopen(req, timeout=10).status
            except urllib.error.HTTPError as e:
                return e.code
        try:
            self.assertEqual(post({'X-Forwarded-Prefix': '/planning'}), 401)          # no key: refused at the door (H1)
            # a browser through Production Control's proxy: the proxy adds the key and the person's id -> read-only here
            self.assertEqual(post({'X-Forwarded-Prefix': '/planning', 'X-Planning-Key': KEY, 'X-Atc-User-Id': '7'}), 403)
            # spec #124: nothing posts them, Production Control neither -- the planner reads them live (pull_actuals)
            self.assertEqual(post({'X-Planning-Key': KEY}), 403)
            os.environ.pop('PLANNING_SHARED_KEY')
            self.assertNotEqual(post({}), 403)                                       # planner alone: Beda enters them
        finally:
            s.shutdown(); s.server_close()


class ChunkedBodyTest(unittest.TestCase):
    """03-12: a proxy may send the body chunked (no Content-Length); the planner must read it"""
    def test_chunked_post(self):
        import http.client
        s = ThreadingHTTPServer(('127.0.0.1', 0), app.H); threading.Thread(target=s.serve_forever, daemon=True).start()
        env = os.environ.pop('PLANNING_SHARED_KEY', None)
        try:
            body = json.dumps({'path': '90_Plans/none/x.xlsx', 'cuts': []}).encode()
            c = http.client.HTTPConnection('127.0.0.1', s.server_address[1], timeout=10)
            c.putrequest('POST', '/api/plan/actuals'); c.putheader('Transfer-Encoding', 'chunked'); c.putheader('Content-Type', 'application/json')
            c.endheaders()
            for i in range(0, len(body), 7):
                part = body[i:i + 7]; c.send(b'%x\r\n%s\r\n' % (len(part), part))
            c.send(b'0\r\n\r\n')
            r = c.getresponse(); out = json.loads(r.read())
            self.assertEqual(r.status, 404, out)      # the body was read: the unknown plan path, not a missing 'path' key
            self.assertNotIn("'path'", out.get('error', ''))
        finally:
            if env is not None: os.environ['PLANNING_SHARED_KEY'] = env
            s.shutdown(); s.server_close()


class KeepAliveTest(unittest.TestCase):
    """PC 03-12: HTTP/1.1 keep-alive; a body the route does not read never spoils the next request; /api/busy"""
    def test_one_connection_many_requests(self):
        import http.client
        s = ThreadingHTTPServer(('127.0.0.1', 0), app.H); threading.Thread(target=s.serve_forever, daemon=True).start()
        try:
            c = http.client.HTTPConnection('127.0.0.1', s.server_address[1], timeout=10)
            got = []
            socks = []
            for m, p, b in (('GET', '/api/busy', None), ('POST', '/api/nope', b'x' * 5000), ('POST', '/api/run/start', b'{bad'),
                            ('GET', '/api/busy', b'a GET with a body')):
                c.request(m, p, body=b); r = c.getresponse(); got.append((r.status, r.version, r.read()))
                socks.append(c.sock)
            self.assertEqual([g[:2] for g in got], [(200, 11), (404, 11), (400, 11), (200, 11)])
            self.assertTrue(all(x is socks[0] for x in socks))     # the same connection served all four
            self.assertEqual(json.loads(got[0][2])['busy'], False)
        finally:
            s.shutdown(); s.server_close()


if __name__ == '__main__':
    unittest.main()


class LibrarySyncTest(unittest.TestCase):
    """ADR 0043 (#418): the planning library lives in Production Control; the planner writes the app's tables over its
    library files before the engine reads them, only the files that differ and only the library's own five."""

    @classmethod
    def setUpClass(cls):
        cls.pc = _fake_pc()

    @classmethod
    def tearDownClass(cls):
        cls.pc.shutdown(); cls.pc.server_close()

    def setUp(self):
        MainAppTest.setUp(self)
        self.root = tempfile.mkdtemp()
        os.makedirs(os.path.join(self.root, '02_Machines'))
        self.cut = os.path.join(self.root, '02_Machines', 'laser_cut_params.csv')
        with open(self.cut, 'wb') as f:
            f.write(b'thk_mm,min\n1.5,9\n')
        M._LIB.update(at=0.0, ok=None, error=None, written=[])

    def tearDown(self):
        LIBRARY.clear(); M._LIB.update(at=0.0, ok=None, error=None, written=[])
        MainAppTest.tearDown(self)

    def test_app_rows_written_over_the_files(self):
        LIBRARY[:] = [{'files': {'02_Machines/laser_cut_params.csv': 'thk_mm,min\n1.5,8\n', '02_Machines/fin_capacity.csv': 'band_id\nX\n',
                                 '../outside.csv': 'no'}}]
        self.assertTrue(M.sync_library(self.root, fresh=True))
        self.assertEqual(open(self.cut, 'rb').read(), b'thk_mm,min\n1.5,8\n')
        self.assertEqual(M.library_status()['written'], ['02_Machines/laser_cut_params.csv', '02_Machines/fin_capacity.csv'])
        self.assertFalse(os.path.exists(os.path.join(os.path.dirname(self.root), 'outside.csv')))
        # in step: nothing written again
        self.assertTrue(M.sync_library(self.root, fresh=True)); self.assertEqual(M.library_status()['written'], [])

    def test_app_failing_keeps_the_files_and_says_so(self):
        self.assertFalse(M.sync_library(self.root, fresh=True))
        self.assertEqual(open(self.cut, 'rb').read(), b'thk_mm,min\n1.5,9\n')
        self.assertIn('the library files on disk are used', M.library_status()['error'])
        # a failure is not kept: once the app answers, the next run is in step
        LIBRARY[:] = [{'files': {'02_Machines/laser_cut_params.csv': 'thk_mm,min\n1.5,7\n'}}]
        self.assertTrue(M.sync_library(self.root))
        self.assertEqual(open(self.cut, 'rb').read(), b'thk_mm,min\n1.5,7\n')

    def test_an_answer_not_of_files_never_stops_a_build(self):
        LIBRARY[:] = [{'files': ['not', 'a', 'map']}]
        self.assertFalse(M.sync_library(self.root, fresh=True))
        self.assertEqual(open(self.cut, 'rb').read(), b'thk_mm,min\n1.5,9\n')

    def test_not_connected_reads_the_files(self):
        os.environ.pop('PLANNING_SHARED_KEY')
        self.assertIsNone(M.sync_library(self.root, fresh=True))

    def test_engine_env_brings_the_library_in_step(self):
        LIBRARY[:] = [{'files': {'02_Machines/laser_cut_params.csv': 'thk_mm,min\n2,10\n'}}]
        old = os.environ.get('ATC_LIBRARY_ROOT'); os.environ['ATC_LIBRARY_ROOT'] = self.root
        try:
            R.engine_env()
        finally:
            if old is None: os.environ.pop('ATC_LIBRARY_ROOT')
            else: os.environ['ATC_LIBRARY_ROOT'] = old
        self.assertEqual(open(self.cut, 'rb').read(), b'thk_mm,min\n2,10\n')
