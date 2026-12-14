# No 3D view in the app

Beda 14-12 (#769): the 3D meter boxes and transformers on Trace were not accurate enough to rely on (drawn by hand from 2D PDFs and DXF sheets: plates and blocks, approximate placements, borrowed shapes), so he had them removed from the app entirely. The BoM map shows its tree only; the Planning library's 3D shapes table (`LibShape3d`) is dropped and three.js leaves the dependencies.

## Considered Options
- STEP / glTF exports of each assembly from SolidWorks: exact, but needs the design office's exports; the way back if a 3D view is wanted again.
- Reading the DXF sheets automatically: still 2D views, still guessed in depth.
- The four replaced decisions, deleted here: 0094 (meter boxes drawn from the design PDFs as data in the domain), 0095 (transformers from the library's cut-part sizes by one placement table), 0096 (drawn plates in a Planning library table), 0098 (one drawn reference per group of alike BoMs).

## Consequences
- The BoM map feed carries no box kind, box version or off-map parts; a parts map line's linked cut parts carry no sizes or plates.
- Migration `20270104090000_drop_lib_shapes_3d` drops the table and its rows (the 14002E13M13 pilot plates).

_No rule test: a removal, nothing in the code computes it any more._
