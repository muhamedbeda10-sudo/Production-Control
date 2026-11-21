import "server-only";

// The Floor: worklists, stages, stops and machines.
// One of the assistant's guides (lib/domain/aiGuides.ts): it comes into a chat
// when a question works in this part of the app, and stays for the whole chat.

export const FLOOR_GUIDE = `Worklists and stages
- The Floor's worklists are read as their screens show them: get_cut_worklist (Fabrication — the Floor page's lines: what the weekly plan asks of it by today, the backlog with it), get_dept_worklist (Welding, ShotBlast, Painting — the Floor page's lines with how long each has waited, the queue from upstream, due dates, pushed and priority lines, the run order, returns), get_lv_worklist (the panels' Punching, Bending, Painting). Where each stage is RECORDED: a line's first stage on the Plan Tracker (the transformers' Fab column, the panels' Punch with its Press) — Fabrication on its Floor page too (Floor → Fabrication), the same figure either way — and every stage after it on its Floor page — Floor → Welding lists the lines Fabrication finished, what Welding records there goes down to Shot Blast's page, then Painting's; the panels' Bending and Painting the same. The panels' Bending is typed on the LV Plan Tracker too (its Bend column): the one total, from either screen. The Weld, SHB, Paint (and the panels' Paint) columns of the trackers only read. Where an order's pieces stand NOW, and what each bay has finished that the next has not taken, is get_floor_pieces (the 3D Floor, both lines), get_floor_machines (what each machine is doing now — stopped, running, no job — and the people in today). The weekly plan's capacity check is get_plan_capacity; the shift log's recorded days and productivity get_shift_history; the Close-out log's rows needing an MO or still to close get_closeout_open_rows.
- What looks wrong in today's records — a department that produced but saved no shift day, a stop left open, a close-out row waiting too long, a component recorded past its order, an old return — is get_data_guard; read it before asking someone to fix what they recorded.

Machines
- Work is not planned onto machines: the app keeps the machines list (Machines & lines) for the shift log and the machine stops alone — never offer to put a line on a machine or plan the machines.
- Tanks are recorded as quantities, like every other component — there are no tank serials, leak-test records or barcodes in the app.`;
