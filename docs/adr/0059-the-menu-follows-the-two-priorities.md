# The menu follows the app's two priorities, the assistant first

Beda 12-12 (epic #509; #513). Builds on spec #103 (one menu, three levels: section, page, view) and ADR 0034 (one access matrix).

Beda set the app's two priorities on 12-12: track production, and plan every product in every department, with the AI assistant as the most important element. The menu still read the plant's day the old way: Dashboard, Planning, Tracking, Shifts and Administration as five sections, the assistant only a button in the top bar, and `/` opening the Plan Tracker.

## Decision

1. **Four sections, in this order:** Assistant, Tracking, Planning, Setup (`lib/domain/appNav.ts`, the one menu model).
   - **Assistant**: the assistant's page (`/ai`), for whom the assistant is open (`aiVisibleFor`); the top bar's button still opens it as a window on any page.
   - **Tracking**: Dashboard (its main page), Plan Tracker, Trace, Log, Shifts, Closing.
   - **Planning**: Orders, Plans (its main page), Machine plan, Capacity.
   - **Setup** (was Administration): Plant, Planning library, Users, Change history.
2. **`/` opens the assistant** for whom it is open, while the server has its key; for anyone else, the first screen they see, as before (`firstVisiblePath`).
3. **The phone's bottom bar** is Assistant, Tracking, Planning, then More (the drawer, Setup in it). The menu's Assistant entry (sidebar, drawer, bar) opens the assistant's page; the top bar's button still opens it as a window beside the page on screen.
4. **Nothing else moves:** no page, address, view, name or right changes. A page's place is the menu's business only; every screen still guards itself on the server.
5. A new screen of either priority takes its place in one of the two sections (the management report under Tracking, later plans of LV, MB and the stages after cutting under Planning). A screen outside them needs Beda's word first (#509).

## Considered Options

- **A home page of tiles** (assistant box, today's figures, links). Rejected for now: the Dashboard already is the plant at a glance, and a third front page would be one more screen to keep; the assistant is the front door.
- **Keep Dashboard and Shifts as sections of their own.** Rejected: both are tracking, and five sections plus the assistant do not fit the phone's bar.
- **Rename pages to the roadmap's words** ("Plan orders", "Planner"). Rejected: people know the screens by their names; this change moves places only.

## Consequences

- Links, bookmarks and the search (Ctrl+K) are unchanged; the search lists Setup's pages under "Setup".
- An account without the assistant sees three sections, and its home is what it was.
