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
const TANK_R = 1.5, V = 10, TURN = 2.5;
const BUL_V = 22, BUL_R = 0.3, BUL_LIFE = 8, MAXAMMO = 6;
const MAX_PLAYERS = 8, MAX_LOCAL = 4;
const POWERS = ['homing', 'mega', 'shield'];
const MV = 10, MTURN = 2.6, MEGA_V = 11, ARM_T = 3;      // homing missile speed (= tank speed), its turn rate, mega shell speed
const POWER_TIME = 10;
const COLORS = ['#ff4d5e', '#3a9bff', '#43d17a', '#ffc83d', '#b46bff', '#ff8a3d', '#2fd6c8', '#ff6bb5'];

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = (v) => Math.round(v * 100) / 100;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* --------------------------------- maze ----------------------------------- */
function genMaze() {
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
  // Merge runs of wall into rectangles.
  const rects = [];
  for (let j = 0; j <= ROWS; j++) {
    let i = 0;
    while (i < COLS) {
      if (!hw[j][i]) { i++; continue; }
      let e = i; while (e < COLS && hw[j][e]) e++;
      rects.push({ x0: i * C - WT, x1: e * C + WT, z0: j * C - WT, z1: j * C + WT });
      i = e;
    }
  }
  for (let i = 0; i <= COLS; i++) {
    let j = 0;
    while (j < ROWS) {
      if (!vw[j][i]) { j++; continue; }
      let e = j; while (e < ROWS && vw[e][i]) e++;
      rects.push({ x0: i * C - WT, x1: i * C + WT, z0: j * C - WT, z1: e * C + WT });
      j = e;
    }
  }
  return { hw, vw, rects };
}
const cellOf = (x, z) => [clamp(Math.floor(x / C), 0, COLS - 1), clamp(Math.floor(z / C), 0, ROWS - 1)];
function neighbors(m, i, j) {
  const o = [];
  if (j > 0 && !m.hw[j][i]) o.push([i, j - 1]);
  if (j < ROWS - 1 && !m.hw[j + 1][i]) o.push([i, j + 1]);
  if (i > 0 && !m.vw[j][i]) o.push([i - 1, j]);
  if (i < COLS - 1 && !m.vw[j][i + 1]) o.push([i + 1, j]);
  return o;
}
function nextStep(m, from, to) {            // BFS: first cell on the way from `from` to `to`
  if (from[0] === to[0] && from[1] === to[1]) return to;
  const prev = new Map(); const key = (c) => c[1] * COLS + c[0];
  const q = [from]; prev.set(key(from), null);
  while (q.length) {
    const c = q.shift();
    if (c[0] === to[0] && c[1] === to[1]) break;
    for (const n of neighbors(m, c[0], c[1])) if (!prev.has(key(n))) { prev.set(key(n), c); q.push(n); }
  }
  let c = to;
  if (!prev.has(key(c))) return to;
  while (prev.get(key(c)) && key(prev.get(key(c))) !== key(from)) c = prev.get(key(c));
  return c;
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
function bulletWalls(b, rects) {
  for (const k of rects) {
    const x0 = k.x0 - BUL_R, x1 = k.x1 + BUL_R, z0 = k.z0 - BUL_R, z1 = k.z1 + BUL_R;
    if (b.x > x0 && b.x < x1 && b.z > z0 && b.z < z1) {
      const pl = b.x - x0, pr = x1 - b.x, pt = b.z - z0, pb = z1 - b.z, m = Math.min(pl, pr, pt, pb);
      if (m === pl) { b.x = x0; b.vx = -Math.abs(b.vx); }
      else if (m === pr) { b.x = x1; b.vx = Math.abs(b.vx); }
      else if (m === pt) { b.z = z0; b.vz = -Math.abs(b.vz); }
      else { b.z = z1; b.vz = Math.abs(b.vz); }
      b.bounces++;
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
    phase: 'lobby', phaseT: 0, roundT: 0, goal: 5, msg: '', maze: null, rects: [], bullets: [], spawn: [], crates: [],
    events: [], nextPid: 1, bid: 1, cid: 1, crateT: 0, roundNo: 0, tickN: 0, emptyAt: 0,
  };
  rooms.set(r.code, r);
  return r;
}
function addPlayer(r, { name, owner, ctl, bot = false, padCreated = false }) {
  const used = new Set([...r.players.values()].map((p) => p.ci));
  let ci = 0; while (used.has(ci)) ci++;
  const id = r.nextPid++;
  const p = {
    id, ci, color: COLORS[ci % COLORS.length], name: name || (bot ? `Bot ${id}` : `Player ${id}`),
    owner, ctl, bot, padCreated, pad: null, padDownAt: 0, score: 0,
    in: { thr: 0, turn: 0, fire: false }, press: false, prevFire: false,
    tank: { x: -100, z: -100, h: 0, alive: false, ammo: MAXAMMO, reload: 0, cool: 0, power: null, powerT: 0 },
    aiErr: 0, aiErrT: 0, aiPath: null, aiPathT: 0,
  };
  r.players.set(id, p);
  return p;
}
const localCount = (r, ownerId) => [...r.players.values()].filter((p) => p.owner === ownerId && !p.bot).length;

function metaMsg(r) {
  return {
    t: 'meta', code: r.code, host: r.host.id, phase: r.phase, goal: r.goal, msg: r.msg,
    players: [...r.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, score: p.score, owner: p.owner, ctl: p.ctl, bot: p.bot, padOn: !!p.pad })),
  };
}
function sendMeta(r) { const m = metaMsg(r); for (const s of r.screens) send(s, m); }
function roundMsg(r) {
  return { t: 'round', W, H, C, n: r.roundNo, rects: r.rects.map((k) => [r2(k.x0), r2(k.z0), r2(k.x1), r2(k.z1)]) };
}

function spawnAll(r) {
  const cells = []; for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) cells.push([i, j]);
  shuffle(cells);
  const chosen = [];
  for (const p of r.players.values()) {
    let idx = cells.findIndex((c) => chosen.every((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) >= 4));
    if (idx < 0) idx = 0;
    const c = cells.splice(idx, 1)[0]; chosen.push(c);
    const t = p.tank;
    t.x = (c[0] + 0.5) * C; t.z = (c[1] + 0.5) * C;
    const open = [];
    if (!r.maze.vw[c[1]][c[0] + 1]) open.push(0);
    if (!r.maze.hw[c[1] + 1][c[0]]) open.push(Math.PI / 2);
    if (!r.maze.vw[c[1]][c[0]]) open.push(Math.PI);
    if (!r.maze.hw[c[1]][c[0]]) open.push(-Math.PI / 2);
    t.h = open.length ? pick(open) : rnd(-Math.PI, Math.PI);
    t.alive = true; t.ammo = MAXAMMO; t.reload = 0; t.cool = 0; t.power = process.env.DEBUG_POWER || null; t.powerT = 0; t.shield = false;
    p.in = { thr: 0, turn: 0, fire: false };
  }
}
function startRound(r) {
  r.maze = genMaze(); r.rects = r.maze.rects; r.bullets = []; r.spawn = []; r.crates = []; r.crateT = 2;
  r.roundNo++; r.roundT = 0; r.msg = '';
  spawnAll(r);
  r.phase = 'count'; r.phaseT = 3;
  const m = roundMsg(r); for (const s of r.screens) send(s, m);
  sendMeta(r);
}
function startMatch(r) {
  for (const p of r.players.values()) p.score = 0;
  startRound(r);
}
function endRound(r, alive) {
  const w = alive[0];
  if (w) w.score++;
  if (w && w.score >= r.goal) { r.phase = 'over'; r.msg = `${w.name} wins the match!`; }
  else { r.phase = 'between'; r.phaseT = 3.5; r.msg = w ? `${w.name} wins the round` : 'Draw'; }
  sendMeta(r);
}

function fire(r, p) {
  const t = p.tank;
  const angs = t.power === 'spread' ? [-0.22, 0, 0.22] : [0];
  for (const a of angs) {
    const ang = t.h + a;
    r.bullets.push({
      id: r.bid++, kind: 'n', x: t.x + Math.cos(t.h) * 2.1, z: t.z + Math.sin(t.h) * 2.1,
      vx: Math.cos(ang) * BUL_V, vz: Math.sin(ang) * BUL_V, own: p.id, life: BUL_LIFE, age: 0, bounces: 0,
    });
  }
  r.events.push(['f', p.id, r2(t.x), r2(t.z)]);
}


function muzzleBlocked(r, t) {            // a wall between the tank and the end of its barrel
  const x1 = t.x + Math.cos(t.h) * 2.4, z1 = t.z + Math.sin(t.h) * 2.4;
  return r.rects.some((k) => segHits(t.x, t.z, x1, z1, k, BUL_R));
}
function fireSpecial(r, p) {
  const t = p.tank, kind = t.power === 'homing' ? 'm' : 'g', sp = kind === 'm' ? MV : MEGA_V;
  const x = t.x + Math.cos(t.h) * 2.1, z = t.z + Math.sin(t.h) * 2.1;
  r.spawn.push({ id: r.bid++, kind, x, z, h: t.h, vx: Math.cos(t.h) * (kind === 'm' ? BUL_V : sp), vz: Math.sin(t.h) * (kind === 'm' ? BUL_V : sp), own: p.id, life: kind === 'm' ? 13 : 8, age: 0, bounces: 0, tgt: 0, pathT: 0, path: null });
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
    b.tgt = 0; b.vx = Math.cos(b.h) * BUL_V; b.vz = Math.sin(b.h) * BUL_V;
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

function botThink(r, p, dt) {
  const t = p.tank, inp = p.in;
  inp.fire = false; inp.thr = 0; inp.turn = 0;
  if (!t.alive || r.phase !== 'play') return;
  let best = null, bd = 1e9;
  for (const q of r.players.values()) {
    if (q === p || !q.tank.alive) continue;
    const d = Math.hypot(q.tank.x - t.x, q.tank.z - t.z);
    if (d < bd) { bd = d; best = q; }
  }
  if (!best) return;
  const bt = best.tank;
  p.aiErrT -= dt; if (p.aiErrT <= 0) { p.aiErr = rnd(-0.1, 0.1); p.aiErrT = 0.7; }
  const sees = los(t, bt, r.rects);
  let want, thr;
  if (sees) {
    want = Math.atan2(bt.z - t.z, bt.x - t.x) + p.aiErr;
    thr = bd > 16 ? 0.8 : bd < 8 ? -0.5 : 0.1;
  } else {
    p.aiPathT -= dt;
    if (!p.aiPath || p.aiPathT <= 0) { p.aiPath = nextStep(r.maze, cellOf(t.x, t.z), cellOf(bt.x, bt.z)); p.aiPathT = 0.35; }
    const tx = (p.aiPath[0] + 0.5) * C, tz = (p.aiPath[1] + 0.5) * C;
    want = Math.atan2(tz - t.z, tx - t.x); thr = 1;
  }
  const e = angDiff(want, t.h);
  inp.turn = clamp(e * 3, -1, 1);
  if (Math.abs(e) > 0.9) thr = Math.min(thr, 0.1);
  inp.thr = thr;
  if (sees && Math.abs(e) < 0.12 && Math.random() < 0.3) inp.fire = true;
  const mine = r.bullets.find((b) => b.kind === 'g' && b.own === p.id && b.age > 0.3);
  if (mine) { inp.fire = Math.hypot(bt.x - mine.x, bt.z - mine.z) < 9 && !p.prevFire; }
  else if ((t.power === 'homing' || t.power === 'mega') && sees && Math.abs(e) < 0.2 && !p.prevFire) inp.fire = true;
}

function stepTanks(r, dt) {
  for (const p of r.players.values()) {
    const t = p.tank;
    if (!t.alive) continue;
    if (p.bot) botThink(r, p, dt);
    const thr = clamp(+p.in.thr || 0, -1, 1), turn = clamp(+p.in.turn || 0, -1, 1);
    const boost = t.power === 'speed' ? 1.5 : 1;
    t.h += turn * TURN * dt;
    const spd = (thr >= 0 ? thr * V : thr * V * 0.6) * boost;
    t.x += Math.cos(t.h) * spd * dt; t.z += Math.sin(t.h) * spd * dt;
    pushOut(t, TANK_R, r.rects);
    t.cool -= dt;
    if (t.ammo < MAXAMMO) { t.reload += dt; if (t.reload >= 1) { t.reload = 0; t.ammo++; } }
    const rising = p.press || (p.in.fire && !p.prevFire);
    p.prevFire = p.in.fire; p.press = false;
    const megaLive = r.bullets.find((b) => b.kind === 'g' && b.own === p.id && !b.dead && b.age > 0.2);
    if (rising && megaLive) { megaLive.dead = true; detonate(r, megaLive); }                 // second press: burst
    else if (rising && (t.power === 'homing' || t.power === 'mega') && !muzzleBlocked(r, t)) fireSpecial(r, p);                   // special weapon from a crate
    else if (p.in.fire && t.cool <= 0 && t.ammo > 0 && !r.bullets.some((b) => b.kind === 'g' && b.own === p.id)) {
      if (muzzleBlocked(r, t)) { t.cool = 0.3; r.events.push(['w', p.id, r2(t.x + Math.cos(t.h) * 1.9), r2(t.z + Math.sin(t.h) * 1.9)]); }   // flush against a wall: shot fizzles
      else { fire(r, p); t.cool = 0.25; t.ammo--; }
    }
  }
  const list = [...r.players.values()].filter((p) => p.tank.alive);
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const A = list[a].tank, B = list[b].tank, dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz), min = TANK_R * 2;
    if (d < min && d > 1e-4) { const k = (min - d) / 2 / d; A.x -= dx * k; A.z -= dz * k; B.x += dx * k; B.z += dz * k; }
  }
}

// exact (continuous) travel with mirror bounces: the aim preview on the client uses the same maths
function advanceBullet(b, dt, rects) {
  let left = Math.hypot(b.vx, b.vz) * dt;
  for (let it = 0; it < 8 && left > 1e-6; it++) {
    const sp = Math.hypot(b.vx, b.vz); if (sp < 1e-9) return;
    const dx = b.vx / sp, dz = b.vz / sp;
    let best = left, axis = -1;
    for (const k of rects) {
      const x0 = k.x0 - BUL_R, x1 = k.x1 + BUL_R, z0 = k.z0 - BUL_R, z1 = k.z1 + BUL_R;
      let te = -1e9, tx = 1e9, ax = 0;
      if (Math.abs(dx) < 1e-9) { if (b.x <= x0 || b.x >= x1) continue; }
      else { let t1 = (x0 - b.x) / dx, t2 = (x1 - b.x) / dx; if (t1 > t2) [t1, t2] = [t2, t1]; if (t1 > te) { te = t1; ax = 0; } if (t2 < tx) tx = t2; }
      if (Math.abs(dz) < 1e-9) { if (b.z <= z0 || b.z >= z1) continue; }
      else { let t1 = (z0 - b.z) / dz, t2 = (z1 - b.z) / dz; if (t1 > t2) [t1, t2] = [t2, t1]; if (t1 > te) { te = t1; ax = 1; } if (t2 < tx) tx = t2; }
      if (te > tx || te < 1e-4) continue;
      if (te < best) { best = te; axis = ax; }
    }
    b.x += dx * best; b.z += dz * best; left -= best;
    if (axis < 0) break;
    if (axis === 0) b.vx = -b.vx; else b.vz = -b.vz;
    b.bounces++;
  }
}
function stepBullets(r, dt) {
  if (r.spawn.length) { r.bullets.push(...r.spawn); r.spawn = []; }
  const keep = [];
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
    } else advanceBullet(b, dt, r.rects);
    b.life -= dt; b.age += dt;
    let dead = !!b.dead || b.life <= 0;
    if (b.life <= 0 && b.kind === 'g' && !b.dead) detonate(r, b);                            // mega shell timed out
    const reach = b.kind === 'g' ? 0.65 : b.kind === 'm' ? 0.55 : b.kind === 'f' ? 0.22 : BUL_R;
    if (!dead && r.phase === 'play') {
      for (const p of r.players.values()) {
        const t = p.tank;
        if (!t.alive) continue;
        if (b.kind === 'm' && p.id === b.own && b.age < 0.7) continue;
        if (Math.hypot(t.x - b.x, t.z - b.z) < TANK_R * 0.85 + reach) {
          if (t.shield) { t.shield = false; r.events.push(['s', p.id, r2(t.x), r2(t.z)]); if (b.kind === 'g') detonate(r, b); if (b.kind !== 'f') { dead = true; break; } continue; }
          t.alive = false; r.events.push(['d', p.id, r2(t.x), r2(t.z), b.own]);
          if (b.kind === 'g') detonate(r, b);
          if (b.kind !== 'f') { dead = true; break; }
        }
      }
    }
    if (!dead) keep.push(b);
  }
  r.bullets = keep;
}

function stepCrates(r, dt) {
  r.crateT -= dt;
  if (r.crateT <= 0 && r.crates.length < 4) {
    const c = [Math.floor(rnd(0, COLS)), Math.floor(rnd(0, ROWS))];
    r.crates.push({ id: r.cid++, x: (c[0] + 0.5) * C, z: (c[1] + 0.5) * C, type: pick(POWERS) });
    r.crateT = 5;
  }
  r.crates = r.crates.filter((cr) => {
    for (const p of r.players.values()) {
      const t = p.tank;
      if (t.alive && Math.hypot(t.x - cr.x, t.z - cr.z) < TANK_R + 0.9) {
        if (cr.type === 'shield') t.shield = true; else { t.power = cr.type; t.powerT = 0; }
        r.events.push(['p', p.id, cr.type]);
        return false;
      }
    }
    return true;
  });
}

function snapMsg(r) {
  return {
    t: 's', ph: r.phase, pt: r2(Math.max(0, r.phaseT)),
    tk: [...r.players.values()].map((p) => {
      const t = p.tank;
      return [p.id, r2(t.x), r2(t.z), r2(t.h), t.alive ? 1 : 0, t.power || '', t.ammo, r2(t.powerT), t.shield ? 1 : 0];
    }),
    bl: r.bullets.map((b) => [b.id, r2(b.x), r2(b.z), r2(b.vx), r2(b.vz), b.own, b.kind, b.tgt || 0]),
    cr: r.crates.map((c) => [c.id, r2(c.x), r2(c.z), c.type]),
    ev: r.events,
  };
}

function tick(r, dt) {
  r.tickN++;
  r.events = [];
  if (r.phase === 'count') {
    r.phaseT -= dt;
    if (r.phaseT <= 0) { r.phase = 'play'; r.roundT = 0; sendMeta(r); }
  } else if (r.phase === 'play') {
    r.roundT += dt;
    stepTanks(r, dt); stepBullets(r, dt); stepCrates(r, dt);
    const alive = [...r.players.values()].filter((p) => p.tank.alive);
    if (r.players.size < 2) { r.phase = 'lobby'; sendMeta(r); }
    else if (alive.length <= 1 && r.roundT > 1.2) endRound(r, alive);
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
        send(p.pad, { t: 'pi', ammo: p.tank.ammo, max: MAXAMMO, power: p.tank.power, alive: p.tank.alive, score: p.score, ph: r.phase });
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
  ws.id = nextId++; ws.room = null; ws.role = null; ws.alive = true;
  send(ws, { t: 'hello', id: ws.id });
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (raw) => { let m; try { m = JSON.parse(raw); } catch { return; } if (m && typeof m === 'object') handle(ws, m); });
  ws.on('close', () => leave(ws));
  ws.on('error', () => {});
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 25000);

server.listen(PORT, () => console.log(`Ricochet Tanks running on http://localhost:${PORT}`));
