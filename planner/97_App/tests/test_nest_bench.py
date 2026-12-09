"""The nesting bench (tools/nest_bench) covers every operator program of the pattern library, and one block runs end to end
with rectangles (no Nestbolt needed). Run: python -m pytest tests/test_nest_bench.py"""
import json, os, subprocess, sys, tempfile
import pandas as pd

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(APP)
TOOL = os.path.join(APP, 'tools', 'nest_bench')


def test_blocks_cover_every_operator_program():
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, 'blocks.csv')
        subprocess.run([sys.executable, os.path.join(TOOL, 'make_blocks.py'), ROOT, out], check=True, capture_output=True)
        B = pd.read_csv(out)
    committed = pd.read_csv(os.path.join(TOOL, 'blocks.csv'))
    assert B.block.tolist() == committed.block.tolist()   # block ids stay stable
    assert B.block.is_unique and len(B) == 153
    assert int(B.op_sheets.sum()) == 2338 and int(B.op_programs.sum()) == 308   # every program of the file, once


def test_one_block_rectangles():
    with tempfile.TemporaryDirectory() as d:
        env = dict(os.environ, CL_ROOT=ROOT, PYTHONHASHSEED='0',
                   NEST_SETTINGS=os.path.join(d, 'no_local_settings.json'))   # as run.py: never the PC's own settings
        r = subprocess.run([sys.executable, os.path.join(TOOL, 'bench.py'), 'rect', 'B025', d], env=env, capture_output=True, text=True)
        assert r.returncode == 0, r.stdout + r.stderr
        with open(os.path.join(d, 'rect__B025__new.json')) as f:
            res = json.load(f)
    assert res['placed_ok'] and res['n_bad'] == 0
    assert res['op_sheets'] == 9 and res['lb'] <= res['sheets']
