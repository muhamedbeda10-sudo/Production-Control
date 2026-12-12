# EXPERIMENT (#482): the scheduler's inputs for w50_compare.py. <work>/sched_params.json (weekly_plan_file, weekly_sheet,
# start_date, lead_days) -> plan.py's rates pass (simulate.rates_pass) -> <work>/inputs.pkl (orders, rates, start, weekly plan).
# Usage: ATC_ENGINE=<planner>/97_App/engine python rates_pass.py <work>
import json, os, pickle, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'engine', 'scheduler'))
import simulate

W = os.path.abspath(sys.argv[1])
P = json.load(open(os.path.join(W, 'sched_params.json'), encoding='utf-8-sig'))
orders, need, start, rate, mo_of, od = simulate.rates_pass(W, P)
pickle.dump(dict(orders=orders, need=need, start=start, rate=rate, wp=P['_weekly_plan']), open(os.path.join(W, 'inputs.pkl'), 'wb'))
print(len(orders), 'orders from', start)
