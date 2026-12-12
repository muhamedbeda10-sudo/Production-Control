"""Read-only library browser: the CSVs in the library are the data (README section 4). No edits in v1."""
import os
from .common import read_csv

# id, Arabic title, group, relative path, key column
TABLES = [
    ('models', 'Models (BOM)', 'TX', '10_TX_Library/tx_models.csv', 'model_id'),
    ('parts', 'Cut parts', 'TX', '10_TX_Library/tx_cut_parts.csv', 'part_id'),
    ('gaps', 'Gaps', 'TX', '10_TX_Library/tx_gaps.csv', None),
    ('machines', 'Machines', 'Machines', '02_Machines/machines.csv', 'machine_id'),
    ('cut_times', 'Sheet cut times', 'Machines', '02_Machines/sheet_cut_times.csv', 'thk_mm'),
    ('fin_capacity', 'Fin machine capacity', 'Machines', '02_Machines/fin_capacity.csv', 'band_id'),
]


def list_tables(cfg):
    out = []
    for tid, title, group, rel, key in TABLES:
        p = os.path.join(cfg['library_root'], rel)
        if os.path.exists(p):
            out.append(dict(id=tid, title=title, group=group, path=rel))
    return out


def get_table(cfg, tid):
    for t, title, group, rel, key in TABLES:
        if t == tid:
            cols, rows = read_csv(os.path.join(cfg['library_root'], rel))
            out = dict(id=t, title=title, path=rel, key=key, columns=cols, rows=rows)
            if t == 'machines':
                out.update(_machines(cols, rows))
            return out
    raise KeyError(tid)


def model_ids(cfg):
    _, rows = read_csv(os.path.join(cfg['library_root'], '10_TX_Library/tx_models.csv'))
    return {r['model_id']: r for r in rows}


def _machines(cols, rows):
    """D085: the machine list, name, section, thickness and active come from Production Control Plant setup (read-only
    here), and so do hours a day and rates when the app sends them (ADR 0043); machines.csv fills the rest by machine_id"""
    from . import main_app
    merged, src, notes = main_app.merge_machines(rows)
    cols = list(cols) + [c for c in ('lines', 'active', 'source') if c not in cols]
    ro = list(main_app.IDENTITY) if src != 'library' else []
    return dict(columns=cols, rows=merged, source=src, notes=notes, readonly_columns=ro)
