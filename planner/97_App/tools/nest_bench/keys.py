# Keys shared by make_blocks.py, bench.py and run.py: one definition each, so blocks.csv and the bench always agree.
import gzip, json, os


def piece_sig(pc):
    """one operator piece type: area (50 mm2 steps), size (long x short side), hole count."""
    return round(float(pc['area']) / 50) * 50, round(pc['size'][0]), round(pc['size'][1]), len(pc.get('holes') or [])


def size_key(p):
    """sheet size of a program as 'short x long' mm."""
    return f"{int(min(p['W'], p['H']))}x{int(max(p['W'], p['H']))}"


def bbox_key(w, h):
    return f'{round(max(w, h))}x{round(min(w, h))}'


def kit_k(method):
    """K of a fixed-kit method 'kK', else 0."""
    return int(method[1:]) if method[:1] == 'k' and method[1:].isdigit() else 0


def tag(method, block, var, shapes=None):
    """file name stem of one job's result (bench.py writes it, run.py looks for it)."""
    shapes = os.environ.get('SHAPES') if shapes is None else shapes
    return f'{method}__{block}__{var}' + ('__lib' if shapes == 'lib' else '')


def patterns(path, version):
    """the whole pattern file (every program, also those nest_patterns.library() leaves out); stops on another version."""
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        D = json.load(f)
    if D.get('version') != version: raise SystemExit(f'{path}: version {D.get("version")}, the engine reads {version}')
    return D
