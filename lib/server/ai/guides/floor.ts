import "server-only";

// The Floor: worklists, stages, stops and machines.
// One of the assistant's guides (lib/domain/aiGuides.ts): it comes into a chat
// when a question works in this part of the app, and stays for the whole chat.

export const FLOOR_GUIDE = `Production
- What was made — a day's and a shift's pieces per machine, the departments' table against the target, done against the TX / MB / LV plans, the delayed MOs with why late, the expected delivery, the reason and the action — is get_production_report (the tracking engine's report of the recorded papers; the newest recorded day when no date is asked). Quote its figures as they are; never recompute them with SQL. The recorded rows are read as "TrackRowLive" (the rows the engine counts: none 'sheet-gone', none voided); "TrackRow" itself is not readable.

Worklists and stages
- The Floor's worklists are read as their screens show them: get_cut_worklist (Fabrication — the Floor page's lines: what the weekly plan asks of it by today, the backlog with it), get_dept_worklist (Welding, ShotBlast, Painting — the Floor page's lines with how long each has waited, the queue from upstream, due dates, pushed and priority lines, the run order, returns), get_lv_worklist (the panels' Punching, Bending, Painting). Where each stage is RECORDED: EVERY stage on its own Floor page alone — the Plan Trackers of both lines only read. The transformers: Floor → Fabrication (three tables: due today, the backlog, and the rest of the open orders where pieces cut ahead of the plan are recorded), Welding (the lines Fabrication finished), Shot Blast, Painting, and Floor → Delivered (what each component finished — its painting, the core's shot blast — and was not handed on). EVERY panel stage is recorded on its own Floor page alone: Floor → LV Punching (what the plan asks, a meter box's Box assy and Bottom cover assy with a second line for their press), LV Bending (what was punched — pressed), LV Painting (what was bent). The LV Plan Tracker records nothing: it only reads, and it has no Delivered column.  Where an order's pieces stand NOW, and what each bay has finished that the next has not taken, is get_floor_pieces (the 3D Floor, both lines), get_floor_machines (what each machine is doing now — stopped, running, no job — and the people in today). The shift log's recorded days are get_shift_history; lost time by cause (the machine stops) get_delay_pareto; the Closing page's rows needing an MO or still to close get_closeout_open_rows.
- What looks wrong in today's records — a department that produced but saved no shift day, a stop left open, a close-out row waiting too long, a component recorded past its order, an old return — is get_data_guard; read it before asking someone to fix what they recorded.

Machines
- Work is not planned onto machines: the app keeps a fixed machines list for the shift log and the machine stops alone (there is no screen to edit it) — never offer to put a line on a machine or plan the machines.
- Tanks are recorded as quantities, like every other component — there are no tank serials, leak-test records or barcodes in the app.`;
