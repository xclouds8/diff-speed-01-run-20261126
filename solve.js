// Fast drop-in for makefun-diff 1.0.0: run(input) returns exactly the answer
// makefun-diff 1.0.0 returns for { old, new } (patch format makefun-diff/1),
// only faster. Own implementation, written from the rule in the kit's RULES.txt
// (and the header of the reference's index.js); no public drop-in code is used.
//
// How it is faster, with the same output:
//  - Lines are interned to integer ids once per case (one Map for both texts),
//    so every line comparison inside the search is an integer comparison.
//  - Myers's greedy search runs on the ids with flat Int32Array traces: one
//    integer per (d, k), no object allocated per diagonal step, and the edit
//    script is rebuilt by backtracking (the same choices the reference makes:
//    furthest into the old text, deletion on a tie, no edge-diagonal pruning,
//    every run of equal lines followed as far as it goes).
//  - The patch is formatted by the same rule (3 kept lines of context, runs at
//    most 6 kept lines apart share a hunk, deletions before insertions in a run).

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** Split a text into its lines (each keeping its "\n", except possibly the last) and intern each line to an id. */
function tokenize(text, map, lines, ids) {
  let start = 0;
  const len = text.length;
  while (start < len) {
    const nl = text.indexOf('\n', start);
    const end = nl === -1 ? len : nl + 1;
    const line = text.slice(start, end);
    lines.push(line);
    let id = map.get(line);
    if (id === undefined) {
      id = map.size;
      map.set(line, id);
    }
    ids.push(id);
    start = end;
  }
}

function pushRun(runs, kind, count) {
  if (count <= 0) return;
  const last = runs[runs.length - 1];
  if (last !== undefined && last.kind === kind) last.count += count;
  else runs.push({ kind, count });
}

/**
 * The runs of the edit script of A into B (Int32Arrays of line ids), in order.
 * V[d][k + d] holds the old-lines count reached on diagonal k after d edits
 * and its snake, or -1 when the diagonal is dead. The first (d, k) in the
 * reference's iteration order (d ascending, k ascending) that reaches both
 * ends wins; backtracking recomputes each step's choice from the same values.
 */
function myersRuns(A, B) {
  const n = A.length;
  const m = B.length;
  const trace = [];
  // d = 0: the snake from the start on diagonal 0.
  const v0 = new Int32Array(1);
  let x = 0;
  while (x < n && x < m && A[x] === B[x]) x++;
  v0[0] = x;
  trace.push(v0);
  if (x >= n && x >= m) {
    return x > 0 ? [{ kind: KEEP, count: x }] : [];
  }
  let D = -1;
  let kStar = 0;
  outer:
  for (let d = 1; d <= n + m; d++) {
    const prev = trace[d - 1];
    const plen = prev.length;
    const cur = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      const ui = k + d - 2; // index of diagonal k-1 in prev
      const wi = k + d;     // index of diagonal k+1 in prev
      const u = ui >= 0 && ui < plen ? prev[ui] : -1;
      const w = wi >= 0 && wi < plen ? prev[wi] : -1;
      // Deletion: one old line past the (d-1)-point on k-1, when such a line
      // exists; insertion: one new line past the (d-1)-point on k+1.
      let xDel = -2;
      let xIns = -2;
      if (u >= 0 && u < n) xDel = u + 1;
      if (w >= 0 && w - k <= m) xIns = w;
      if (xDel === -2 && xIns === -2) {
        cur[k + d] = -1;
        continue;
      }
      // Furthest into the old text; the deletion when both reach one point.
      let xx = xDel >= xIns ? xDel : xIns;
      while (xx < n && xx - k < m && A[xx] === B[xx - k]) xx++;
      cur[k + d] = xx;
      if (xx >= n && xx - k >= m) {
        trace.push(cur);
        D = d;
        kStar = k;
        break outer;
      }
    }
    trace.push(cur);
  }
  if (D === -1) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack: each segment is the move at d and the snake after it.
  const segs = [];
  let k = kStar;
  for (let d = D; d >= 1; d--) {
    const cur = trace[d];
    const xx = cur[k + d];
    const prev = trace[d - 1];
    const plen = prev.length;
    const ui = k + d - 2;
    const wi = k + d;
    const u = ui >= 0 && ui < plen ? prev[ui] : -1;
    const w = wi >= 0 && wi < plen ? prev[wi] : -1;
    let xDel = -2;
    let xIns = -2;
    if (u >= 0 && u < n) xDel = u + 1;
    if (w >= 0 && w - k <= m) xIns = w;
    let move;
    let preX;
    if (xDel >= xIns) {
      move = DELETE;
      preX = u + 1;
      k = k - 1;
    } else {
      move = INSERT;
      preX = w;
      k = k + 1;
    }
    segs.push({ move, snake: xx - preX });
  }
  segs.push({ move: null, snake: trace[0][0] });

  const runs = [];
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    if (s.move !== null) pushRun(runs, s.move, 1);
    pushRun(runs, KEEP, s.snake);
  }
  return runs;
}

/** make.fun's own patch of input.old into input.new. */
export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const map = new Map();
  const a = [];
  const aIds = [];
  const b = [];
  const bIds = [];
  tokenize(input.old, map, a, aIds);
  tokenize(input.new, map, b, bIds);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  const aI = Int32Array.from(aIds);
  const bI = Int32Array.from(bIds);
  let prefix = 0;
  while (prefix < n && prefix < m && aI[prefix] === bI[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aI[n - 1 - suffix] === bI[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(aI.subarray(prefix, n - suffix), bI.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  return diffPatch(input);
}
