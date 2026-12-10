# Handoffs

An approved plan, written so a writer thread can execute it without the planning conversation.

- One file per plan: `H<n>_<topic>.md` (next number: **H6**; H1-H5 lived in the old project's files and are not here).
- Written by the planning thread once Beda approves the plan, committed on `dev`.
- Holds: the goal in Beda's words (with the time of the approval), scope (both lines, TR and LV, or why a line has nothing to do), the steps in order (S1, S2, ...), the decision number(s) reserved for it (see CLAUDE.md, Decisions), the checks before merge, and what is out of scope.
- The writer thread ticks each step (`[x]`) with its PR as it merges, so any later thread can see where the plan stands.
