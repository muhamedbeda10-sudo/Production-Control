# One repository: the planner lives in `planner/`

Formerly D206 (replaces D197 for the planner's branches).

The cutting planner (Python engine, the TX library, nesting) was its own repo, Planning-. It was merged into Production-Control as `planner/` with its full history, so one PR can change the app and the planner together and one branch flow applies to both. They still ship as two images, each built only when its own files change, and talk over HTTP only (ADR 0014). Build and test commands: `CLAUDE.md`, `DEPLOY.md`.

_No rule test: a process or hosting decision, nothing in the code computes it._
