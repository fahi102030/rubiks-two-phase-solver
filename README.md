# Rubik's cube solver (make.fun rubiks-cube-solver-01)

`main.ts` reads each `cube.txt` and writes the shortest solution it finds in the half-turn metric.

`solver.mjs` is a Kociemba two-phase search, with its tables built at start-up. After the first solution it keeps searching for shorter ones, from six views of the cube (the cube, its inverse, and each turned about the URF diagonal). Search budgets count nodes, never the clock, so two runs write the same bytes. `cube.mjs` is the kit's cubie model (cubejs-derived, MIT, see NOTICE).

Local run: `MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts`
