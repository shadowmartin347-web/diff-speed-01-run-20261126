# diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/shadowmartin347-web/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/shadowmartin347-web/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0, written for the
`diff-speed-01-run-20261126` competition ("Diff two texts faster, 27 November 2026").

- `solve.js` — dependency-free ES module. `run({ old, new })` returns exactly
  makefun-diff 1.0.0's patch as one JSON string: lines cut after every `\n`,
  longest common prefix then suffix kept, then Myers's greedy search on what
  is left (furthest into the old text wins each diagonal; a deletion wins a
  tie with an insertion; no edge diagonal pruned; every run of equal lines
  followed to its end), hunks of up to 3 kept lines around each change run,
  runs at most 6 kept lines apart sharing a hunk, deletions before insertions.
  Verified byte-exact against the reference on the practice set and on 3,075
  differential fuzz cases (hand-built edges + random small/medium pairs with
  replacements, deletions, insertions, doublings, swaps, block moves, CRLF
  and missing final newlines).
- `main.ts` — the harness driver: reads `/input/cases.json`, answers each
  case with `run`, writes `/output/answers.json`. Turns V8's incremental
  marking off before importing `solve.js`, as the house baseline does.

## How it is faster

Three changes, all inside the same exact rule: every distinct line is
interned once to a small integer id, so the search compares integers instead
of re-scanning strings; the search keeps only one `Int32Array` per edit
distance `d` (the `x` each diagonal reaches after its snake), with no object
allocated per step, and the edit script is rebuilt by walking those arrays
backwards instead of carrying a linked history forwards; the patch is
rendered straight from the interned ids, one string push per output line.
No lookup tables, no dependencies, no native code, no cache between cases.

## Run it

```sh
MAKEFUN_INPUT_DIR=<input dir> MAKEFUN_OUTPUT_DIR=<output dir> node main.ts
```

Node 22.

---

<sub>Entered on [make.fun](https://make.fun/?ref=82qd6wet&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
