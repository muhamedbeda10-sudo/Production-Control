# Routing is one table the engine reads

Beda wants to see, for every part of TR, LV (USS + PSS) and MB, the stages and machines it passes (14-12, #762). The route lived as engine constants (`NO_STAGE`, `MB_PRESS`, `txFinish`), the Excel summary and the MB paper forms. It is now one table, Planning library › Factory settings › **Routing** (`LibRouting`): per line and component (and one part by its Parts # where its route differs) the steps in order, each step's stage, the paper machine names allowed and the step the component is finished at. One rule reads it (`lib/domain/rules/routing.ts`): the engine takes a component's stages (`noStage`), its finishing stage (`finishOf`) and its press (`pressed`) from it, and a paper row off its part's route is flagged on the recording card and in Data quality (Off route), recorded and counted as it is. The seed (`DEFAULT_ROUTING`) is the old constants plus the MB forms' per-code routes and the machines the papers named, so no figure moved (number lock unchanged); an old inputs export reads the seed.

## Considered Options
- A read-only view drawn from the constants: no second source, but a route change stays a code change and the papers' machines are checked nowhere.
- Routing beside the constants (the engine keeps its own): two sources of a component's stages.

## Consequences
- Editing a route is a rule change made in data: a step taken out or a finish moved changes the figures on the next run (the table moves `TrackMeta.importedAt` like every setting).
- A part's own steps are its stages before welding (cut, bent, pressed); from welding on it goes with its component. `partNo` 0 = the whole component. 'Finished here' is read for TR only (its components finish at different stages); MB and LV components finish at Painting as before.
- TR keeps one route per component; each part's cutting machine stays the Cut parts' `machine`. LV rows check against USS or PSS (the same seed). Trace's BoM map, Capacity and the planner do not read routing yet.
