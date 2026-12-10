# #256 (PLN-3, ADR 0033): the plan puts no Bodor work on a Bodor inactive in Plant setup, and the release check
# (item 3) fails on every row on an inactive machine (a machine with no plan code there is only noted).
#   assignment   plan.py's Bodor block run on a small day: Bodor 2 off -> every nest group on Bodor 1; both on -> both used
#   release      release_check2's row checks run on a day with rows on Bodor 2 (off) and Hegstar (no plan code)
#   python -m pytest engine/plan_build/tests/test_active_machines.py
import collections, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__)); PLAN = os.path.join(os.path.dirname(HERE), 'plan'); sys.path.insert(0, PLAN)
import pandas as pd
import machines as MC


def _block(path, start, end):
    """the lines of an engine script from the first line starting with start to the first line after it starting with end"""
    L = open(path, encoding='utf-8').read().split('\n')
    i = next(k for k, l in enumerate(L) if l.startswith(start)); j = next(k for k in range(i + 1, len(L)) if L[k].startswith(end))
    return '\n'.join(L[i:j + 1])


def _assign(tmp_path, monkeypatch, machines):
    monkeypatch.chdir(tmp_path)
    if machines is None: monkeypatch.delenv('PLAN_MACHINES', raising=False)
    else: monkeypatch.setenv('PLAN_MACHINES', json.dumps(machines))
    g = {'pd': pd, 'MC': MC}
    exec(_block(os.path.join(PLAN, 'plan.py'), 'SH=', '    k=min'), g)          # the real sheet sizes and minutes per sheet
    g['L'] = pd.DataFrame(dict(day=['Sun'] * 6, model=['M1', 'M1', 'M2', 'M2', 'M3', 'M4'], thk=[3.0, 5.0, 3.0, 6.0, 2.0, 8.0],
                               size=['1220x2440'] * 6, sheets=[4.0, 3.0, 5.0, 2.0, 6.0, 1.0]))
    assert '\nMS=MC.from_env()' in open(os.path.join(PLAN, 'plan.py'), encoding='utf-8').read(); exec('MS=MC.from_env()', g)
    exec(_block(os.path.join(PLAN, 'plan.py'), 'BOD=MC.lasers(MS)', '    load[day]='), g)
    return g


def test_bodor_2_inactive_gets_no_nest(tmp_path, monkeypatch):
    g = _assign(tmp_path, monkeypatch, {'BOD1': True, 'BOD2': False, 'HEG': True, 'SAW': True, 'FIN': True})
    assert set(g['L'].machine) == {'Bodor 1'}
    assert list(g['load']['Sun']) == ['Bodor 1']
    assert json.load(open(tmp_path / 'machines.json'))['BOD2'] is False          # kept for the release check


def test_both_bodors_active_share_the_day(tmp_path, monkeypatch):
    g = _assign(tmp_path, monkeypatch, {'BOD1': True, 'BOD2': True})
    assert set(g['L'].machine) == {'Bodor 1', 'Bodor 2'}


def test_no_list_uses_both_bodors_as_before(tmp_path, monkeypatch):
    g = _assign(tmp_path, monkeypatch, None)
    assert set(g['L'].machine) == {'Bodor 1', 'Bodor 2'}
    assert json.load(open(tmp_path / 'machines.json')) is None


def test_no_bodor_active_keeps_both_and_the_release_check_lists_them():
    ms = {'BOD1': False, 'BOD2': False}
    assert MC.lasers(ms) == ['Bodor 1', 'Bodor 2'] and MC.lasers({'BOD1': True}) == ['Bodor 1', 'Bodor 2']   # no code: still used
    assert MC.pick('Hegstar', 'Saw', {'HEG': False}) == 'Saw' and MC.pick('Hegstar', 'Saw', {'HEG': False, 'SAW': False}) == 'Hegstar'
    assert MC.pick('Saw', 'Hegstar', {'HEG': False}) == 'Saw'
    assert MC.off('Bodor 1', ms) == 'inactive in Plant setup' and MC.off('Hegstar', ms) == 'not in Plant setup'
    assert MC.off('Bodor 1', None) == '' and MC.unused({'BOD1': True, 'BOD3': True, 'PUN1': False}) == ['BOD3']


def test_release_item_3_lists_rows_on_inactive_or_unknown_machines(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    json.dump({'BOD1': True, 'BOD2': False, 'SAW': True, 'FIN': True}, open('machines.json', 'w'))
    bodor = lambda n, m: [n, m, 'MS HR', 3, '1220 x 2440', 'M1', 'SO', 'MO', 'TN', f'Plate {n}', 1, 2, 1.0, None, None]
    prof = lambda n, m: [n, m, 'M1', 'SO', 'MO', 'TN', f'Bar {n}', '5 x 50 x 300', 1, 2, None, '']
    V = {'Sun': dict(bodor=[bodor(1, 'Bodor 1'), bodor(2, 'Bodor 2'), bodor(3, 'Bodor 2')], prof=[prof(4, 'Hegstar'), prof(5, 'Saw')], fins=[])}
    g = dict(MC=MC, collections=collections, DAYS=['Sun'], V=V, res=collections.OrderedDict((k, []) for k in range(1, 14)), info=[],
             BAD=re.compile('scrap'), RAWNAME=re.compile('^$x'), PULLTAG=' - pull-ahead from ', PO={}, CAA=collections.Counter(),
             _cutlen=lambda *a: True)
    exec(_block(os.path.join(PLAN, 'release_check2.py'), 'MS = MC.load()', 'if MC.unused(MS)'), g)
    assert g['res'][3] == [('Sun', 'Bodor 2', 'inactive in Plant setup', '2 rows')]              # blocks the release
    assert g['info'] == [('Sun: 1 rows on Hegstar, not in Plant setup (no plan code there)', '')]   # only noted
