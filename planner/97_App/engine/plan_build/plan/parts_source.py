# The plan's parts list = the library's cut parts (ADR 0050, #462).
# The library is Production Control's (ADR 0043): its tables are written over 10_TX_Library/*.csv before every engine run
# (core/main_app.sync_library) and the release check compares the plan with tx_cut_parts.csv (item 12). The build used to
# read a frozen pickle of the same list (P.pkl) that no library edit reached: on 12-12 it lacked 151 laser parts of 43
# models. load() is the ONE reader of the parts list: every script that needs it (plan.py, the scheduler's missing-quantity
# check) calls it, so a part added, corrected or taken out of the cut set in the app is in the next build.
import os
import pandas as pd

FILE = os.path.join('10_TX_Library', 'tx_cut_parts.csv')
LASER = 'Bodor laser'                    # a laser part's machine starts with this (plan.py, release_check2 item 12)
CUT = ('Yes', 'Yes (size TBD)')          # a laser part is cut only when its in_cut_set is one of these (item 12's rule)
DETAIL = ('MB', 'FF', 'AR')              # groups the library keeps inside TN, TN and TC: named by the row's assembly
GRP = {'TN': 'TN', 'MB': 'TN', 'FF': 'TN', 'CF': 'CF', 'TC': 'TC', 'AR': 'TC', 'CB': 'CB'}   # detailed group -> plan group


def path(root=None):
    """the library's cut parts file (root = the planner's root; left out = the build's own, clroot.CL)"""
    if root is None:
        import clroot              # here, not at the top: the scheduler loads this file by its path, with its own root
        root = clroot.CL
    return os.path.join(root, FILE)


def load(root=None):
    """the library's cut parts as the build reads them: one row per library part, in part id order (the order of the
    file's rows never changes a plan). Columns: model, set_group (the detailed group: MB, FF and AR from the row's
    assembly, else the plan group), fb ('FB-' + design code), part and the library's own columns.
    A laser row that is not in the cut set ('No (dropped ...)') is left out: it is not cut, whatever its machine says."""
    C = pd.read_csv(path(root))
    laser = C.machine.astype(str).str.startswith(LASER)
    C = C[~laser | C.in_cut_set.isin(CUT)].sort_values(['model_id', 'part_id'], kind='stable').reset_index(drop=True)
    a2 = C.assembly.fillna('').astype(str).str[:2]
    P = C.rename(columns={'model_id': 'model', 'part_name': 'part'})
    P['set_group'] = C.plan_group.where(~a2.isin(DETAIL), a2)
    P['fb'] = 'FB-' + C.design_code.astype(str)
    return P.drop(columns=['plan_group', 'design_code'])
