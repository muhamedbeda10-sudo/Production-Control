# Nesting bench

Measures the nesting engine against the operator's real CypNest programs. Read-only on the library.

- **Blocks.** One block per operator nest file and sheet size: 153 blocks, 2,338 sheets, from `10_TX_Library/nesting/patterns/tx_nest_patterns.json.gz`.
- **Pieces.** The engine gets the operator's exact pieces and quantities. The default uses his own outlines, so the test is engine against engine. With `SHAPES=lib` it uses the library outline where one matches.
- **New order.** By default (`new`) the order's own programs are kept out of the operator-program reuse (D164), as for an order that was never cut before.

## Run

On the PC, from `planner/97_App/tools/nest_bench` (Python of the planner venv):

```
python make_blocks.py <planner root>                     # writes blocks.csv (once; same file -> same block ids)
python run.py <planner root> <out_dir> 14 repeat_fill all # all blocks, 14 at a time, biggest first
python report.py <out_dir>                               # our sheets vs the operator's, per method
```

- `run.py` takes these methods, comma-separated: `rect`, `hybrid`, `repeat_fill`, `auto`, and `kK`.
  - `kK` is a fixed kit of K whole units, for the batch study: `k1,k2,k3,k4,k6,k8`.
  - Write `python report.py <out_dir> kits` for that table.
- To choose blocks, give ids (`B075,B078`) or a filter (`filter:pieces<=2000`).
- Set `ORDER=small` to run the small blocks first.
- `run.py` skips a job whose result JSON is already there. To re-run a job, delete its JSON. Leaving the cache folder in `<out_dir>/cache` gives the warm timing.
- Set `NESTBOLT` when the binary is not in `engine/nestbolt`. Without Nestbolt, every method nests with rectangles only.
- `keys.py` holds the keys both scripts share (piece type, sheet size, result file name), so blocks.csv and the bench always agree.
- `run.py` points `NEST_SETTINGS` at a file that does not exist, so every PC nests with the methods' own settings; each JSON records them (`nest_settings`).
- One result JSON per job holds:
  - our sheets and programs, against the operator's sheets and programs;
  - the lower bound `ceil(true area / sheet area)`;
  - the layout chosen and the kit sizes tried (`choice.cands`);
  - the run time, geometry problems (`n_bad`), and whether every piece was placed (`placed_ok`).

## Limits

- **Units are inferred.** `make_blocks.py` guesses a block's unit count from its piece counts (ties go to the folder's `NNU`). So `k6` is 6 kits of the block's pieces, which is 6 transformers only when `units` matches `units_folder`. Check that column before reading the kit table as whole units.
- **One block = one thickness.** A unit is complete only when every thickness of its order is cut. The kit table is per block; to judge a batch for a whole order, read the blocks of that order together.
- **Server.** The live server has 2 cores and runs the app too. Run at most `1` job at a time there (`python run.py <root> <out_dir> 1 ...`). Measured 09-12: 9 blocks cold 23 min, warm 47 s.
