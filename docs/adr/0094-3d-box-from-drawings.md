# The meter boxes in 3D, drawn from their drawings

Beda wants every part of the Single and Double meter box seen in 3D on Trace, complete or missing at a glance (#734). The design department's files he has are SolidWorks PDFs (2D); he chose (card 14-12) to have the boxes drawn from them rather than wait for a STEP file. So each box is **data in the domain** (`lib/domain/boxModel.ts`: every part's code, pieces per box, the MB parts map component that counts it, its plates and blocks at the drawings' sizes and where it moves when exploded), **joined to the BoM map by code** in one feed (`lib/tracking/box3d.ts`: the line whose name holds the code, else the whole component, else "Not on the map"; an SMB part on the shared MB map's DMB line until #731), and drawn by **three.js**, the one 3D library, loaded only when the 3D view opens so no route's first load grows.

## Considered Options
- A STEP / glTF file from SolidWorks: exact shapes, but none to hand; the model's codes and states stay the same if one replaces the drawn shapes later.
- A picture of the assembly drawing with coloured balloons: cheap, but no exploded view and hidden inner parts.
- react-three-fiber over three.js: friendlier in React, but two more packages for one view.

## Consequences
- A new box version (or TR / LV drawings) is a new model entry, not a screen change.
- The shapes are simplified (bends, holes and louvres drawn as plates and blocks); the codes, quantities and states are exact.
