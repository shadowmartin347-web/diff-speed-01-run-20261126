// Fast drop-in for makefun-diff 1.0.0 (own implementation, written from the
// competition's RULES.txt statement of the rule — not copied from the reference).
//
// run(input) returns exactly makefun-diff 1.0.0's patch of { old, new } as one
// JSON string: lines cut after every "\n", longest common prefix then suffix
// kept, then Myers's greedy search on what is left (furthest into the old
// text wins each diagonal; a deletion wins a tie with an insertion; no edge
// diagonal is pruned; every run of equal lines is followed to its end), then
// hunks of up to 3 kept lines around each change run, runs at most 6 kept
// lines apart sharing a hunk, deletions before insertions in a run.
//
// Speed comes from three places, all inside the same exact rule:
//   1. every distinct line is interned once to a small integer id, so the
//      search compares integers instead of re-scanning strings;
//   2. the search keeps only one Int32Array per edit distance d (the x
//      reached on each diagonal after its snake), with no object allocated
//      per step, and the edit script is rebuilt by walking those arrays
//      backwards instead of carrying a linked history forwards;
//   3. the patch is rendered straight from the interned ids, one string
//      push per output line, with no intermediate token arrays.

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/**
 * Both texts interned to integer line ids. One shared id space, so the same
 * line in both texts is the same integer. Returns the id arrays, their
 * lengths, and the line string behind each id (for rendering the patch).
 */
function intern(oldText, newText) {
  const ids = new Map();
  const byId = [];
  let next = 0;
  const toIds = (text) => {
    const parts = text.split('\n');
    const last = parts.length - 1;
    const out = new Int32Array(last + (parts[last] !== '' ? 1 : 0));
    let w = 0;
    for (let i = 0; i < last; i++) {
      const line = parts[i] + '\n';
      let id = ids.get(line);
      if (id === undefined) {
        id = next++;
        ids.set(line, id);
        byId.push(line);
      }
      out[w++] = id;
    }
    if (parts[last] !== '') {
      const line = parts[last];
      let id = ids.get(line);
      if (id === undefined) {
        id = next++;
        ids.set(line, id);
        byId.push(line);
      }
      out[w++] = id;
    }
    return out;
  };
  const a = toIds(oldText);
  const b = toIds(newText);
  return { a, b, byId, n: a.length, m: b.length };
}

/**
 * The edit runs of a[a0..a1) into b[b0..b1): [{ kind, count }] in order,
 * by the rule in the header. The forward pass stores, for each edit distance
 * d, the x each diagonal reaches after its snake; the script is then rebuilt
 * by walking those arrays backwards, re-applying the same choice (deletion
 * on a tie) at every step.
 */
function myersRuns(a, b, a0, a1, b0, b1) {
  const N = a1 - a0;
  const M = b1 - b0;
  if (N === 0 && M === 0) return [];
  // Vs[d] is the Int32Array of x after the snake for diagonals -d..d at
  // distance d, index k + d; -2 marks a diagonal with no path.
  const Vs = [];
  const v0 = new Int32Array(1);
  let x = -1;
  let y = -1;
  while (x + 1 < N && y + 1 < M && a[a0 + x + 1] === b[b0 + y + 1]) {
    x++;
    y++;
  }
  v0[0] = x;
  Vs.push(v0);
  let d = 0;
  let k = 0;
  if (x + 1 >= N && y + 1 >= M) return backtrack(Vs, 0, 0, x, N, M);
  for (d = 1; d <= N + M; d++) {
    const vd = new Int32Array(2 * d + 1);
    vd.fill(-2);
    const prev = Vs[d - 1];
    const plen = prev.length;
    let done = false;
    for (k = -d; k <= d; k += 2) {
      // Deletion candidate: one old line past diagonal k - 1's point.
      // Insertion candidate: one new line past diagonal k + 1's point.
      let xDel = -2;
      let xIns = -2;
      const ri = k + d - 2;
      if (ri >= 0 && ri < plen) {
        const rp = prev[ri];
        if (rp !== -2 && rp + 1 < N) xDel = rp + 1;
      }
      const ai = k + d;
      if (ai >= 0 && ai < plen) {
        const ap = prev[ai];
        if (ap !== -2 && ap - k < M) xIns = ap;
      }
      if (xDel === -2 && xIns === -2) continue;
      let xx;
      if (xDel >= xIns) xx = xDel;
      else xx = xIns;
      let yy = xx - k;
      let i = a0 + xx + 1;
      let j = b0 + yy + 1;
      while (xx + 1 < N && yy + 1 < M && a[i] === b[j]) {
        xx++;
        yy++;
        i++;
        j++;
      }
      vd[k + d] = xx;
      if (xx + 1 >= N && yy + 1 >= M) {
        done = true;
        break;
      }
    }
    Vs.push(vd);
    if (done) break;
  }
  if (d > N + M) throw new Error('makefun-diff: the search ended without reaching both ends');
  return backtrack(Vs, d, k, Vs[d][k + d], N, M);
}

/**
 * Rebuild the runs from the stored V arrays, walking backwards from
 * (d, k, x). The forward choice is re-applied at every step with the same
 * guards (a deletion must stay inside the old text, an insertion inside
 * the new one) and the same tie-break (deletion on a tie). Moves are
 * collected in reverse, then reversed and merged into maximal same-kind
 * runs.
 */
function backtrack(Vs, d, k, x, N, M) {
  // Moves in reverse order: 0 = keep, 1 = delete, 2 = insert.
  const rev = [];
  let cd = d;
  let ck = k;
  let cx = x;
  while (cd > 0) {
    const prev = Vs[cd - 1];
    const plen = prev.length;
    // Re-apply the forward choice at (cd, ck) from the stored d - 1 row.
    let xDel = -2;
    let xIns = -2;
    const ri = ck + cd - 2;
    if (ri >= 0 && ri < plen) {
      const rp = prev[ri];
      if (rp !== -2 && rp + 1 < N) xDel = rp + 1;
    }
    const ai = ck + cd;
    if (ai >= 0 && ai < plen) {
      const ap = prev[ai];
      if (ap !== -2 && ap - ck < M) xIns = ap;
    }
    // A candidate the forward pass refused for passing an end is refused
    // here too: without the guards a refused candidate could outrank the
    // stored winner and rebuild the wrong script.
    const moveDel = xDel >= xIns;
    const sx = moveDel ? xDel : xIns;
    // Walk the snake backwards from (cx, cx - ck) to (sx, sx - ck).
    while (cx > sx) {
      rev.push(0);
      cx--;
    }
    rev.push(moveDel ? 1 : 2);
    // Step back to the predecessor's point after its snake.
    cx = moveDel ? xDel - 1 : xIns;
    ck = moveDel ? ck - 1 : ck + 1;
    cd--;
  }
  // The d = 0 snake, from (-1, -1) to (cx, cx).
  while (cx > -1) {
    rev.push(0);
    cx--;
  }
  // Reverse and merge into maximal runs.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const kind = rev[i] === 0 ? KEEP : rev[i] === 1 ? DELETE : INSERT;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count++;
    else runs.push({ kind, count: 1 });
  }
  return runs;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const { a, b, byId, n, m } = intern(input.old, input.new);
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(a, b, prefix, n - suffix, prefix, m - suffix));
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

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * 3) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, byId[a[at]]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, byId[a[c.o + i]]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, byId[b[c.p + i]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, byId[a[at]]));
  }
  return out.join('');
}
