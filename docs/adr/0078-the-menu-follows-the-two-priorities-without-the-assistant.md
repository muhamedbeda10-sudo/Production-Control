# The menu follows the app's two priorities, without an assistant

Superseded by ADR 0130 (22-12: five pages and a Setup button); `/` still opens the first screen the person sees.

Supersedes ADR 0059 (the menu follows the two priorities, the assistant first) and ADR 0066 (the /ai bundle raised for the chat's camera). Follows ADR 0077 (the app has no AI of its own; Claude works it through the API).

Beda 13-12 (#590): the chat assistant leaves the app; the project's Claude does its work through the API. The menu of ADR 0059 put the assistant first: its own section, `/` opening it, a tile in the top bar and the first tab of the phone's bar. With no assistant, those places go; the rest of ADR 0059 stands.

## Decision

1. **Three sections, in this order:** Tracking, Planning, Setup (`lib/domain/appNav.ts`, the one menu model).
   - **Tracking**: Dashboard (its main page), Plan Tracker, Trace, Log, Shifts, Closing.
   - **Planning**: Orders, Plans (its main page), Machine plan, Capacity.
   - **Setup**: Plant, Planning library, Users (Accounts, Feature flags), Change history. AI assistant settings are gone.
2. **`/` opens the first screen the person sees** (`firstVisiblePath`).
3. **The phone's bottom bar** is Tracking, Planning, then More (the drawer, Setup in it). The top bar has no assistant tile; the inbox stays there.
4. A right-click menu and a chart's ⓘ have no "Ask AI" any more.
5. **Nothing else moves:** no other page, address, view, name or right changes. A new screen of either priority takes its place in one of the two sections; a screen outside them needs Beda's word first (#509).
6. The `/ai` and `/admin/ai` pages and their bundle exceptions (`tests/guards/baseline/bundleBudget.json`) are gone with them.

## Considered Options

- **Keep the assistant's section as a link to the Claude project.** Rejected: the app would point to a place outside it that only Beda opens, and the inbox already carries what Claude sends.
- **The menu of ADR 0059 before the assistant section** (a home of tiles, Dashboard and Shifts as sections). Rejected then for the reasons ADR 0059 gives, and nothing here changes them.

## Consequences

- Old links to `/ai` and `/admin/ai` answer the app's not-found page.
- Every account sees the same three sections it saw before, without the assistant's.
