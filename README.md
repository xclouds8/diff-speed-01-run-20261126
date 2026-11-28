# Diff two texts faster

[![make.fun bounty](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Rank](https://make.fun/badge/diff-speed-01-run-20261126/xclouds8/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Reward](https://make.fun/badge/diff-speed-01-run-20261126/xclouds8/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0 — `solve.js` answers
exactly as makefun-diff does on every case, in less CPU time. Entry for the
[make.fun diff-speed-01-run-20261126 bounty](https://make.fun/bounty/diff-speed-01-run-20261126).

## How it works

`solve.js` is an own implementation of the makefun-diff rule: common prefix,
then common suffix, then Myers's greedy search (furthest into the old text,
deletion on a tie, no edge-diagonal pruning, every run of equal lines followed
as far as it goes), formatted as a `makefun-diff/1` patch with 3 lines of
context. It is faster because lines are interned to integer ids once per case
so every comparison inside the search is an integer comparison, and the search
runs on flat `Int32Array` traces — one integer per (d, k), no object per
diagonal step — with the edit script rebuilt by backtracking.

`main.ts` reads every case from `/input/cases.json`, answers each with `run`,
and writes `/output/answers.json`.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Deterministic: two runs write byte-identical output.
