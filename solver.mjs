// A two-phase (Kociemba) solver with a long, node-budgeted search: it keeps looking for shorter answers
// after the first one, from the cube, its inverse and the two other axes (the cube turned about the URF
// diagonal), and answers with the shortest it found. Deterministic: budgets count nodes, never the clock.
import { Cube, FACES } from './cube.mjs';

const MV = []; // the 18 moves as cubies
for (let m = 0; m < 18; m++) MV.push(new Cube().turn(m));
const G1 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2 as move numbers
const FACE_OF = new Uint8Array(18);
for (let m = 0; m < 18; m++) FACE_OF[m] = (m / 3) | 0;

/* ---- small permutation helpers ---- */
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function rankPerm(a, n) {
  let r = 0;
  for (let i = 0; i < n - 1; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}
function unrankPerm(r, n, out) {
  const used = [];
  for (let i = 0; i < n; i++) used.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i], k = (r / f) | 0;
    r -= k * f;
    out[i] = used[k];
    used.splice(k, 1);
  }
  return out;
}

/* ---- tables ---- */
const N_TW = 2187, N_FL = 2048, N_SL = 495, N_P = 40320;
let twistMove, flipMove, sliceMove, cpMove, epMove, spMove, pTS, pFS, pCS, pES, SOLVED_SLICE;
let ready = false;

function bfs(nA, nB, moveA, moveB, nm, mstride, mapMoves, startA, startB) {
  const T = new Uint8Array(nA * nB).fill(255);
  const q = new Int32Array(nA * nB);
  let head = 0, tail = 0;
  const s0 = startA * nB + startB;
  T[s0] = 0; q[tail++] = s0;
  while (head < tail) {
    const idx = q[head++], d = T[idx] + 1, a = (idx / nB) | 0, b = idx - a * nB;
    for (let k = 0; k < nm; k++) {
      const m = mapMoves ? mapMoves[k] : k;
      const na = moveA[a * mstride + (mapMoves ? k : m)], nb = moveB[b * mstride + (mapMoves ? k : m)];
      const j = na * nB + nb;
      if (T[j] === 255) { T[j] = d; q[tail++] = j; }
    }
  }
  return T;
}

export function initTables() {
  if (ready) return;
  ready = true;
  const maskList = [], rankOf = new Int16Array(4096).fill(-1);
  for (let m = 0; m < 4096; m++) {
    let c = 0;
    for (let b = 0; b < 12; b++) c += (m >> b) & 1;
    if (c === 4) { rankOf[m] = maskList.length; maskList.push(m); }
  }
  SOLVED_SLICE = rankOf[0xf00];
  twistMove = new Uint16Array(N_TW * 18);
  flipMove = new Uint16Array(N_FL * 18);
  sliceMove = new Uint16Array(N_SL * 18);
  const co = new Array(8), eo = new Array(12);
  for (let t = 0; t < N_TW; t++) {
    let x = t, sum = 0;
    for (let i = 0; i < 7; i++) { co[i] = x % 3; x = (x / 3) | 0; sum += co[i]; }
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const M = MV[m];
      let r = 0, mul = 1;
      for (let i = 0; i < 7; i++) { r += ((co[M.cp[i]] + M.co[i]) % 3) * mul; mul *= 3; }
      twistMove[t * 18 + m] = r;
    }
  }
  for (let f = 0; f < N_FL; f++) {
    let sum = 0;
    for (let i = 0; i < 11; i++) { eo[i] = (f >> i) & 1; sum += eo[i]; }
    eo[11] = sum & 1;
    for (let m = 0; m < 18; m++) {
      const M = MV[m];
      let r = 0;
      for (let i = 0; i < 11; i++) r |= ((eo[M.ep[i]] + M.eo[i]) & 1) << i;
      flipMove[f * 18 + m] = r;
    }
  }
  for (let s = 0; s < N_SL; s++) {
    const mask = maskList[s];
    for (let m = 0; m < 18; m++) {
      const M = MV[m];
      let r = 0;
      for (let i = 0; i < 12; i++) r |= ((mask >> M.ep[i]) & 1) << i;
      sliceMove[s * 18 + m] = rankOf[r];
    }
  }
  // phase 2 coordinates
  cpMove = new Uint16Array(N_P * 10);
  epMove = new Uint16Array(N_P * 10);
  spMove = new Uint8Array(24 * 10);
  const a = new Array(8), b = new Array(8), na = new Array(8);
  for (let p = 0; p < N_P; p++) {
    unrankPerm(p, 8, a);
    for (let k = 0; k < 10; k++) {
      const M = MV[G1[k]];
      for (let i = 0; i < 8; i++) na[i] = a[M.cp[i]];
      cpMove[p * 10 + k] = rankPerm(na, 8);
      for (let i = 0; i < 8; i++) na[i] = M.ep[i] < 8 ? a[M.ep[i]] : -1;
      epMove[p * 10 + k] = rankPerm(na, 8);
    }
  }
  const sp = new Array(4), nsp = new Array(4);
  for (let p = 0; p < 24; p++) {
    unrankPerm(p, 4, sp);
    for (let k = 0; k < 10; k++) {
      const M = MV[G1[k]];
      for (let i = 0; i < 4; i++) { const from = M.ep[8 + i]; nsp[i] = from >= 8 ? sp[from - 8] : -1; }
      spMove[p * 10 + k] = rankPerm(nsp, 4);
    }
  }
  pTS = bfs(N_TW, N_SL, twistMove, sliceMove, 18, 18, null, 0, SOLVED_SLICE);
  pFS = bfs(N_FL, N_SL, flipMove, sliceMove, 18, 18, null, 0, SOLVED_SLICE);
  pCS = bfs(N_P, 24, cpMove, spMove, 10, 10, null, 0, 0);
  pES = bfs(N_P, 24, epMove, spMove, 10, 10, null, 0, 0);
}

/* ---- cube coordinates ---- */
function coords(c) {
  let twist = 0, flip = 0, mask = 0;
  for (let i = 6; i >= 0; i--) twist = twist * 3 + c.co[i];
  for (let i = 10; i >= 0; i--) flip = flip * 2 + c.eo[i];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) mask |= 1 << i;
  let slice = 0;
  { // rank of the mask among 4-of-12 masks, ascending
    if (!coords.rank) {
      coords.rank = new Int16Array(4096).fill(-1);
      let n = 0;
      for (let m = 0; m < 4096; m++) { let k = 0; for (let b = 0; b < 12; b++) k += (m >> b) & 1; if (k === 4) coords.rank[m] = n++; }
    }
    slice = coords.rank[mask];
  }
  return [twist, flip, slice];
}

/* ---- the search ---- */
// Phase 2 state is read off the cubie cube once phase 1 reaches the subgroup.
let nodes = 0, budget = 0;
const path1 = new Int8Array(32), path2 = new Int8Array(32);
let bestLen = 99, bestSol = null, curCube = null;
let p2lim = 0, p2len = 0;

function p2(cp, ep, sp, depth, lastFace) {
  nodes++;
  if (nodes > budget) return false;
  const h1 = pCS[cp * 24 + sp], h2 = pES[ep * 24 + sp];
  const h = h1 > h2 ? h1 : h2;
  if (h > depth) return false;
  if (depth === 0) return h === 0;
  for (let k = 0; k < 10; k++) {
    const m = G1[k], f = FACE_OF[m];
    if (f === lastFace || (lastFace >= 3 && f === lastFace - 3)) continue;
    path2[p2len - depth] = m;
    if (p2(cpMove[cp * 10 + k], epMove[ep * 10 + k], spMove[sp * 10 + k], depth - 1, f)) return true;
  }
  return false;
}

function leaf(d1, lastMove) {
  if (d1 > 0) { // a last move inside the subgroup was already covered by the shorter phase 1
    const lm = lastMove;
    if (lm === 0 || lm === 1 || lm === 2 || lm === 4 || lm === 7 || lm === 9 || lm === 10 || lm === 11 || lm === 13 || lm === 16) return;
  }
  const limit = bestLen - 1 - d1;
  if (limit < 0) return;
  const c = curCube.clone();
  for (let i = 0; i < d1; i++) c.turn(path1[i]);
  const cp = rankPerm(c.cp, 8);
  const e8 = new Array(8);
  for (let i = 0; i < 8; i++) e8[i] = c.ep[i];
  const ep = rankPerm(e8, 8);
  const s4 = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  const sp = rankPerm(s4, 4);
  const h = Math.max(pCS[cp * 24 + sp], pES[ep * 24 + sp]);
  const lf = d1 > 0 ? FACE_OF[lastMove] : -1;
  for (let d2 = h; d2 <= limit; d2++) {
    p2len = d2;
    if (p2(cp, ep, sp, d2, lf)) {
      bestLen = d1 + d2;
      bestSol = Array.from(path1.subarray(0, d1)).concat(Array.from(path2.subarray(0, d2)));
      return;
    }
    if (nodes > budget) return;
  }
}

function p1(t, f, s, depth, lastFace, d1, lastMove) {
  nodes++;
  const a = pTS[t * 495 + s], b = pFS[f * 495 + s];
  const h = a > b ? a : b;
  if (h > depth) return;
  if (depth === 0) { if (h === 0) leaf(d1, lastMove); return; }
  for (let m = 0; m < 18; m++) {
    const fa = FACE_OF[m];
    if (fa === lastFace || (lastFace >= 3 && fa === lastFace - 3)) continue;
    path1[d1] = m;
    p1(twistMove[t * 18 + m], flipMove[f * 18 + m], sliceMove[s * 18 + m], depth - 1, fa, d1 + 1, m);
    if (nodes > budget || d1 + 1 + (depth - 1) >= bestLen - 1 + 1 && false) return;
    if (d1 + depth >= bestLen) return;
  }
}

/** Searches `cube` for a solution strictly shorter than `bound` within `nodeBudget` nodes; null when none. */
export function search(cube, bound, nodeBudget) {
  initTables();
  curCube = cube; bestLen = bound; bestSol = null; nodes = 0; budget = nodeBudget;
  const [t, f, s] = coords(cube);
  for (let d1 = 0; d1 < bestLen - 1 && nodes <= budget; d1++) p1(t, f, s, d1, -1, 0, -1);
  return bestSol;
}

/* ---- symmetry: the cube turned about the URF diagonal, and the inverse cube ---- */
const GEO = (() => {
  const pos = (face, r, c) => {
    switch (face) {
      case 0: return { p: [c - 1, 1, r - 1], n: [0, 1, 0] };
      case 1: return { p: [1, 1 - r, 1 - c], n: [1, 0, 0] };
      case 2: return { p: [c - 1, 1 - r, 1], n: [0, 0, 1] };
      case 3: return { p: [c - 1, -1, 1 - r], n: [0, -1, 0] };
      case 4: return { p: [-1, 1 - r, c - 1], n: [-1, 0, 0] };
      default: return { p: [1 - c, 1 - r, -1], n: [0, 0, -1] };
    }
  };
  const rot = (v) => [v[2], v[0], v[1]];
  const all = [];
  for (let fc = 0; fc < 6; fc++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) all.push(pos(fc, r, c));
  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  const map = all.map((g) => {
    const p = rot(g.p), n = rot(g.n);
    return all.findIndex((h) => same(h.p, p) && same(h.n, n));
  });
  const faceRot = [0, 1, 2, 3, 4, 5].map((fc) => {
    const n = rot(pos(fc, 1, 1).n);
    return (all.findIndex((h, i) => i % 9 === 4 && same(h.n, n)) - 4) / 9;
  });
  return { map, faceRot };
})();
function rotCube(c) {
  const s = c.toFacelets(), out = new Array(54);
  for (let i = 0; i < 54; i++) out[GEO.map[i]] = FACES[GEO.faceRot[FACES.indexOf(s[i])]];
  return Cube.fromFacelets(out.join(''));
}
function invCube(c) {
  const x = new Cube();
  for (let i = 0; i < 8; i++) x.cp[c.cp[i]] = i;
  for (let i = 0; i < 8; i++) x.co[i] = (3 - c.co[x.cp[i]]) % 3;
  for (let i = 0; i < 12; i++) x.ep[c.ep[i]] = i;
  for (let i = 0; i < 12; i++) x.eo[i] = c.eo[x.ep[i]];
  return x;
}
const rotMove = (m, times) => { let f = (m / 3) | 0; for (let i = 0; i < times; i++) f = GEO.faceRot[f]; return f * 3 + (m % 3); };
const unrotMove = (m, times) => rotMove(m, (3 - times) % 3);
const invMoves = (ms) => ms.slice().reverse().map((m) => (m % 3 === 1 ? m : m - (m % 3) + (2 - (m % 3))));

/** The shortest answer found for `cube` (a Cube), spending about `perVariant` nodes on each of six views. */
export function solve(cube, perVariant, startBound = 25) {
  initTables();
  let best = null, bound = startBound;
  const views = [];
  for (let inv = 0; inv < 2; inv++) {
    let c = inv ? invCube(cube) : cube;
    for (let r = 0; r < 3; r++) { views.push({ inv, r, cube: c }); c = rotCube(c); }
  }
  for (const v of views) {
    let sol = search(v.cube, bound, perVariant);
    if (sol === null) continue;
    sol = sol.map((m) => unrotMove(m, v.r));
    if (v.inv) sol = invMoves(sol);
    best = sol; bound = sol.length;
  }
  for (let mult = 2; best === null; mult *= 2) { // never leave a cube unsolved: widen the budget until something is found
    for (const v of views) {
      let sol = search(v.cube, 30, perVariant * mult);
      if (sol === null) continue;
      sol = sol.map((m) => unrotMove(m, v.r));
      if (v.inv) sol = invMoves(sol);
      best = sol;
      break;
    }
  }
  return best;
}
