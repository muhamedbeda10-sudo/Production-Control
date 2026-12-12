# #256 (PLN-3, ADR 0033): the plan puts no Bodor work on a Bodor inactive in Plant setup, and the release check
# (item 3) fails on every row on an inactive machine (a machine with no plan code there is only noted).
#   assignment   plan.py's Bodor block run on a small day: Bodor 2 off -> every nest group on Bodor 1; both on -> both used
#   release      release_check2's row checks run on a day with rows on Bodor 2 (off) and Hegstar (no plan code)
# #492 (ADR 0054): a thickness goes only on a Bodor whose Plant setup range holds it; release item 3 fails on a row on a
# Bodor that does not cut its thickness. The list is {plan code: {active, thk}}; an older build's {plan code: active} is
# still read (the tests of #256 below keep that shape).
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


DAY = dict(model=['M1', 'M1', 'M2', 'M2', 'M3', 'M4'], thk=[3.0, 5.0, 3.0, 6.0, 2.0, 8.0], sheets=[4.0, 3.0, 5.0, 2.0, 6.0, 1.0])
BEFORE = ['Bodor 1', 'Bodor 1', 'Bodor 2', 'Bodor 2', 'Bodor 2', 'Bodor 1']      # DAY's rows as planned before #492


def _lasers(**thk):
    """both Bodors active, each with its Plant setup thickness range (none given = no range typed)"""
    return {c: dict(active=True, thk=thk.get(c, [None, None])) for c in ('BOD1', 'BOD2')}


def _assign(tmp_path, monkeypatch, machines, day=DAY):
    monkeypatch.chdir(tmp_path)
    if machines is None: monkeypatch.delenv('PLAN_MACHINES', raising=False)
    else: monkeypatch.setenv('PLAN_MACHINES', json.dumps(machines))
    g = {'pd': pd, 'MC': MC, 'flags': []}
    exec(_block(os.path.join(PLAN, 'plan.py'), 'SH=', '    k=min'), g)          # the real sheet sizes and minutes per sheet
    g['L'] = pd.DataFrame(dict(day, day='Sun', size='1220x2440'))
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


def _ms(**active):
    """a machine list as the helpers read it: {plan code: {active}} with no thickness range"""
    return {c: dict(active=on) for c, on in active.items()}


def test_no_bodor_active_keeps_both_and_the_release_check_lists_them():
    ms = _ms(BOD1=False, BOD2=False)
    assert MC.lasers(ms) == ['Bodor 1', 'Bodor 2'] and MC.lasers(_ms(BOD1=True)) == ['Bodor 1', 'Bodor 2']   # no code: still used
    assert MC.pick('Hegstar', _ms(HEG=False)) == 'Saw' and MC.pick('Hegstar', _ms(HEG=False, SAW=False)) == 'Hegstar'
    assert MC.pick('Saw', _ms(HEG=False)) == 'Saw'
    assert MC.off('Bodor 1', ms) == 'inactive in Plant setup' and MC.off('Hegstar', ms) == 'not in Plant setup'
    assert MC.off('Bodor 1', None) == '' and MC.unused(_ms(BOD1=True, BOD3=True, PUN1=False)) == ['BOD3']


def test_a_list_kept_by_a_build_made_before_492_is_read_with_no_thickness_range(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path); monkeypatch.setenv('PLAN_MACHINES', json.dumps({'BOD1': True, 'BOD2': False}))
    ms = MC.from_env()
    assert ms == MC.load() == {'BOD1': dict(active=True), 'BOD2': dict(active=False)}
    assert json.load(open(tmp_path / 'machines.json')) == {'BOD1': True, 'BOD2': False}      # the file as the build was given it
    assert MC.cuts('Bodor 1', 20, ms) and MC.off('Bodor 2', ms, 3) == MC.INACTIVE


def _bodor(n, machine, thk=3): return [n, machine, 'MS HR', thk, '1220 x 2440', 'M1', 'SO', 'MO', 'TN', f'Plate {n}', 1, 2, 1.0, None, None]


def _release(tmp_path, monkeypatch, machines, bodor, prof=()):
    """release_check2's row checks (items 1 to 4) on one day of a build made with this machine list"""
    monkeypatch.chdir(tmp_path)
    json.dump(machines, open('machines.json', 'w'))
    g = dict(MC=MC, collections=collections, DAYS=['Sun'], V={'Sun': dict(bodor=bodor, prof=list(prof), fins=[])},
             res=collections.OrderedDict((k, []) for k in range(1, 14)), info=[], BAD=re.compile('scrap'), RAWNAME=re.compile('^$x'),
             PULLTAG=' - pull-ahead from ', PO={}, CAA=collections.Counter(), _cutlen=lambda *a: True)
    exec(_block(os.path.join(PLAN, 'release_check2.py'), 'MS = MC.load()', 'if (unk := MC.unused(MS))'), g)
    return g


def test_release_item_3_lists_rows_on_inactive_or_unknown_machines(tmp_path, monkeypatch):
    prof = lambda n, m: [n, m, 'M1', 'SO', 'MO', 'TN', f'Bar {n}', '5 x 50 x 300', 1, 2, None, '']
    g = _release(tmp_path, monkeypatch, {'BOD1': True, 'BOD2': False, 'SAW': True, 'FIN': True},
                 [_bodor(1, 'Bodor 1'), _bodor(2, 'Bodor 2'), _bodor(3, 'Bodor 2')], [prof(4, 'Hegstar'), prof(5, 'Saw')])
    assert g['res'][3] == [('Sun', 'Bodor 2', 'inactive in Plant setup', '2 rows')]              # blocks the release
    assert g['info'] == [('Sun: 1 rows on Hegstar, not in Plant setup (no plan code there)', '')]   # only noted


# ---------------- #492: a thickness goes only on a laser that cuts it ----------------
def test_a_thickness_goes_only_on_a_bodor_that_cuts_it(tmp_path, monkeypatch):
    g = _assign(tmp_path, monkeypatch, _lasers(BOD1=[1, 5], BOD2=[1, 16]))             # the 3 kW Bodor: up to 5 mm
    L = g['L']
    assert set(L[L.thk > 5].machine) == {'Bodor 2'} and set(L[L.thk <= 5].machine) == {'Bodor 1', 'Bodor 2'}   # thin work still shared
    assert g['flags'] == []
    assert json.load(open(tmp_path / 'machines.json'))['BOD1'] == dict(active=True, thk=[1, 5])     # kept for the release check


def test_the_balance_pass_moves_no_nest_onto_a_bodor_that_does_not_cut_it(tmp_path, monkeypatch):
    day = dict(model=['M1', 'M2', 'M3', 'M4', 'M5'], thk=[8.0, 8.0, 8.0, 8.0, 3.0], sheets=[3.0, 3.0, 3.0, 3.0, 1.0])
    g = _assign(tmp_path, monkeypatch, _lasers(BOD1=[None, 5]), day)
    assert list(g['L'].machine) == ['Bodor 2'] * 4 + ['Bodor 1']                # Bodor 2 carries 9 h, Bodor 1 stays light
    assert len(set(_assign(tmp_path, monkeypatch, _lasers(), day)['L'].machine[:4])) == 2      # no range: the same day is shared


def test_no_thickness_range_plans_the_day_as_before(tmp_path, monkeypatch):
    for ms in (None, {'BOD1': True, 'BOD2': True}, _lasers(), _lasers(BOD1=[1, 16], BOD2=[1, 16])):
        assert list(_assign(tmp_path, monkeypatch, ms)['L'].machine) == BEFORE


def test_a_thickness_no_bodor_cuts_is_planned_and_flagged(tmp_path, monkeypatch):
    g = _assign(tmp_path, monkeypatch, _lasers(BOD1=[1, 5], BOD2=[1, 6]))
    L = g['L']
    assert set(L[L.thk == 6].machine) == {'Bodor 2'} and L[L.thk == 8].machine.iloc[0] in MC.BODORS       # still planned
    assert g['flags'] == [('Sun', 'M4', '', 8.0, 'no active laser cuts this thickness in Plant setup', 0, 0)]


def test_a_machine_cuts_what_its_plant_setup_range_holds():
    ms = _lasers(BOD1=[1, 5])
    assert MC.cuts('Bodor 1', 5, ms) and not MC.cuts('Bodor 1', 6, ms) and not MC.cuts('Bodor 1', 0.8, ms) and MC.cuts('Bodor 2', 20, ms)
    assert MC.cuts('Bodor 1', 20, None) and MC.cuts('Bodor 1', 20, _ms(BOD1=True)) and MC.cuts('Hegstar', 20, ms)   # no list / no range typed / no plan code
    assert MC.off('Bodor 1', ms, 8) == 'does not cut 8 mm in Plant setup' and MC.off('Bodor 1', ms, 5) == '' and MC.off('Bodor 1', ms) == ''
    off = {'BOD1': dict(active=False, thk=[1, 5]), 'BOD3': dict(active=True, thk=[None, None])}
    assert MC.off('Bodor 1', off, 8) == MC.INACTIVE and MC.lasers(off) == ['Bodor 2'] and MC.unused(off) == ['BOD3']


def test_release_item_3_lists_rows_on_a_bodor_that_does_not_cut_their_thickness(tmp_path, monkeypatch):
    g = _release(tmp_path, monkeypatch, _lasers(BOD1=[1, 5], BOD2=[1, 16]),
                 [_bodor(1, 'Bodor 1', 5), _bodor(2, 'Bodor 1', 8), _bodor(3, 'Bodor 1', 8), _bodor(4, 'Bodor 2', 8), _bodor(5, 'Bodor 1', 0.8)])
    assert g['res'][3] == [('Sun', 'Bodor 1', 'does not cut 8 mm in Plant setup', '2 rows'),
                           ('Sun', 'Bodor 1', 'does not cut 0.8 mm in Plant setup', '1 rows')]      # blocks the release
    assert g['info'] == []
