# #526 (ADR 0066): the pieces a cutting paper recorded, timed by the ONE rule (cut_time.py) and sized like the plan, for
# the app to set against the hours the laser worked. A plate's material is read by one rule (materials.py) for both.
#   python -m pytest engine/plan_build/tests/test_piece_times.py
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); PLAN = os.path.join(os.path.dirname(HERE), 'plan'); sys.path.insert(0, PLAN)
import pytest
import cut_time as CT, machines as MC, materials, piece_times as PT

ROOT = os.path.normpath(os.path.join(HERE, '..', '..', '..', '..'))          # planner/: the library shipped with it
MODEL = '14002E13M13'


@pytest.fixture(scope='module')
def tab():
    return CT.table(ROOT)


def test_one_rule_names_the_plate():
    assert [materials.plate(m, p) for m, p in [('M.S', 'Tank base'), ('S.S', 'plate'), (float('nan'), 'S.S plate for monoblock'),
                                               ('AluZinc', 'Iron Sheet'), ('GI sheet', 'x'), ('Aluminium', 'x'), ('', 'Non magnetic plate')]] == \
        ['MS HR', 'SS', 'SS', 'Aluzinc', 'GI', 'Aluminium', 'SS']


def test_a_parts_row_is_its_pieces_of_the_named_part(tab):
    one, five = PT.timed([dict(machine='BOD1', model=MODEL, item='TN', qty=1, names=['nothere', 'tankbase']),
                          dict(machine='BOD1', model=MODEL.lower(), item='TN', qty=5, names=['Tank base'])], tab=tab)
    assert one['found'] and one['cut_mm'] > 2 * (1537 + 857) * 0.9 and one['pierces'] >= 1
    speed, pierce, how = CT.figure(tab, 'BOD1', CT.CARBON, 5.0)
    assert one['travel_min'] == pytest.approx(one['cut_mm'] / speed / 60) and one['pierce_min'] == pytest.approx(one['pierces'] * pierce / 60)
    assert 0.4 < one['sheets'] < 0.6 and one['how'] == []                           # 1537 x 857 on a 1220 x 2440 sheet
    for k in ('cut_mm', 'pierces', 'travel_min', 'pierce_min', 'sheets'):
        assert five[k] == pytest.approx(5 * one[k])


def test_the_lasers_own_rows_time_it(tab):
    b1, b2 = PT.timed([dict(machine=m, model=MODEL, item='TN', qty=1, names=['tankbase']) for m in ('BOD1', 'BOD2')], tab=tab)
    assert b1['cut_mm'] == b2['cut_mm'] and b2['travel_min'] > b1['travel_min']     # the 3000W cuts 5 mm slower


def test_a_whole_component_is_every_laser_part_of_it_by_its_pieces_a_unit(tab):
    whole, = PT.timed([dict(machine='BOD1', model=MODEL, item='CF', qty=2)], tab=tab)
    names = ['Tapchanger Support', 'Base foot', 'HV pressing beam upper', 'LV pressing beam upper', 'HV/LV pressing beam lower', 'Core clamp bridge assembly']
    per = [2, 2, 1, 1, 2, 2]
    each = PT.timed([dict(machine='BOD1', model=MODEL, item='CF', qty=2 * n, names=[x]) for x, n in zip(names, per)], tab=tab)
    assert all(e['found'] for e in each)
    for k in ('cut_mm', 'pierces', 'travel_min', 'sheets'):
        assert whole[k] == pytest.approx(sum(e[k] for e in each))


def test_the_apps_components_split_the_librarys_groups():
    import pandas as pd
    P = pd.DataFrame(dict(grp=['TN', 'TN', 'TC', 'TC', 'CF'], set_group=['TN', 'MB', 'TC', 'AR', 'CF']))
    assert [list(PT.of_item(P, i).index) for i in ('TN', 'MB', 'TC', 'AR', 'CF', 'CB')] == [[0], [1], [2], [3], [4], []]


def test_what_the_library_has_not_is_said_never_guessed(tab):
    a, b, c = PT.timed([dict(machine='BOD1', model=MODEL, item='TN', qty=3, names=['zzz']),
                        dict(machine='BOD1', model='NOPE', item='TN', qty=1),
                        dict(machine='BOD1', model=MODEL, item='CB', qty=1, names=['tankbase'])], tab=tab)   # a tank part is no cable box part
    assert not a['found'] and not b['found'] and not c['found'] and a['why'] and b['why']


def test_handling_per_sheet_is_part_of_the_rule_only_once_set(tab):
    ms = {'BOD1': dict(active=True, thk=[None, None], speed=35, handling=6), 'BOD2': dict(active=True, thk=[None, 5], speed=35)}
    assert MC.handling('Bodor 1', ms) == 6.0 and MC.handling('Bodor 2', ms) == 0.0 and MC.handling('Bodor 1', None) == 0.0
    tm = CT.Timer(ms, tab)
    assert tm.minutes('Bodor 1', 'MS HR', 5.0, 21000, 54, 2.0) == pytest.approx(25.9 + 12)
    assert tm.minutes('Bodor 2', 'MS HR', 5.0, 21000, 54, 2.0) == pytest.approx(tm.minutes('Bodor 2', 'MS HR', 5.0, 21000, 54))
    assert tm.notes([('Bodor 1', 'MS HR', 5.0), ('Bodor 2', 'MS HR', 5.0)])['handling_min'] == {'Bodor 1': 6.0, 'Bodor 2': 0.0}
