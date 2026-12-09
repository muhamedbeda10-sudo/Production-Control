# python run.py <CL_ROOT> <out_dir> <N workers> <methods comma> <blocks comma|all|filter:expr> [variant]
# Runs bench.py for every method x block, N at a time, biggest blocks first (so the long ones do not end the run alone).
import os, subprocess, sys, time
import pandas as pd
CL, OUT, N = sys.argv[1], sys.argv[2], int(sys.argv[3])
MS = sys.argv[4].split(','); SEL = sys.argv[5]; VAR = sys.argv[6] if len(sys.argv) > 6 else 'new'
HERE = os.path.dirname(os.path.abspath(__file__))
B = pd.read_csv(os.path.join(HERE, 'blocks.csv'))
if SEL.startswith('filter:'): B = B.query(SEL[7:])
elif SEL != 'all': B = B[B.block.isin(SEL.split(','))]
B = B.sort_values('pieces', ascending=os.environ.get('ORDER', 'big') == 'small')
jobs = [(m, b) for b in B.block for m in MS if not os.path.exists(os.path.join(OUT, f'{m}__{b}__{VAR}.json'))]
os.makedirs(os.path.join(OUT, 'logs'), exist_ok=True)
env = dict(os.environ, CL_ROOT=CL, PYTHONUTF8='1', PYTHONIOENCODING='utf-8', PYTHONHASHSEED='0', NEST_WORKERS='1')
run, t0 = [], time.time(); log = open(os.path.join(OUT, 'run.log'), 'a', encoding='utf-8')
print(f'{len(jobs)} jobs', file=log, flush=True)
while jobs or run:
    while jobs and len(run) < N:
        m, b = jobs.pop(0)
        f = open(os.path.join(OUT, 'logs', f'{m}__{b}__{VAR}.log'), 'w', encoding='utf-8')
        run.append((m, b, subprocess.Popen([sys.executable, os.path.join(HERE, 'bench.py'), m, b, OUT, VAR], env=env, stdout=f,
                                           stderr=subprocess.STDOUT), time.time()))
    for j in list(run):
        if j[2].poll() is not None:
            print(f'{time.time() - t0:7.0f}s done {j[0]} {j[1]} exit {j[2].returncode} ({time.time() - j[3]:.0f}s)', file=log, flush=True)
            run.remove(j)
    time.sleep(1)
print(f'ALL DONE {time.time() - t0:.0f}s', file=log, flush=True)
