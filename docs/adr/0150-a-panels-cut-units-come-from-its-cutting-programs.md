# A panel's cut units come from its cutting programs

Beda 28-12: in LV a nesting cuts one unit with a fixed list of programs, each run once; "ماشي، البرامج هي اللي تتحسب". #1432.

## Decision

1. **The list is a table**, `CutProgram` (Setup › Factory settings › Cutting programs): a project by its FG, its programs with their number, name, other names papers write, sheet, minutes, machine, and the day the project counts from. Until one of its rows has a day, the list counts nothing, so it is typed whole first.
2. **Units = the runs of the program run least**; the programs run no more than that are what the next unit lacks. A name two programs share is spread evenly over them. One rule: `lib/domain/rules/cuttingPrograms.ts`. Example: ten programs run 10 times and one run 3 times: 3 units, the next waits for that one.
3. **The engine counts them** (`lib/tracking/engine/programUnits.ts`) on Cutting of every component the project's orders cut there, in the shift whose paper completed the unit, on the order that paper names, else the project's orders as any units. It is pooled over the project's orders.
4. **From that day the programs alone count.** A whole-unit cutting row of the project is kept, reads "compared only", and is in no figure; where its units and the programs' differ, Data quality and the order's page say so. Days before it read as they did.
5. A run is written as a production row: the program as its part, the runs as its quantity.

A project with no list, the transformers and the meter boxes do not change: the locks are the same but for the engine's version.

## Considered

- *Counting both the programs and the message's units*: the same work twice.
- *A parts map of the programs*: a run is not a piece, and which parts each program cuts is not known.
- *Keeping the units when a paper is recorded*: a voided or fixed paper would leave them wrong; every run works them out.
