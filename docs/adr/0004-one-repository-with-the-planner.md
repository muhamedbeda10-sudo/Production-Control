# One repository: the planner lives in `planner/`

Formerly D206 (replaces D197 for the planner's branches).

The cutting planner (Python engine, the TX library, nesting) was its own repo, Planning-. It was merged into Production-Control as `planner/` with its full history, so one PR can change the app and the planner together and one branch flow applies to both. The two still ship as two images, each built only when its own files change on `master`: the app (`deploy.yml`, everything outside `planner/`) and `atc-planner` (`planner-image.yml`).

## Consequences

- `planner/` keeps its own Python tests (`planner/97_App`: `python -m pytest tests`); run them for any change there.
- The planner talks to the app over HTTP only (ADR 0014); there is no shared code between the two images.
