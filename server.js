// Ricochet Tanks: authoritative game server.
// Serves the web client and runs one simulation per room (join by 4-letter code).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const THREE_DIR = path.join(__dirname, 'node_modules/three/build');
const QR_FILE = path.join(__dirname, 'node_modules/qrcode-generator/qrcode.js');

/* ------------------------------ static files ------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.json': 'application/json', '.ico': 'image/x-icon',
};
function serveFile(res, base, rel) {
  const file = path.resolve(base, '.' + path.sep + rel);
  if (!file.startsWith(base)) { res.writeHead(403).end('Forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}
const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/healthz') { res.writeHead(200).end('ok'); return; }
  if (url === '/' || url === '/play') url = '/index.html';
  if (url === '/pad') url = '/pad.html';
  if (url.startsWith('/vendor/three/')) return serveFile(res, THREE_DIR, url.slice('/vendor/three/'.length));
  if (url === '/vendor/qrcode.js') {
    fs.readFile(QR_FILE, (e, d) => e ? res.writeHead(404).end() : res.writeHead(200, { 'Content-Type': MIME['.js'] }).end(d));
    return;
  }
  serveFile(res, PUB, url.slice(1));
});

/* -------------------------------- constants ------------------------------- */
const C = 9, COLS = 12, ROWS = 8, WT = 0.45;          // cell size, maze size, half wall thickness
const W = COLS * C, H = ROWS * C;
const TANK_R = 1.5, V = 10, TURN = 1.8;
const BUL_V = 22, BUL_R = 0.3, BUL_LIFE = 7, MAXSHELLS = 3, MAXHP = 1;
const MAX_PLAYERS = 8, MAX_LOCAL = 4;
const POWERS = ['homing', 'mega', 'shield', 'mine', 'radar', 'decoy', 'repair'];
const ARMED = new Set(['homing', 'mega', 'mine', 'decoy']);   // powers that wait for the fire button
const MV = 10, MTURN = 2.6, MEGA_V = 11, ARM_T = 3;      // homing missile speed (= tank speed), its turn rate, mega shell speed
const COLORS = ['#ff4d5e', '#3a9bff', '#43d17a', '#ffc83d', '#b46bff', '#ff8a3d', '#2fd6c8', '#ff6bb5'];
const SKINS = ['std', 'camo', 'stripe', 'dots', 'checker', 'flame', 'stars', 'gold'];
const MODES = {
  classic: { kind: 'elim' }, dust: { kind: 'elim' }, blackout: { kind: 'elim' }, toy: { kind: 'elim' }, phase: { kind: 'elim' },
  arcade: { kind: 'cont' }, foundry: { kind: 'cont' }, relic: { kind: 'cont' }, ice: { kind: 'race' },
};
const MODS = [
  { id: 'none' }, { id: 'none' },
  { id: 'speed', sv: 1.35, label: 'SPEED RUSH' }, { id: 'fast', bv: 1.4, label: 'FAST SHELLS' },
  { id: 'frenzy', label: 'CRATE FRENZY' },
];
const PLATE_R = 4.6, GONE = Object.freeze({ x0: -9999, x1: -9998, z0: -9999, z1: -9998 });

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = (v) => Math.round(v * 100) / 100;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* --------------------------------- maze ----------------------------------- */

/* ---- designed arenas (exact fixture plans, 12 x 8 cells; wall edges [x1,z1,x2,z2] on cell-corner coordinates) ---- */
const FIX = {
  dust: { walls: [[2,0,2,3],[4,1,8,1],[10,1,10,4],[1,4,5,4],[6,2,6,5],[7,3,9,3],[2,6,5,6],[7,6,11,6],[4,6,4,8],[9,6,9,8]] },
  blackout: { walls: [[2,1,2,6],[4,0,4,2],[4,3,4,7],[6,1,6,5],[8,2,8,7],[10,0,10,3],[10,4,10,8],[2,3,4,3],[6,5,8,5],[10,4,11,4]] },
  toy: { walls: [[2,1,2,4],[2,4,5,4],[6,0,6,2],[7,2,10,2],[9,2,9,5],[6,5,9,5],[4,6,4,8],[5,6,8,6],[10,6,10,8],[5,4,6,4],[6,4,6,5],[9,5,10,5]], soft: [['h',5,4],['v',6,4],['h',9,5]] },
  arcade: { walls: [[2,2,5,2],[7,2,10,2],[2,6,5,6],[7,6,10,6],[3,3,3,5],[9,3,9,5],[5,3,7,3],[5,5,7,5],[1,3,1,5],[11,3,11,5]] },
  ice: { walls: [[2,1,5,1],[2,2,2,5],[4,3,8,3],[5,3,5,5],[7,1,10,1],[10,2,10,5],[1,6,4,6],[6,6,11,6],[7,5,7,6]],
         ice: [[4,1],[5,1],[6,1],[7,1],[8,1],[9,1],[8,4],[8,5],[9,5]], start: [1,1], cps: [[5,1],[8,4],[10,7]] },
  phase: { walls: [[2,0,2,3],[2,5,2,8],[4,2,8,2],[4,6,8,6],[6,2,6,3],[6,4,6,5],[8,4,10,4],[10,0,10,2],[10,6,10,8]], gates: [['v',6,3,1],['v',6,5,0]], open: 0 },
  foundry: { walls: [[2,2,5,2],[7,2,10,2],[2,4,5,4],[7,4,10,4],[2,5,2,7],[10,5,10,7],[4,6,8,6],[6,0,6,1],[6,7,6,8]], plates: [[1,3],[5,3],[10,5]], vents: [[8,5],[3,5]] },
  relic: { walls: [[2,1,2,5],[2,5,4,5],[4,2,7,2],[5,2,5,4],[7,3,10,3],[9,3,9,6],[6,5,8,5],[4,7,8,7],[10,6,12,6]], relic: [6,3], extract: [10,2] },
};
const SPAWNS = [[0,0],[11,7],[11,0],[0,7],[0,3],[11,3],[5,0],[6,7]];
function gridFrom(fx) {
  const hw = Array.from({ length: ROWS + 1 }, (_, j) => Array(COLS).fill(j === 0 || j === ROWS));
  const vw = Array.from({ length: ROWS }, () => Array.from({ length: COLS + 1 }, (_, i) => i === 0 || i === COLS));
  for (const [x1, z1, x2, z2] of fx.walls) {
    if (z1 === z2) for (let i = x1; i < x2; i++) hw[z1][i] = true; else for (let j = z1; j < z2; j++) vw[j][x1] = true;
  }
  return { hw, vw };
}
function genGrid() {
  const hw = Array.from({ length: ROWS + 1 }, () => Array(COLS).fill(true));   // hw[j][i]: wall on top edge of cell (i,j)
  const vw = Array.from({ length: ROWS }, () => Array(COLS + 1).fill(true));   // vw[j][i]: wall on left edge of cell (i,j)
  const seen = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
  const si = Math.floor(Math.random() * COLS), sj = Math.floor(Math.random() * ROWS);
  seen[sj][si] = true;
  const stack = [[si, sj]];
  while (stack.length) {
    const [i, j] = stack[stack.length - 1];
    const nb = [];
    if (j > 0 && !seen[j - 1][i]) nb.push([i, j - 1, 'n']);
    if (j < ROWS - 1 && !seen[j + 1][i]) nb.push([i, j + 1, 's']);
    if (i > 0 && !seen[j][i - 1]) nb.push([i - 1, j, 'w']);
    if (i < COLS - 1 && !seen[j][i + 1]) nb.push([i + 1, j, 'e']);
    if (!nb.length) { stack.pop(); continue; }
    const [ni, nj, d] = pick(nb);
    if (d === 'n') hw[j][i] = false; else if (d === 's') hw[j + 1][i] = false;
    else if (d === 'w') vw[j][i] = false; else vw[j][i + 1] = false;
    seen[nj][ni] = true; stack.push([ni, nj]);
  }
  // Open some extra walls so there are loops and shortcuts.
  for (let j = 1; j < ROWS; j++) for (let i = 0; i < COLS; i++) if (hw[j][i] && Math.random() < 0.2) hw[j][i] = false;
  for (let j = 0; j < ROWS; j++) for (let i = 1; i < COLS; i++) if (vw[j][i] && Math.random() < 0.2) vw[j][i] = false;
  return { hw, vw, rects: [] };
}
function buildRects(m, per, softP) {              // `per`: one block per wall segment (so single walls can break)
  const rects = [];
  if (per) {
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i < COLS; i++) if (m.hw[j][i]) { const soft = j > 0 && j < ROWS && Math.random() < softP; rects.push({ x0: i * C - WT, x1: (i + 1) * C + WT, z0: j * C - WT, z1: j * C + WT, soft, hp: soft ? 2 : 0, e: 'h', i, j }); }
    for (let j = 0; j < ROWS; j++) for (let i = 0; i <= COLS; i++) if (m.vw[j][i]) { const soft = i > 0 && i < COLS && Math.random() < softP; rects.push({ x0: i * C - WT, x1: i * C + WT, z0: j * C - WT, z1: (j + 1) * C + WT, soft, hp: soft ? 2 : 0, e: 'v', i, j }); }
    return rects;
  }
  for (let j = 0; j <= ROWS; j++) {
    let i = 0;
    while (i < COLS) {
      if (!m.hw[j][i]) { i++; continue; }
      let e = i; while (e < COLS && m.hw[j][e]) e++;
      rects.push({ x0: i * C - WT, x1: e * C + WT, z0: j * C - WT, z1: j * C + WT });
      i = e;
    }
  }
  for (let i = 0; i <= COLS; i++) {
    let j = 0;
    while (j < ROWS) {
      if (!m.vw[j][i]) { j++; continue; }
      let e = j; while (e < ROWS && m.vw[e][i]) e++;
      rects.push({ x0: i * C - WT, x1: i * C + WT, z0: j * C - WT, z1: e * C + WT });
      j = e;
    }
  }
  return rects;
}
const cellOf = (x, z) => [clamp(Math.floor(x / C), 0, COLS - 1), clamp(Math.floor(z / C), 0, ROWS - 1)];
const cc = (c) => [(c[0] + 0.5) * C, (c[1] + 0.5) * C];
function neighbors(m, i, j) {
  const o = [];
  if (j > 0 && !m.hw[j][i]) o.push([i, j - 1]);
  if (j < ROWS - 1 && !m.hw[j + 1][i]) o.push([i, j + 1]);
  if (i > 0 && !m.vw[j][i]) o.push([i - 1, j]);
  if (i < COLS - 1 && !m.vw[j][i + 1]) o.push([i + 1, j]);
  return o;
}
function bfs(m, from) {                       // distance + parent for every cell from `from`
  const dist = new Map(), prev = new Map(), key = (c) => c[1] * COLS + c[0], q = [from]; dist.set(key(from), 0); prev.set(key(from), null);
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    for (const n of neighbors(m, c[0], c[1])) if (!dist.has(key(n))) { dist.set(key(n), dist.get(key(c)) + 1); prev.set(key(n), c); q.push(n); }
  }
  return { dist, prev, order: q, key };
}
function nextStep(m, from, to) {            // BFS: first cell on the way from `from` to `to`
  if (from[0] === to[0] && from[1] === to[1]) return to;
  const prev = new Map(); const key = (c) => c[1] * COLS + c[0];
  const q = [from]; prev.set(key(from), null);
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    if (c[0] === to[0] && c[1] === to[1]) break;
    for (const n of neighbors(m, c[0], c[1])) if (!prev.has(key(n))) { prev.set(key(n), c); q.push(n); }
  }
  let c = to;
  if (!prev.has(key(c))) return to;
  while (prev.get(key(c)) && key(prev.get(key(c))) !== key(from)) c = prev.get(key(c));
  return c;
}
function openWallAround(m, i, j) {              // knock down one inner wall next to cell (i,j)
  const o = [];
  if (j > 0 && m.hw[j][i]) o.push(() => (m.hw[j][i] = false));
  if (j < ROWS - 1 && m.hw[j + 1][i]) o.push(() => (m.hw[j + 1][i] = false));
  if (i > 0 && m.vw[j][i]) o.push(() => (m.vw[j][i] = false));
  if (i < COLS - 1 && m.vw[j][i + 1]) o.push(() => (m.vw[j][i + 1] = false));
  if (o.length) pick(o)();
}

/* ------------------------------- collisions ------------------------------- */
function pushOut(o, r, rects) {
  for (let pass = 0; pass < 2; pass++) for (const k of rects) {
    const cx = clamp(o.x, k.x0, k.x1), cz = clamp(o.z, k.z0, k.z1);
    const dx = o.x - cx, dz = o.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-6) { const d = Math.sqrt(d2); o.x += dx / d * (r - d); o.z += dz / d * (r - d); }
    else {
      const pl = o.x - k.x0, pr = k.x1 - o.x, pt = o.z - k.z0, pb = k.z1 - o.z, m = Math.min(pl, pr, pt, pb);
      if (m === pl) o.x = k.x0 - r; else if (m === pr) o.x = k.x1 + r; else if (m === pt) o.z = k.z0 - r; else o.z = k.z1 + r;
    }
  }
}
function segHits(x0, z0, x1, z1, k, m) {
  let tmin = 0, tmax = 1;
  for (const [p, d, lo, hi] of [[x0, x1 - x0, k.x0 - m, k.x1 + m], [z0, z1 - z0, k.z0 - m, k.z1 + m]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; }
    else {
      let a = (lo - p) / d, b = (hi - p) / d; if (a > b) [a, b] = [b, a];
      tmin = Math.max(tmin, a); tmax = Math.min(tmax, b); if (tmin > tmax) return false;
    }
  }
  return true;
}
const los = (a, b, rects) => !rects.some((k) => segHits(a.x, a.z, b.x, b.z, k, 0.7));

/* --------------------------------- rooms ---------------------------------- */
const rooms = new Map();
let nextId = 1;
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function makeCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = ''; for (let i = 0; i < 4; i++) c += L[Math.floor(Math.random() * L.length)];
    if (!rooms.has(c)) return c;
  }
}
function newRoom(host) {
  const r = {
    code: makeCode(), host, screens: new Set([host]), pads: new Set(), players: new Map(),
    phase: 'lobby', phaseT: 0, roundT: 0, goal: 5, msg: '', maze: null, walls: [], rects: [], bullets: [], spawn: [], crates: [], mines: [], decoys: [],
    events: [], nextPid: 1, bid: 1, cid: 1, crateT: 0, roundNo: 0, tickN: 0, emptyAt: 0,
    mode: 'classic', mods: true, mod: { id: 'none' }, x: {}, winner: 0,
  };
  rooms.set(r.code, r);
  return r;
}
const newStats = () => ({ k: 0, d: 0, bank: 0, shots: 0, caps: 0, rw: 0, pts: 0 });
function addPlayer(r, { name, owner, ctl, bot = false, padCreated = false }) {
  const used = new Set([...r.players.values()].map((p) => p.ci));
  let ci = 0; while (used.has(ci)) ci++;
  const id = r.nextPid++;
  const p = {
    id, ci, color: COLORS[ci % COLORS.length], skin: 'camo', name: name || (bot ? `Bot ${id}` : `Player ${id}`),
    owner, ctl, bot, padCreated, pad: null, padDownAt: 0, score: 0, st: newStats(),
    in: { thr: 0, turn: 0, fire: false }, press: false, prevFire: false,
    tank: { x: -100, z: -100, h: 0, alive: false, ammo: MAXSHELLS, cool: 0, power: null, powerT: 0, hp: MAXHP, maxhp: MAXHP, inv: 0, vx: 0, vz: 0, radar: 0, cp: 0, respawnT: 0, noRelic: 0, stormT: 0, shield: false },
    aiErr: 0, aiErrT: 0, aiPath: null, aiPathT: 0,
  };
  r.players.set(id, p);
  return p;
}
const localCount = (r, ownerId) => [...r.players.values()].filter((p) => p.owner === ownerId && !p.bot).length;
const targetOf = (r) => (r.mode === 'arcade' && !r.rand ? r.goal * 2 : r.goal);

function metaMsg(r) {
  const m = {
    t: 'meta', code: r.code, host: r.host.id, phase: r.phase, goal: r.goal, msg: r.msg, mode: r.rand && r.phase === 'lobby' ? 'random' : r.mode, rand: !!r.rand, mods: r.mods, target: targetOf(r),
    players: [...r.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, skin: p.skin, score: p.score, owner: p.owner, ctl: p.ctl, bot: p.bot, padOn: !!p.pad })),
  };
  if (r.phase === 'over') { m.winner = r.winner; m.stats = [...r.players.values()].map((p) => ({ id: p.id, ...p.st })); }
  return m;
}
function sendMeta(r) { const m = metaMsg(r); for (const s of r.screens) send(s, m); }
function roundMsg(r) {
  const f = r.walls.map((k) => [r2(k.x0), r2(k.z0), r2(k.x1), r2(k.z1), k.gate !== undefined ? 2 + k.gate : k.soft ? 1 : 0]);
  const x = r.x, o = { t: 'round', W, H, C, n: r.roundNo, rects: f, mode: r.mode, mod: r.mod, sv: r.mod.sv || 1 };
  if (r.mode === 'ice') { o.ice = x.ice.join(''); o.cps = x.cps; o.start = x.start; }
  if (r.mode === 'foundry') { o.plates = x.plates; o.vents = x.vents; }
  if (r.mode === 'relic') { o.extract = x.extract; }
  if (r.mode === 'dust') { o.storm = { edge: x.edge, max: x.max }; }
  if (x.portals && x.portals.length) o.portals = x.portals;
  return o;
}

/* ----------------------------- mode set-up (per round) ----------------------------- */
function setupMode(r, g) {                    // runs on the bare grid, before wall blocks are built
  const x = r.x = {}, fx = FIX[r.mode];
  const allCells = []; for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) allCells.push([i, j]);
  if (r.mode === 'dust') {
    x.edge = fx ? 0 : Math.floor(Math.random() * 4); x.step = 0; x.t = 14; x.max = (x.edge < 2 ? COLS : ROWS) - 2; x.warned = false;
  } else if (r.mode === 'blackout') {
    x.pw = [1, 1, 1, 1, 1, 1]; x.t = 7; x.next = -1;
    for (const i of shuffle([0, 1, 2, 3, 4, 5]).slice(0, 3)) x.pw[i] = 0;
  } else if (r.mode === 'phase') {
    const edges = [];
    for (let j = 1; j < ROWS; j++) for (let i = 0; i < COLS; i++) if (!g.hw[j][i]) edges.push({ e: 'h', i, j });
    for (let j = 0; j < ROWS; j++) for (let i = 1; i < COLS; i++) if (!g.vw[j][i]) edges.push({ e: 'v', i, j });
    if (fx) { x.gates = fx.gates.map(([e, i, j, gg]) => ({ e, i, j, g: gg })); x.open = fx.open; x.t = 10; }
    else { x.gates = shuffle(edges).slice(0, 10).map((e, k) => ({ ...e, g: k % 2 })); x.open = 0; x.t = 10; }
  } else if (r.mode === 'ice' && fx) {
    const ice = Array(COLS * ROWS).fill(0); for (const c of fx.ice) ice[c[1] * COLS + c[0]] = 1;
    x.ice = ice; x.cps = fx.cps; x.start = fx.start; x.order = bfs(g, fx.start).order;
  } else if (r.mode === 'ice') {
    const start = pick(allCells), B = bfs(g, start), far = B.order[B.order.length - 1], md = B.dist.get(B.key(far));
    const band = (lo, hi) => { const c = B.order.filter((c) => { const d = B.dist.get(B.key(c)) / md; return d >= lo && d <= hi; }); return c.length ? pick(c) : far; };
    const cps = [band(0.28, 0.42), band(0.5, 0.68), band(0.78, 0.92), far];
    const ice = Array(COLS * ROWS).fill(0), way = [start, ...cps];
    for (let k = 0; k < way.length - 1; k++) {
      const P = bfs(g, way[k]); let c = way[k + 1]; const path = [];
      while (c) { path.push(c); c = P.prev.get(P.key(c)); }
      path.reverse();
      let run = 0, on = Math.random() < 0.5;
      for (const c2 of path) { if (run <= 0) { on = !on; run = 2 + Math.floor(Math.random() * 3); } run--; if (on) ice[c2[1] * COLS + c2[0]] = 1; }
    }
    for (const c of cps) ice[c[1] * COLS + c[0]] = 0; ice[start[1] * COLS + start[0]] = 0;
    x.ice = ice; x.cps = cps; x.start = start; x.order = B.order;
  } else if (r.mode === 'foundry' && fx) {
    x.plates = fx.plates; x.vents = fx.vents; x.act = 0; x.owner = 0; x.v = 0; x.cont = 0;
  } else if (r.mode === 'foundry') {
    const plates = []; for (const c of shuffle(allCells.slice())) { if (plates.length >= 5) break; if (plates.every((p) => Math.abs(p[0] - c[0]) + Math.abs(p[1] - c[1]) >= 5)) plates.push(c); }
    for (const p of plates) while (neighbors(g, p[0], p[1]).length < 2) openWallAround(g, p[0], p[1]);
    const rest = allCells.filter((c) => !plates.some((p) => p[0] === c[0] && p[1] === c[1]));
    x.plates = plates; x.vents = shuffle(rest).slice(0, 6); x.act = 0; x.owner = 0; x.v = 0; x.cont = 0;
  } else if (r.mode === 'relic' && fx) {
    x.extract = cc(fx.extract); x.relic = { x: cc(fx.relic)[0], z: cc(fx.relic)[1], carrier: 0, pingT: 4, ping: 0 };
  } else if (r.mode === 'relic') {
    const ex = pick(allCells), B = bfs(g, ex), cand = B.order.filter((c) => B.dist.get(B.key(c)) >= 9);
    const rl = cand.length ? pick(cand) : B.order[B.order.length - 1];
    x.extract = cc(ex); x.relic = { x: cc(rl)[0], z: cc(rl)[1], carrier: 0, pingT: 4, ping: 0 };
  }
}
const PORTAL_CHARGE = 3, PORTAL_DWELL = 3;
const PORTAL_MODES = new Set(['classic', 'blackout', 'toy']), PORTAL_COLS = ['#ffd23e', '#ff4d4d', '#4dc3ff'], PORTAL_R = 1.5;
function makePortals(rects) {                  // 2 coloured pairs at random spots: anywhere open, walls and corners included
  const out = [], used = [], PW = COLS * C, PH = ROWS * C;
  const free = (x, z) => !rects.some((k) => x > k.x0 - 0.6 && x < k.x1 + 0.6 && z > k.z0 - 0.6 && z < k.z1 + 0.6);
  const spot = (avoid, minD) => { for (let n = 0; n < 400; n++) { const x = rnd(1.6, PW - 1.6), z = rnd(1.6, PH - 1.6); if (free(x, z) && used.every((u) => Math.hypot(u[0] - x, u[1] - z) > 12) && (!avoid || Math.hypot(avoid[0] - x, avoid[1] - z) > minD)) return [r2(x), r2(z)]; } return null; };
  for (let n = 0; n < 2; n++) {
    const a = spot(null, 0); if (!a) break; used.push(a);
    const b = spot(a, 36); if (!b) { used.pop(); break; } used.push(b);
    out.push([a[0], a[1], b[0], b[1], PORTAL_COLS[n]]);
  }
  return out;
}
function portalHop(r, o, pcd) {                // returns true if o (tank or shell) was moved to the twin portal
  for (let i = 0; i < r.x.portals.length; i++) {
    if (r.x.pc && r.x.pc[i] > 0) continue;
    const [ax, az, bx, bz] = r.x.portals[i];
    for (const [fx, fz, tx, tz] of [[ax, az, bx, bz], [bx, bz, ax, az]]) {
      if (Math.hypot(o.x - fx, o.z - fz) < PORTAL_R) { o.x = tx; o.z = tz; o.pcd = pcd; r.events.push(['tp', o.id || 0, r2(fx), r2(fz), r2(tx), r2(tz), i]); return true; }
    }
  }
  return false;
}
function finishWalls(r, g) {
  r.walls = g.rects.slice();
  const x = r.x;
  if (r.mode === 'phase') for (const gt of x.gates) {
    const k = gt.e === 'h' ? { x0: gt.i * C - WT, x1: (gt.i + 1) * C + WT, z0: gt.j * C - WT, z1: gt.j * C + WT, gate: gt.g } : { x0: gt.i * C - WT, x1: gt.i * C + WT, z0: gt.j * C - WT, z1: (gt.j + 1) * C + WT, gate: gt.g };
    gt.idx = r.walls.length; r.walls.push(k);
  }
  r.rects = r.walls.slice();
  if (r.mode === 'phase') for (const gt of x.gates) if (gt.g === x.open) r.rects[gt.idx] = GONE;
}

function spawnPoint(r, p, others) {              // far from every other living tank
  let best = null, bd = -1;
  for (let n = 0; n < 24; n++) {
    const c = [Math.floor(rnd(0, COLS)), Math.floor(rnd(0, ROWS))], [x, z] = cc(c);
    let d = 1e9; for (const o of others) d = Math.min(d, Math.hypot(o.x - x, o.z - z));
    if (d > bd) { bd = d; best = c; }
  }
  return best;
}
function placeTank(r, p, c, off) {
  const t = p.tank; const [x, z] = cc(c);
  t.x = x + (off ? off[0] : 0); t.z = z + (off ? off[1] : 0);
  const open = [];
  if (!r.maze.vw[c[1]][c[0] + 1]) open.push(0);
  if (!r.maze.hw[c[1] + 1][c[0]]) open.push(Math.PI / 2);
  if (!r.maze.vw[c[1]][c[0]]) open.push(Math.PI);
  if (!r.maze.hw[c[1]][c[0]]) open.push(-Math.PI / 2);
  t.h = open.length ? pick(open) : rnd(-Math.PI, Math.PI);
  t.vx = t.vz = 0;
}
function resetTank(r, p) {
  const t = p.tank;
  t.alive = true; t.cool = 0; t.power = process.env.DEBUG_POWER || null; t.powerT = 0; t.shield = false; t.radar = 0;
  t.maxhp = MAXHP; t.hp = t.maxhp; t.inv = 0; t.pcd = 1.2; t.respawnT = 0; t.stormT = 0; t.noRelic = 0; t.cp = 0;
  p.in = { thr: 0, turn: 0, fire: false };
}
function spawnAll(r) {
  const list = [...r.players.values()];
  if (r.mode === 'ice') {
    const x = r.x, cells = x.order.slice(0, Math.max(1, Math.ceil(list.length / 2)));
    list.forEach((p, i) => { placeTank(r, p, cells[Math.floor(i / 2)], [0, i % 2 ? 2.4 : -2.4]); p.tank.h = (() => { const nx = nextStep(r.maze, cells[0], x.cps[0]), a = Math.atan2(nx[1] - cells[0][1], nx[0] - cells[0][0]); return a; })(); resetTank(r, p); });
    return;
  }
  const cells = []; for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) cells.push([i, j]);
  shuffle(cells); if (FIX[r.mode]) cells.unshift(...shuffle(SPAWNS.map((c) => c.slice())));
  const chosen = [];
  for (const p of list) {
    let idx = cells.findIndex((c) => chosen.every((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) >= 4));
    if (idx < 0) idx = 0;
    const c = cells.splice(idx, 1)[0]; chosen.push(c);
    placeTank(r, p, c); resetTank(r, p);
  }
}
function startRound(r) {
  if (r.rand) { const pool = Object.keys(MODES).filter((k) => k !== r.mode); r.mode = pick(pool); }   // random mode: a different game every round
  const kind = MODES[r.mode].kind;
  if (!r.mods) r.mod = { id: 'none' }; else if (r.rand || !(kind === 'cont' && r.roundNo > 0)) r.mod = pick(MODS);
  const fxd = FIX[r.mode], g = fxd ? gridFrom(fxd) : genGrid();
  setupMode(r, g);
  g.rects = buildRects(g, r.mode === 'toy', fxd ? 0 : 0.45);
  if (fxd && fxd.soft) for (const [e, i, j] of fxd.soft) for (const k of g.rects) if (k.e === e && k.i === i && k.j === j) { k.soft = true; k.hp = 2; }
  r.maze = g; finishWalls(r, g); r.x.portals = PORTAL_MODES.has(r.mode) ? makePortals(r.rects) : null; if (r.x.portals) r.x.pc = r.x.portals.map(() => PORTAL_CHARGE);
  r.bullets = []; r.spawn = []; r.crates = []; r.mines = []; r.decoys = []; r.crateT = 2;
  r.roundNo++; r.roundT = 0; r.msg = '';
  spawnAll(r);
  r.phase = 'count'; r.phaseT = 4.5;
  const m = roundMsg(r); for (const s of r.screens) send(s, m);
  sendMeta(r);
}
function startMatch(r) {
  for (const p of r.players.values()) { p.score = 0; p.st = newStats(); }
  r.roundNo = 0; r.winner = 0;
  startRound(r);
}
function endRound(r, alive) {
  const w = alive[0];
  if (w) { w.score++; w.st.rw++; }
  if (w && w.score >= targetOf(r)) { r.phase = 'over'; r.winner = w.id; r.msg = `${w.name} wins the match!`; }
  else { r.phase = 'between'; r.phaseT = 3.5; r.msg = w ? `${w.name} wins the round` : 'Draw'; }
  sendMeta(r);
}
function addScore(r, p, n) {                     // continuous modes: points as they happen
  if (r.rand) { p.st.pts += n; if (r.phase === 'play') endRound(r, [p]); return; }   // random mode: a score wins the round
  p.score += n; p.st.pts += n;
  if (p.score >= targetOf(r) && r.phase === 'play') { r.phase = 'over'; r.winner = p.id; r.msg = `${p.name} wins the match!`; sendMeta(r); }
  else sendMeta(r);
}

/* ---------------------------------- weapons ---------------------------------- */
const bv = (r) => BUL_V * (r.mod.bv || 1);
const liveShells = (r, id) => { let n = 0; for (const b of r.bullets) if (b.kind === 'n' && b.own === id) n++; for (const b of r.spawn) if (b.kind === 'n' && b.own === id) n++; return n; };
function fire(r, p) {
  const t = p.tank, sp = bv(r);
  r.bullets.push({
    id: r.bid++, kind: 'n', x: t.x + Math.cos(t.h) * 2.1, z: t.z + Math.sin(t.h) * 2.1,
    vx: Math.cos(t.h) * sp, vz: Math.sin(t.h) * sp, own: p.id, life: BUL_LIFE, age: 0, bounces: 0,
  });
  p.st.shots++;
  r.events.push(['f', p.id, r2(t.x), r2(t.z)]);
}
function muzzleBlocked(r, t) {            // a wall between the tank and the end of its barrel
  const x1 = t.x + Math.cos(t.h) * 2.4, z1 = t.z + Math.sin(t.h) * 2.4;
  return r.rects.some((k) => segHits(t.x, t.z, x1, z1, k, BUL_R));
}
function fireSpecial(r, p) {
  const t = p.tank;
  if (t.power === 'mine') {
    if (r.mines.length < 8) { r.mines.push({ id: r.bid++, x: t.x - Math.cos(t.h) * 2.2, z: t.z - Math.sin(t.h) * 2.2, own: p.id, age: 0 }); r.events.push(['mn', p.id, r2(t.x), r2(t.z)]); }
    t.power = null; return;
  }
  if (t.power === 'decoy') {
    r.decoys.push({ id: r.bid++, x: t.x + Math.cos(t.h) * 3.4, z: t.z + Math.sin(t.h) * 3.4, h: t.h, own: p.id, life: 10 });
    r.events.push(['dc', p.id, r2(t.x), r2(t.z)]); t.power = null; return;
  }
  const kind = t.power === 'homing' ? 'm' : 'g', sp = kind === 'm' ? bv(r) : MEGA_V;
  const x = t.x + Math.cos(t.h) * 2.1, z = t.z + Math.sin(t.h) * 2.1;
  r.spawn.push({ id: r.bid++, kind, x, z, h: t.h, vx: Math.cos(t.h) * sp, vz: Math.sin(t.h) * sp, own: p.id, life: kind === 'm' ? 13 : 8, age: 0, bounces: 0, tgt: 0, pathT: 0, path: null });
  r.events.push([kind, p.id, r2(x), r2(z)]);
  t.power = null;
}
function detonate(r, b) {
  const n = 30;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd(-0.08, 0.08), sp = 24 + rnd(0, 6);
    r.spawn.push({ id: r.bid++, kind: 'f', x: b.x, z: b.z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, own: b.own, life: 1.15, age: 0, pierce: 4, inw: new Set(), bounces: 0, tgt: 0 });
  }
  r.events.push(['x', b.own, r2(b.x), r2(b.z)]);
}
function stepMissile(r, b, dt) {
  if (b.age < ARM_T) {                                       // first 3 seconds: flies and bounces like a normal shell
    const sp = bv(r); b.tgt = 0; b.vx = Math.cos(b.h) * sp; b.vz = Math.sin(b.h) * sp;
    advanceBullet(b, dt, r.rects); b.h = Math.atan2(b.vz, b.vx);
    return;
  }
  if (!b.homed) { b.homed = true; r.events.push(['h', b.own, r2(b.x), r2(b.z)]); }
  let best = null, bd = 1e9; b.tgt = 0;
  for (const p of r.players.values()) {
    const t = p.tank; if (!t.alive) continue;
    const d = Math.hypot(t.x - b.x, t.z - b.z);
    if (d < bd) { bd = d; best = t; b.tgt = p.id; }
  }
  for (const dc of r.decoys) { const d = Math.hypot(dc.x - b.x, dc.z - b.z); if (d < bd) { bd = d; best = dc; b.tgt = 0; } }
  if (best) {
    let want;
    if (los(b, best, r.rects)) want = Math.atan2(best.z - b.z, best.x - b.x);
    else {
      b.pathT -= dt;
      if (!b.path || b.pathT <= 0) { b.path = nextStep(r.maze, cellOf(b.x, b.z), cellOf(best.x, best.z)); b.pathT = 0.25; }
      want = Math.atan2((b.path[1] + 0.5) * C - b.z, (b.path[0] + 0.5) * C - b.x);
    }
    b.h += clamp(angDiff(want, b.h), -MTURN * dt, MTURN * dt);
  }
  b.vx = Math.cos(b.h) * MV; b.vz = Math.sin(b.h) * MV;
  b.x += b.vx * dt; b.z += b.vz * dt;
  const o = { x: b.x, z: b.z }; pushOut(o, 0.5, r.rects); b.x = o.x; b.z = o.z;
}

/* ---------------------------- damage, death, respawn ---------------------------- */
function dropRelic(r, p) {
  const rl = r.x.relic; if (!rl || rl.carrier !== p.id) return;
  rl.carrier = 0; rl.x = p.tank.x; rl.z = p.tank.z; p.tank.noRelic = 2;
  r.events.push(['rl', p.id, r2(rl.x), r2(rl.z)]);
}
function hurt(r, p, by, bank, dmg = 1) {          // returns true if the hit landed on the tank (absorbed or not)
  const t = p.tank;
  if (!t.alive || t.inv > 0 || r.phase !== 'play') return false;
  if (t.shield) { t.shield = false; t.inv = 0.4; r.events.push(['s', p.id, r2(t.x), r2(t.z)]); return true; }
  if (r.mode === 'ice') {                         // a hit just sends you back to your last checkpoint
    const cps = r.x.cps, back = t.cp > 0 ? cps[t.cp - 1] : r.x.start, [x, z] = cc(back);
    t.x = x; t.z = z; t.vx = t.vz = 0; t.inv = 1.2; p.st.d++;
    r.events.push(['rb', p.id, r2(x), r2(z)]); return true;
  }
  t.hp -= dmg; r.events.push(['hit', p.id, r2(t.x), r2(t.z), Math.max(0, t.hp)]);
  if (r.mode === 'relic') dropRelic(r, p);
  if (t.hp > 0) { t.inv = 0.9; return true; }
  t.alive = false; t.hp = 0; p.st.d++;
  r.events.push(['d', p.id, r2(t.x), r2(t.z), by, bank ? 1 : 0]);
  const killer = by && by !== p.id ? r.players.get(by) : null;
  if (killer) { killer.st.k++; if (bank) killer.st.bank++; }
  if (MODES[r.mode].kind === 'cont') {
    t.respawnT = 2.8;
    if (r.mode === 'arcade' && killer) { const n = bank ? 2 : 1; r.events.push(['pt', killer.id, r2(t.x), r2(t.z), n]); addScore(r, killer, n); }
  }
  return true;
}
function respawn(r, p) {
  const others = [...r.players.values()].filter((q) => q !== p && q.tank.alive).map((q) => q.tank);
  const c = spawnPoint(r, p, others); placeTank(r, p, c); resetTank(r, p);
  p.tank.inv = 2; r.events.push(['rs', p.id, r2(p.tank.x), r2(p.tank.z)]);
}

function botThink(r, p, dt) {
  const t = p.tank, inp = p.in;
  inp.fire = false; inp.thr = 0; inp.turn = 0;
  if (!t.alive || r.phase !== 'play') return;
  let en = null, ed = 1e9;
  for (const q of r.players.values()) {
    if (q === p || !q.tank.alive) continue;
    const d = Math.hypot(q.tank.x - t.x, q.tank.z - t.z);
    if (d < ed) { ed = d; en = q.tank; }
  }
  for (const dc of r.decoys) { if (dc.own === p.id) continue; const d = Math.hypot(dc.x - t.x, dc.z - t.z); if (d < ed) { ed = d; en = dc; } }
  p.aiErrT -= dt; if (p.aiErrT <= 0) { p.aiErr = rnd(-0.1, 0.1); p.aiErrT = 0.7; }
  const x = r.x; let goal = null;
  if (r.mode === 'ice') { const c = x.cps[Math.min(t.cp, x.cps.length - 1)]; goal = { x: cc(c)[0], z: cc(c)[1] }; }
  else if (r.mode === 'foundry') { const pl = x.plates[x.act], px = cc(pl)[0], pz = cc(pl)[1]; goal = { x: px, z: pz, fight: true, hold: Math.hypot(t.x - px, t.z - pz) < 2.2 }; }
  else if (r.mode === 'relic') {
    const rl = x.relic;
    if (rl.carrier === p.id) goal = { x: x.extract[0], z: x.extract[1] };
    else if (!rl.carrier) goal = { x: rl.x, z: rl.z, fight: true };
    else { const q = r.players.get(rl.carrier); if (q && q.tank.alive) { en = q.tank; ed = Math.hypot(en.x - t.x, en.z - t.z); } }
  } else if (r.mode === 'dust' && x.step > 0) {
    const ci = cellOf(t.x, t.z), s = x.step + 1;
    const danger = x.edge === 0 ? ci[0] < s : x.edge === 1 ? ci[0] >= COLS - s : x.edge === 2 ? ci[1] < s : ci[1] >= ROWS - s;
    if (danger) { const gc = x.edge === 0 ? [Math.min(COLS - 1, s + 2), ci[1]] : x.edge === 1 ? [Math.max(0, COLS - s - 3), ci[1]] : x.edge === 2 ? [ci[0], Math.min(ROWS - 1, s + 2)] : [ci[0], Math.max(0, ROWS - s - 3)]; goal = { x: cc(gc)[0], z: cc(gc)[1], flee: true }; }
  }
  if (!en && !goal) return;
  const sees = en && los(t, en, r.rects), toEn = en ? Math.atan2(en.z - t.z, en.x - t.x) : 0;
  let want, thr = 1;
  const fight = en && sees && (!goal || (goal.fight && ed < 16));
  if (fight) { want = toEn + p.aiErr; thr = ed > 16 ? 0.8 : ed < 8 ? -0.5 : 0.1; }
  else if (goal) {
    if (los(t, goal, r.rects)) want = Math.atan2(goal.z - t.z, goal.x - t.x);
    else { p.aiPathT -= dt; if (!p.aiPath || p.aiPathT <= 0) { p.aiPath = nextStep(r.maze, cellOf(t.x, t.z), cellOf(goal.x, goal.z)); p.aiPathT = 0.35; } want = Math.atan2((p.aiPath[1] + 0.5) * C - t.z, (p.aiPath[0] + 0.5) * C - t.x); }
    if (goal.hold) thr = 0;
    if (goal.hold && en && sees) want = toEn;
  } else {
    p.aiPathT -= dt;
    if (!p.aiPath || p.aiPathT <= 0) { p.aiPath = nextStep(r.maze, cellOf(t.x, t.z), cellOf(en.x, en.z)); p.aiPathT = 0.35; }
    want = Math.atan2((p.aiPath[1] + 0.5) * C - t.z, (p.aiPath[0] + 0.5) * C - t.x);
  }
  const e = angDiff(want, t.h);
  inp.turn = clamp(e * 3, -1, 1);
  if (Math.abs(e) > 0.9) thr = Math.min(thr, 0.1);
  inp.thr = thr;
  const aligned = en && sees && Math.abs(angDiff(toEn, t.h)) < 0.12;
  if (aligned && Math.random() < 0.3) inp.fire = true;
  const mine = r.bullets.find((b) => b.kind === 'g' && b.own === p.id && b.age > 0.3);
  if (mine) { const m = en ? Math.hypot(en.x - mine.x, en.z - mine.z) : 99; inp.fire = m < 9 && !p.prevFire; }
  else if ((t.power === 'homing' || t.power === 'mega') && aligned && !p.prevFire) inp.fire = true;
  else if (t.power === 'mine' && ed < 14 && !p.prevFire && Math.random() < 0.05) inp.fire = true;
  else if (t.power === 'decoy' && ed < 24 && !p.prevFire && Math.random() < 0.04) inp.fire = true;
}

function stepTanks(r, dt) {
  if (r.x.pc && r.phase === 'play') for (let i = 0; i < r.x.pc.length; i++) r.x.pc[i] = Math.max(0, r.x.pc[i] - dt);
  const sv = r.mod.sv || 1, relic = r.x.relic;
  for (const p of r.players.values()) {
    const t = p.tank;
    if (!t.alive) continue;
    t.inv = Math.max(0, t.inv - dt); t.radar = Math.max(0, t.radar - dt);
    if (p.bot) botThink(r, p, dt);
    const thr = clamp(+p.in.thr || 0, -1, 1), turn = clamp(+p.in.turn || 0, -1, 1);
    t.h += turn * TURN * dt;
    const sp = (thr >= 0 ? thr * V : thr * V * 0.6) * sv * (relic && relic.carrier === p.id ? 0.85 : 1);
    if (r.mode === 'ice') {
      const ci = cellOf(t.x, t.z), onIce = r.x.ice[ci[1] * COLS + ci[0]], mul = onIce ? 1.35 : 0.95, grip = onIce ? 1.5 : 14, k = 1 - Math.exp(-grip * dt);
      t.vx += (Math.cos(t.h) * sp * mul - t.vx) * k; t.vz += (Math.sin(t.h) * sp * mul - t.vz) * k;
      const ox = t.x, oz = t.z; t.x += t.vx * dt; t.z += t.vz * dt; pushOut(t, TANK_R, r.rects);
      t.vx = (t.x - ox) / dt; t.vz = (t.z - oz) / dt;
    } else { t.x += Math.cos(t.h) * sp * dt; t.z += Math.sin(t.h) * sp * dt; pushOut(t, TANK_R, r.rects); }
    t.pcd = Math.max(0, (t.pcd || 0) - dt);
    if (r.x.portals) {                           // stand on a loaded portal for PORTAL_DWELL seconds to be sent through
      let at = null;
      if (t.pcd <= 0 && r.phase === 'play') for (let q = 0; q < r.x.portals.length && !at; q++) {
        if (r.x.pc[q] > 0) continue;
        const [ax, az, bx, bz] = r.x.portals[q];
        if (Math.hypot(t.x - ax, t.z - az) < PORTAL_R) at = [q, 0]; else if (Math.hypot(t.x - bx, t.z - bz) < PORTAL_R) at = [q, 1];
      }
      if (at && t.pdw && t.pdw.i === at[0] && t.pdw.e === at[1]) t.pdw.t += dt; else t.pdw = at ? { i: at[0], e: at[1], t: 0 } : null;
      if (t.pdw && t.pdw.t >= PORTAL_DWELL) {
        const [ax, az, bx, bz] = r.x.portals[t.pdw.i], e = t.pdw.e, fx = e ? bx : ax, fz = e ? bz : az, tx = e ? ax : bx, tz = e ? az : bz;
        r.events.push(['tp', p.id, r2(fx), r2(fz), r2(tx), r2(tz), t.pdw.i]);
        t.x = tx; t.z = tz; t.vx = t.vz = 0; t.pcd = 1.5; t.pdw = null; pushOut(t, TANK_R, r.rects);
        t.h = Math.atan2(ROWS * C / 2 - t.z, COLS * C / 2 - t.x);
      }
    }
    t.cool -= dt;
    const free = MAXSHELLS - liveShells(r, p.id); t.ammo = free;
    const rising = p.press || (p.in.fire && !p.prevFire);
    p.prevFire = p.in.fire; p.press = false;
    const megaLive = r.bullets.find((b) => b.kind === 'g' && b.own === p.id && !b.dead && b.age > 0.2);
    if (rising && megaLive) { megaLive.dead = true; detonate(r, megaLive); }                 // second press: burst
    else if (rising && ARMED.has(t.power) && (t.power === 'mine' || t.power === 'decoy' || !muzzleBlocked(r, t))) fireSpecial(r, p);
    else if (p.in.fire && t.cool <= 0 && free > 0 && !r.bullets.some((b) => b.kind === 'g' && b.own === p.id)) {
      if (muzzleBlocked(r, t)) { t.cool = 0.3; r.events.push(['w', p.id, r2(t.x + Math.cos(t.h) * 1.9), r2(t.z + Math.sin(t.h) * 1.9)]); }   // flush against a wall: shot fizzles
      else { fire(r, p); t.cool = 0.22; }
    }
  }
  const list = [...r.players.values()].filter((p) => p.tank.alive);
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const A = list[a].tank, B = list[b].tank, dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz), min = TANK_R * 2;
    if (d < min && d > 1e-4) { const k = (min - d) / 2 / d; A.x -= dx * k; A.z -= dz * k; B.x += dx * k; B.z += dz * k; }
  }
}

// exact (continuous) travel with mirror bounces: the aim preview on the client uses the same maths
function advanceBullet(b, dt, rects, onHit) {
  let left = Math.hypot(b.vx, b.vz) * dt;
  for (let it = 0; it < 8 && left > 1e-6; it++) {
    const sp = Math.hypot(b.vx, b.vz); if (sp < 1e-9) return;
    const dx = b.vx / sp, dz = b.vz / sp;
    let best = left, axis = -1, bi = -1;
    for (let ki = 0; ki < rects.length; ki++) {
      const k = rects[ki];
      const x0 = k.x0 - BUL_R, x1 = k.x1 + BUL_R, z0 = k.z0 - BUL_R, z1 = k.z1 + BUL_R;
      let te = -1e9, tx = 1e9, ax = 0;
      if (Math.abs(dx) < 1e-9) { if (b.x <= x0 || b.x >= x1) continue; }
      else { let t1 = (x0 - b.x) / dx, t2 = (x1 - b.x) / dx; if (t1 > t2) [t1, t2] = [t2, t1]; if (t1 > te) { te = t1; ax = 0; } if (t2 < tx) tx = t2; }
      if (Math.abs(dz) < 1e-9) { if (b.z <= z0 || b.z >= z1) continue; }
      else { let t1 = (z0 - b.z) / dz, t2 = (z1 - b.z) / dz; if (t1 > t2) [t1, t2] = [t2, t1]; if (t1 > te) { te = t1; ax = 1; } if (t2 < tx) tx = t2; }
      if (te > tx || te < 1e-4) continue;
      if (te < best) { best = te; axis = ax; bi = ki; }
    }
    b.x += dx * best; b.z += dz * best; left -= best;
    if (axis < 0) break;
    if (axis === 0) b.vx = -b.vx; else b.vz = -b.vz;
    b.bounces++;
    if (onHit) onHit(bi);
  }
}
function wallHit(r, b, idx) {                    // toy box: striped walls crack on the first shell and break on the second
  const w = r.walls[idx];
  if (!w || !w.soft || b.kind !== 'n' || w.hp <= 0) return;
  w.hp--;
  const cx = r2((w.x0 + w.x1) / 2), cz = r2((w.z0 + w.z1) / 2);
  if (w.hp === 1) r.events.push(['wc', idx, cx, cz]);
  else {
    r.events.push(['wb', idx, cx, cz]); r.rects[idx] = GONE; b.dead = true;
    if (w.e === 'h') r.maze.hw[w.j][w.i] = false; else r.maze.vw[w.j][w.i] = false;
  }
}
function stepBullets(r, dt) {
  if (r.spawn.length) { r.bullets.push(...r.spawn); r.spawn = []; }
  const keep = [], play = r.phase === 'play';
  for (const b of r.bullets) {
    if (b.kind === 'm') stepMissile(r, b, dt);
    else if (b.kind === 'f') {
      for (let s = 0; s < 2; s++) {
        b.x += b.vx * dt / 2; b.z += b.vz * dt / 2;
        for (let i = 0; i < r.rects.length && !b.dead; i++) {
          const k = r.rects[i], inside = b.x > k.x0 && b.x < k.x1 && b.z > k.z0 && b.z < k.z1;
          if (inside) { if (!b.inw.has(i)) { b.inw.add(i); if (--b.pierce < 0) b.dead = true; } } else b.inw.delete(i);
        }
      }
    } else if (b.kind === 'n' && r.mode === 'toy') advanceBullet(b, dt, r.rects, (i) => wallHit(r, b, i));
    else advanceBullet(b, dt, r.rects);
    if (r.x.portals && b.kind === 'n') { b.pcd = Math.max(0, (b.pcd || 0) - dt); if (b.pcd <= 0) { const sid = b.id; b.id = 0; portalHop(r, b, 0.3); b.id = sid; } }
    b.life -= dt; b.age += dt;
    let dead = !!b.dead || b.life <= 0;
    if (b.life <= 0 && b.kind === 'g' && !b.dead) detonate(r, b);                            // mega shell timed out
    const reach = b.kind === 'g' ? 0.65 : b.kind === 'm' ? 0.55 : b.kind === 'f' ? 0.22 : BUL_R;
    if (!dead && play) {
      for (let di = r.decoys.length - 1; di >= 0 && !dead; di--) {
        const dc = r.decoys[di];
        if (Math.hypot(dc.x - b.x, dc.z - b.z) < TANK_R * 0.85 + reach) { r.events.push(['dd', dc.own, r2(dc.x), r2(dc.z)]); r.decoys.splice(di, 1); if (b.kind === 'g') detonate(r, b); if (b.kind !== 'f') dead = true; }
      }
      for (const p of r.players.values()) {
        if (dead) break;
        const t = p.tank;
        if (!t.alive) continue;
        if (b.kind === 'm' && p.id === b.own && b.age < 0.7) continue;
        if (Math.hypot(t.x - b.x, t.z - b.z) < TANK_R * 0.85 + reach) {
          if (t.inv > 0 && !t.shield) { continue; }
          hurt(r, p, b.own, b.bounces > 0, b.kind === 'g' || b.kind === 'm' ? 2 : 1);
          if (b.kind === 'g') detonate(r, b);
          if (b.kind !== 'f') { dead = true; break; }
        }
      }
    }
    if (!dead) keep.push(b);
  }
  r.bullets = keep;
}
function stepMines(r, dt) {
  for (let i = r.mines.length - 1; i >= 0; i--) {
    const m = r.mines[i]; m.age += dt;
    let boom = m.age > 50;
    if (m.age > 1.2) for (const p of r.players.values()) { const t = p.tank; if (t.alive && Math.hypot(t.x - m.x, t.z - m.z) < 2.6) boom = true; }
    if (!boom) continue;
    r.mines.splice(i, 1); r.events.push(['mx', m.own, r2(m.x), r2(m.z)]);
    for (const p of r.players.values()) { const t = p.tank; if (t.alive && Math.hypot(t.x - m.x, t.z - m.z) < 4.6) hurt(r, p, m.own, false, 2); }
  }
  for (let i = r.decoys.length - 1; i >= 0; i--) if ((r.decoys[i].life -= dt) <= 0) r.decoys.splice(i, 1);
}

function stepCrates(r, dt) {
  r.crateT -= dt;
  const frenzy = r.mod.id === 'frenzy';
  if (r.crateT <= 0 && r.crates.length < (frenzy ? 7 : 4)) {
    const c = [Math.floor(rnd(0, COLS)), Math.floor(rnd(0, ROWS))];
    r.crates.push({ id: r.cid++, x: (c[0] + 0.5) * C, z: (c[1] + 0.5) * C, type: pick(POWERS) });
    r.crateT = frenzy ? 2 : 5;
  }
  r.crates = r.crates.filter((cr) => {
    for (const p of r.players.values()) {
      const t = p.tank;
      if (t.alive && Math.hypot(t.x - cr.x, t.z - cr.z) < TANK_R + 0.9) {
        if (cr.type === 'shield') t.shield = true;
        else if (cr.type === 'repair') { if (t.hp < t.maxhp) t.hp++; else t.shield = true; }
        else if (cr.type === 'radar') t.radar = 9;
        else { t.power = cr.type; t.powerT = 0; }
        r.events.push(['p', p.id, r2(t.x), r2(t.z), cr.type]);
        return false;
      }
    }
    return true;
  });
}

/* ------------------------------- per-mode rules ------------------------------- */
function tickMode(r, dt) {
  const x = r.x, players = [...r.players.values()];
  if (MODES[r.mode].kind === 'cont') for (const p of players) if (!p.tank.alive && r.phase === 'play') { p.tank.respawnT -= dt; if (p.tank.respawnT <= 0) respawn(r, p); }
  if (r.mode === 'dust') {
    x.t -= dt;
    if (x.step < x.max) {
      if (!x.warned && x.t <= 3) { x.warned = true; r.events.push(['sir', x.step + 1, 0, 0]); }
      if (x.t <= 0) { x.step++; x.t = 7; x.warned = false; r.events.push(['stm', x.step, 0, 0]); }
    }
    const lim = x.step * C;
    for (const p of players) {
      const t = p.tank; if (!t.alive) continue;
      const inside = x.edge === 0 ? t.x < lim : x.edge === 1 ? t.x > W - lim : x.edge === 2 ? t.z < lim : t.z > H - lim;
      if (inside && x.step > 0) { t.stormT += dt; if (t.stormT >= 2.5) { t.stormT = 1.0; t.inv = 0; hurt(r, p, 0, false, 1); } } else t.stormT = 0;
    }
  } else if (r.mode === 'blackout') {
    x.t -= dt;
    if (x.next < 0 && x.t <= 1.4) { x.next = Math.floor(Math.random() * 6); }
    if (x.t <= 0) { x.pw[x.next] ^= 1; r.events.push(['pw', x.next, x.pw[x.next], 0]); x.next = -1; x.t = 6 + Math.random() * 4; }
  } else if (r.mode === 'phase') {
    x.t -= dt;
    if (x.t <= 0) {
      x.open ^= 1; x.t = 10;
      for (const gt of x.gates) r.rects[gt.idx] = gt.g === x.open ? GONE : r.walls[gt.idx];
      r.events.push(['gs', x.open, 0, 0]);
    }
  } else if (r.mode === 'ice') {
    for (const p of players) {
      const t = p.tank; if (!t.alive || t.cp >= x.cps.length) continue;
      const [cx, cz] = cc(x.cps[t.cp]);
      if (Math.hypot(t.x - cx, t.z - cz) < 3.6) {
        t.cp++; r.events.push(['cp', p.id, r2(cx), r2(cz), t.cp]);
        if (t.cp >= x.cps.length) { endRound(r, [p]); return; }
      }
    }
  } else if (r.mode === 'foundry') {
    const pl = cc(x.plates[x.act]);
    const near = players.filter((p) => p.tank.alive && Math.hypot(p.tank.x - pl[0], p.tank.z - pl[1]) < PLATE_R);
    x.cont = near.length > 1 ? 1 : 0;
    if (near.length === 1) {
      const p = near[0];
      if (!x.owner || x.owner === p.id) { x.owner = p.id; x.v += dt / 8; }
      else { x.v -= dt / 2.5; if (x.v <= 0) { x.v = 0; x.owner = p.id; } }
    } else if (near.length === 0) { x.v = Math.max(0, x.v - dt * 0.12); if (x.v <= 0) x.owner = 0; }
    if (x.v >= 1) {
      const p = r.players.get(x.owner);
      r.events.push(['cap', x.owner, r2(pl[0]), r2(pl[1]), x.act]);
      let n = x.act; while (n === x.act) n = Math.floor(Math.random() * x.plates.length);
      x.act = n; x.v = 0; x.owner = 0;
      if (p) { p.st.caps++; if (p.tank.alive) p.tank.hp = Math.min(p.tank.maxhp, p.tank.hp + 1); addScore(r, p, 1); }
    }
  } else if (r.mode === 'relic') {
    const rl = x.relic;
    for (const p of players) p.tank.noRelic = Math.max(0, p.tank.noRelic - dt);
    if (rl.carrier) {
      const q = r.players.get(rl.carrier);
      if (!q || !q.tank.alive) { rl.carrier = 0; }
      else {
        rl.x = q.tank.x; rl.z = q.tank.z; rl.pingT -= dt; rl.ping = Math.max(0, rl.ping - dt);
        if (rl.pingT <= 0) { rl.pingT = 4; rl.ping = 1.6; r.events.push(['rp', q.id, r2(rl.x), r2(rl.z)]); }
        if (Math.hypot(q.tank.x - x.extract[0], q.tank.z - x.extract[1]) < 3.8) {
          r.events.push(['rv', q.id, r2(x.extract[0]), r2(x.extract[1])]);
          const ex = cellOf(x.extract[0], x.extract[1]), B = bfs(r.maze, ex), cand = B.order.filter((c) => B.dist.get(B.key(c)) >= 8);
          const nrc = cand.length ? pick(cand) : pick(B.order); rl.carrier = 0; [rl.x, rl.z] = cc(nrc); rl.ping = 0;
          const far = bfs(r.maze, nrc), c2 = far.order.filter((c) => far.dist.get(far.key(c)) >= 8); x.extract = cc(c2.length ? pick(c2) : pick(far.order));
          q.st.caps++; addScore(r, q, 1);
        }
      }
    }
    if (!rl.carrier) for (const p of players) { const t = p.tank; if (t.alive && t.noRelic <= 0 && Math.hypot(t.x - rl.x, t.z - rl.z) < 2.8) { rl.carrier = p.id; rl.pingT = 1.2; r.events.push(['rg', p.id, r2(t.x), r2(t.z)]); break; } }
  }
}
function modeSnap(r) {
  const x = r.x;
  if (r.mode === 'dust') return { st: [x.edge, x.step, r2(Math.max(0, x.t)), x.max] };
  if (r.mode === 'blackout') return { bo: [x.pw.join(''), x.next, r2(Math.max(0, x.t))] };
  if (r.mode === 'phase') return { gp: [x.open, r2(Math.max(0, x.t))] };
  if (r.mode === 'foundry') return { fd: [x.act, x.owner, r2(x.v), x.cont] };
  if (r.mode === 'relic') return { rl: [r2(x.relic.x), r2(x.relic.z), x.relic.carrier, x.relic.ping > 0 ? 1 : 0, r2(x.extract[0]), r2(x.extract[1])] };
  return null;
}

function snapMsg(r) {
  const o = {
    t: 's', ph: r.phase, pt: r2(Math.max(0, r.phaseT)), rt: r2(r.roundT),
    tk: [...r.players.values()].map((p) => {
      const t = p.tank;
      return [p.id, r2(t.x), r2(t.z), r2(t.h), t.alive ? 1 : 0, t.power || '', t.ammo, r2(t.powerT), t.shield ? 1 : 0, t.hp, r2(t.vx), r2(t.vz), r2(t.radar), t.cp, r.x.relic && r.x.relic.carrier === p.id ? 1 : 0, t.inv > 0 ? 1 : 0, t.maxhp, t.alive ? 0 : r2(t.respawnT)];
    }),
    bl: r.bullets.map((b) => [b.id, r2(b.x), r2(b.z), r2(b.vx), r2(b.vz), b.own, b.kind, b.tgt || 0]),
    cr: r.crates.map((c) => [c.id, r2(c.x), r2(c.z), c.type]),
    ev: r.events,
  };
  if (r.mines.length) o.mn = r.mines.map((m) => [m.id, r2(m.x), r2(m.z), m.own, m.age > 1.2 ? 1 : 0]);
  if (r.decoys.length) o.dc = r.decoys.map((d) => [d.id, r2(d.x), r2(d.z), r2(d.h), d.own]);
  if (r.x.portals && r.x.pc) { o.pc = r.x.pc.map(r2); const pw = []; for (const p of r.players.values()) if (p.tank.pdw) pw.push([p.id, p.tank.pdw.i, p.tank.pdw.e, r2(p.tank.pdw.t)]); if (pw.length) o.pw = pw; }
  const ms = modeSnap(r); if (ms) Object.assign(o, ms);
  return o;
}

function tick(r, dt) {
  r.tickN++;
  r.events = [];
  if (r.phase === 'count') {
    r.phaseT -= dt;
    if (r.phaseT <= 0) { r.phase = 'play'; r.roundT = 0; sendMeta(r); }
  } else if (r.phase === 'play') {
    r.roundT += dt;
    stepTanks(r, dt); stepBullets(r, dt); stepMines(r, dt); stepCrates(r, dt);
    if (r.phase === 'play') tickMode(r, dt);
    if (r.phase === 'play') {
      const alive = [...r.players.values()].filter((p) => p.tank.alive);
      if (r.players.size < 2) { r.phase = 'lobby'; sendMeta(r); }
      else if (MODES[r.mode].kind === 'elim' && alive.length <= 1 && r.roundT > 1.2) endRound(r, alive);
    }
  } else if (r.phase === 'between') {
    r.phaseT -= dt;
    stepBullets(r, dt);
    if (r.phaseT <= 0) startRound(r);
  }
  if (r.phase !== 'lobby') {
    const m = JSON.stringify(snapMsg(r));
    for (const s of r.screens) if (s.readyState === 1) s.send(m);
    if (r.tickN % 3 === 0) {
      for (const p of r.players.values()) if (p.pad) {
        send(p.pad, { t: 'pi', ammo: p.tank.ammo, max: MAXSHELLS, power: p.tank.power, alive: p.tank.alive, score: p.score, ph: r.phase });
      }
    }
  }
  // Drop players whose phone stayed disconnected for a while.
  const now = Date.now();
  for (const p of [...r.players.values()]) {
    if (p.padCreated && !p.pad && p.padDownAt && now - p.padDownAt > 20000) { r.players.delete(p.id); sendMeta(r); }
  }
}

let last = Date.now();
setInterval(() => {
  const now = Date.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  for (const r of rooms.values()) {
    tick(r, dt);
    if (r.screens.size === 0) { if (!r.emptyAt) r.emptyAt = now; if (now - r.emptyAt > 30000) rooms.delete(r.code); } else r.emptyAt = 0;
  }
}, 33);

/* -------------------------------- sockets --------------------------------- */
const wss = new WebSocketServer({ server, maxPayload: 4096 });

function leave(ws) {
  const r = ws.room;
  if (!r) return;
  ws.room = null;
  if (ws.role === 'pad') {
    r.pads.delete(ws);
    const p = r.players.get(ws.pid);
    if (p && p.pad === ws) { p.pad = null; p.padDownAt = Date.now(); p.in = { thr: 0, turn: 0, fire: false }; sendMeta(r); }
    return;
  }
  r.screens.delete(ws);
  for (const p of [...r.players.values()]) if (p.owner === ws.id) { if (p.pad) send(p.pad, { t: 'bye' }); r.players.delete(p.id); }
  if (r.host === ws) {
    const next = [...r.screens][0];
    if (next) {
      r.host = next;
      for (const p of r.players.values()) if (p.padCreated) p.owner = next.id;
    } else { for (const pd of r.pads) send(pd, { t: 'bye' }); rooms.delete(r.code); return; }
  }
  if (r.phase !== 'lobby' && r.players.size < 2) r.phase = 'lobby';
  sendMeta(r);
}

function handle(ws, m) {
  const r = ws.room;
  switch (m.t) {
    case 'ping': send(ws, { t: 'pong', c: m.c }); return;
    case 'create': {
      if (r) return;
      const room = newRoom(ws);
      ws.room = room; ws.role = 'screen';
      send(ws, { t: 'created', code: room.code });
      sendMeta(room);
      break;
    }
    case 'join': {
      if (r) return;
      const room = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room) return send(ws, { t: 'err', msg: 'No game with that code.' });
      if (room.players.size >= MAX_PLAYERS) return send(ws, { t: 'err', msg: 'That game is full.' });
      ws.room = room; ws.role = 'screen'; room.screens.add(ws);
      const p = addPlayer(room, { name: String(m.name || '').slice(0, 14), owner: ws.id, ctl: 'kb' });
      send(ws, { t: 'joined', code: room.code, pid: p.id });
      if (room.phase !== 'lobby') send(ws, roundMsg(room));
      sendMeta(room);
      break;
    }
    case 'addLocal': {
      if (!r || ws.role !== 'screen') return;
      if (r.players.size >= MAX_PLAYERS) return send(ws, { t: 'err', msg: 'The game is full.' });
      if (localCount(r, ws.id) >= MAX_LOCAL) return send(ws, { t: 'err', msg: 'Up to 4 players fit on one screen.' });
      addPlayer(r, { owner: ws.id, ctl: m.ctl === 'kb2' ? 'kb2' : 'kb1' });
      sendMeta(r);
      break;
    }
    case 'addBot': {
      if (!r || r.host !== ws || r.players.size >= MAX_PLAYERS) return;
      addPlayer(r, { owner: ws.id, ctl: 'bot', bot: true });
      sendMeta(r);
      break;
    }
    case 'remove': {
      if (!r || ws.role !== 'screen') return;
      const p = r.players.get(m.pid);
      if (p && (p.owner === ws.id || r.host === ws)) { if (p.pad) send(p.pad, { t: 'bye' }); r.players.delete(p.id); sendMeta(r); }
      break;
    }
    case 'start': {
      if (!r || r.host !== ws || r.players.size < 2) return;
      if (r.phase === 'lobby' || r.phase === 'over') startMatch(r);
      break;
    }
    case 'lobby': { if (r && r.host === ws && r.phase === 'over') { r.phase = 'lobby'; r.msg = ''; sendMeta(r); } break; }
    case 'mode': { if (r && r.host === ws && r.phase === 'lobby' && (MODES[m.id] || m.id === 'random')) { if (m.id === 'random') { r.rand = true; r.mode = 'classic'; } else { r.rand = false; r.mode = m.id; } sendMeta(r); } break; }
    case 'mods': { if (r && r.host === ws && r.phase === 'lobby') { r.mods = !!m.on; sendMeta(r); } break; }
    case 'goal': { if (r && r.host === ws && r.phase === 'lobby') { r.goal = clamp(Math.floor(+m.n || 5), 1, 15); sendMeta(r); } break; }
    case 'pad': {
      if (r) return;
      const room = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room) return send(ws, { t: 'err', msg: 'No game with that code.' });
      let p = m.pid ? room.players.get(+m.pid) : null;
      if (p && p.pad && p.pad !== ws) { send(p.pad, { t: 'bye' }); }
      if (!p) {
        if (room.players.size >= MAX_PLAYERS) return send(ws, { t: 'err', msg: 'That game is full.' });
        if (localCount(room, room.host.id) >= MAX_LOCAL) return send(ws, { t: 'err', msg: 'The shared screen is full (4 players).' });
        p = addPlayer(room, { owner: room.host.id, ctl: 'pad', padCreated: true });
      }
      p.pad = ws; p.padDownAt = 0;
      ws.room = room; ws.role = 'pad'; ws.pid = p.id; room.pads.add(ws);
      send(ws, { t: 'padOk', pid: p.id, name: p.name, color: p.color, code: room.code });
      sendMeta(room);
      break;
    }
    case 'style': {
      if (!r) return;
      const p = r.players.get(ws.role === 'pad' ? ws.pid : m.pid);
      if (!p || !(p.owner === ws.id || p.pad === ws) || r.phase !== 'lobby') return;
      if (typeof m.name === 'string') p.name = m.name.slice(0, 14).trim() || p.name;
      if (SKINS.includes(m.skin)) p.skin = m.skin;
      const ci = COLORS.indexOf(m.color);
      if (ci >= 0) { const other = [...r.players.values()].find((q) => q !== p && q.ci === ci); if (other) { other.ci = p.ci; other.color = COLORS[p.ci % COLORS.length]; } p.ci = ci; p.color = COLORS[ci]; }
      sendMeta(r);
      break;
    }
    case 'rename': {
      if (!r) return;
      const p = r.players.get(ws.role === 'pad' ? ws.pid : m.pid);
      if (p && (p.owner === ws.id || p.pad === ws)) { p.name = String(m.name || '').slice(0, 14) || p.name; sendMeta(r); }
      break;
    }
    case 'in': {
      if (!r) return;
      const p = r.players.get(ws.role === 'pad' ? ws.pid : m.pid);
      if (!p || !(p.owner === ws.id || p.pad === ws)) return;
      if (m.fire && !p.in.fire) p.press = true;
      p.in = { thr: clamp(+m.thr || 0, -1, 1), turn: clamp(+m.turn || 0, -1, 1), fire: !!m.fire };
      break;
    }
  }
}

wss.on('connection', (ws) => {
  try { ws._socket.setNoDelay(true); } catch (e) {}
  ws.id = nextId++; ws.room = null; ws.role = null; ws.alive = true;
  send(ws, { t: 'hello', id: ws.id });
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (raw) => { let m; try { m = JSON.parse(raw); } catch { return; } if (m && typeof m === 'object') handle(ws, m); });
  ws.on('close', () => leave(ws));
  ws.on('error', () => {});
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 25000);

server.listen(PORT, () => console.log(`Ricochet Tanks running on http://localhost:${PORT}`));
