# python run.py <CL_ROOT> <out_dir> <N workers> <methods comma> <blocks comma|all|filter:expr> [variant]
# Runs bench.py for every method x block, N at a time, biggest blocks first (so the long ones do not end the run alone).
import os, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
import keys
CL, OUT, N = sys.argv[1], sys.argv[2], int(sys.argv[3])
MS = sys.argv[4].split(','); SEL = sys.argv[5]; VAR = sys.argv[6] if len(sys.argv) > 6 else 'new'
HERE = os.path.dirname(os.path.abspath(__file__))
B = pd.read_csv(os.path.join(HERE, 'blocks.csv'))
if SEL.startswith('filter:'): B = B.query(SEL[7:])
elif SEL != 'all': B = B[B.block.isin(SEL.split(','))]
B = B.sort_values('pieces', ascending=os.environ.get('ORDER', 'big') == 'small')
jobs = [(m, b) for b in B.block for m in MS if not os.path.exists(os.path.join(OUT, keys.tag(m, b, VAR) + '.json'))]
os.makedirs(os.path.join(OUT, 'logs'), exist_ok=True)
# NEST_SETTINGS -> a file that does not exist: every PC runs the methods' own settings, not its local nest_settings.json
env = dict(os.environ, CL_ROOT=CL, PYTHONUTF8='1', PYTHONIOENCODING='utf-8', PYTHONHASHSEED='0', NEST_WORKERS='1',
           NEST_SETTINGS=os.path.join(os.path.abspath(OUT), 'no_local_settings.json'))
t0, lock = time.time(), threading.Lock(); log = open(os.path.join(OUT, 'run.log'), 'a', encoding='utf-8')
print(f'{len(jobs)} jobs', file=log, flush=True)


def job(mb):
    m, b = mb; t = time.time()
    with open(os.path.join(OUT, 'logs', keys.tag(m, b, VAR) + '.log'), 'w', encoding='utf-8') as f:
        rc = subprocess.run([sys.executable, os.path.join(HERE, 'bench.py'), m, b, OUT, VAR], env=env, stdout=f, stderr=subprocess.STDOUT).returncode
    with lock: print(f'{time.time() - t0:7.0f}s done {m} {b} exit {rc} ({time.time() - t:.0f}s)', file=log, flush=True)


with ThreadPoolExecutor(N) as ex: list(ex.map(job, jobs))
print(f'ALL DONE {time.time() - t0:.0f}s', file=log, flush=True)
