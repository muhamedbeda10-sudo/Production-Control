import "server-only";

// The Floor: worklists, stages, stops and machines.
// One of the assistant's guides (lib/domain/aiGuides.ts): it comes into a chat
// when a question works in this part of the app, and stays for the whole chat.

export const FLOOR_GUIDE = `Worklists and stages
- The Floor's worklists are read as their screens show them: get_cut_worklist (Fabrication — the Floor page's lines: what the weekly plan asks of it by today, the backlog with it), get_dept_worklist (Welding, ShotBlast, Painting — the Floor page's lines with how long each has waited, the queue from upstream, due dates, pushed and priority lines, the run order, returns), get_lv_worklist (the panels' Punching, Bending, Painting). Where each stage is RECORDED: the transformers' Fab on the Plan Tracker's Fab column and on its Floor page (Floor → Fabrication), the same figure either way, and every transformer stage after it on its Floor page — Floor → Welding lists the lines Fabrication finished, what Welding records there goes down to Shot Blast's page, then Painting's. EVERY panel stage is recorded on its own Floor page alone: Floor → LV Punching (what the plan asks, a meter box's Box assy and Bottom cover assy with a second line for their press), LV Bending (what was punched — pressed), LV Painting (what was bent). The LV Plan Tracker records nothing: it only reads, and it has no Delivered column. The Weld, SHB and Paint columns of the transformers' tracker only read. Where an order's pieces stand NOW, and what each bay has finished that the next has not taken, is get_floor_pieces (the 3D Floor, both lines), get_floor_machines (what each machine is doing now — stopped, running, no job — and the people in today). The shift log's recorded days are get_shift_history; lost time by cause (the machine stops) get_delay_pareto; the Close-out log's rows needing an MO or still to close get_closeout_open_rows.
- What looks wrong in today's records — a department that produced but saved no shift day, a stop left open, a close-out row waiting too long, a component recorded past its order, an old return — is get_data_guard; read it before asking someone to fix what they recorded.

Machines
- Work is not planned onto machines: the app keeps a fixed machines list for the shift log and the machine stops alone (there is no screen to edit it) — never offer to put a line on a machine or plan the machines.
- Tanks are recorded as quantities, like every other component — there are no tank serials, leak-test records or barcodes in the app.`;
