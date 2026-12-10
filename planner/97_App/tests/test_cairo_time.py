"""#258: the planner's dates are the plant's (Cairo), not UTC: a build between midnight and 02:00 Cairo printed the day
before. The image sets TZ=Africa/Cairo with tzdata; every date the planner and its engine print comes from the local
clock (datetime.now / date.today), so the zone of the process decides the day."""
import os, subprocess, sys, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))      # planner/


class CairoTime(unittest.TestCase):
    def test_the_image_runs_on_cairo_time(self):
        src = open(os.path.join(ROOT, 'Dockerfile'), encoding='utf-8').read()
        self.assertRegex(src, r'\bTZ=Africa/Cairo\b')
        self.assertRegex(src, r'apt-get install[^\n]*\btzdata\b')

    @unittest.skipUnless(os.path.exists('/usr/share/zoneinfo/Africa/Cairo'), 'no tz database here')
    def test_half_past_midnight_in_cairo_is_already_the_next_day(self):
        code = ('import datetime as dt; u = dt.datetime(2026, 12, 10, 22, 30, tzinfo=dt.timezone.utc); '
                'print(u.astimezone().date())')                                           # 00:30 Cairo (UTC+2)
        out = subprocess.run([sys.executable, '-c', code], env=dict(os.environ, TZ='Africa/Cairo'),
                             capture_output=True, text=True, check=True).stdout.strip()
        self.assertEqual(out, '2026-12-11')


if __name__ == '__main__':
    unittest.main()
