import * as THREE from 'three';

/* ============================== helpers / state ============================== */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const angLerp = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };
const WALL_H = 4.2;
const POWER_INFO = { homing: ['HOMING MISSILE', '#ff6a4d', 'Flies straight 3s, then hunts'], mega: ['MEGA SHELL', '#ffb020', 'FIRE, then FIRE again to burst'] };

const S = window.__S = {
  ws: null, id: 0, code: '', hostId: 0, isHost: false, myPid: 0,
  players: [], phase: 'menu', goal: 5, msg: '',
  round: null, rtt: 0, inlog: {}, pv: {}, overview: {}, snaps: [], pings: {}, trails: {}, views: {}, goUntil: 0, lastPhase: '',
};
const CFG = Object.assign({ music: 60, sfx: 90, shake: true, quality: 'auto' }, (() => { try { return JSON.parse(localStorage.getItem('rt-cfg') || '{}'); } catch (e) { return {}; } })());
const saveCfg = () => { try { localStorage.setItem('rt-cfg', JSON.stringify(CFG)); } catch (e) {} };
const pById = (id) => S.players.find((p) => p.id === id);
const localPlayers = () => S.players.filter((p) => p.owner === S.id && !p.bot);

/* ================================== network ================================== */
function connect(first) {
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  S.ws = ws;
  ws.onopen = () => ws.send(JSON.stringify(first));
  ws.onmessage = (e) => onMsg(JSON.parse(e.data));
  ws.onclose = () => { if (S.phase !== 'menu') { toast('Disconnected from the game.'); setTimeout(() => location.reload(), 1800); } };
}
const send = (o) => { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o)); };
setInterval(() => { if (S.code) send({ t: 'ping', c: performance.now() }); }, 1200);

function onMsg(m) {
  switch (m.t) {
    case 'hello': S.id = m.id; break;
    case 'created': S.code = m.code; showLobby(); break;
    case 'joined': S.code = m.code; S.myPid = m.pid; showLobby(); if (!S.seenHow) { S.seenHow = true; setTimeout(() => showHowTo(() => {}, 'Got it'), 500); } break;
    case 'err': toast(m.msg); $('menuErr').textContent = m.msg; $('lobbyErr').textContent = m.msg; break;
    case 'meta': onMeta(m); break;
    case 'round': buildWorld(m); break;
    case 's': onSnap(m); break;
    case 'pong': { const r = performance.now() - m.c; S.rtt = S.rtt ? S.rtt * 0.7 + r * 0.3 : r; break; }
  }
}
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.style.display = 'none'), 3200);
}

/* ================================== menu UI ================================== */
const qs = new URLSearchParams(location.search);
if (qs.get('code')) $('code').value = qs.get('code').toUpperCase();
const hostRoom = () => { audioInit(); S.phase = 'lobby'; connect({ t: 'create' }); };
$('btnHost').onclick = hostRoom; $('btnHostLocal').onclick = hostRoom;
function quick(kinds, bots) {
  audioInit(); S.phase = 'lobby'; connect({ t: 'create' }); const t0 = Date.now();
  const iv = setInterval(() => {
    if (S.code && S.isHost) { clearInterval(iv); kinds.forEach((k) => send({ t: 'addLocal', ctl: k })); for (let i = 0; i < bots; i++) send({ t: 'addBot' }); setTimeout(() => showHowTo(() => send({ t: 'start' })), 150); }
    else if (Date.now() - t0 > 6000) clearInterval(iv);
  }, 60);
}
$('goSolo').onclick = () => quick(['kb1'], 1); $('q2').onclick = () => quick(['kb1', 'kb2'], 0); $('q2b').onclick = () => quick(['kb1', 'kb2'], 2);
function showScreen(id) { document.querySelectorAll('.scr').forEach((e) => e.classList.toggle('on', e.id === id)); }
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => showScreen(b.dataset.go)));
$('usePhone').onclick = () => { if (window.startPad) window.startPad(''); else location.href = '/pad'; };
if (window.REMOTE_CODE || qs.get('code')) { document.documentElement.classList.add('remote'); showScreen('scrOnline'); $('onlineTitle').textContent = 'Join the game'; $('code').value = window.REMOTE_CODE || qs.get('code').toUpperCase(); }
/* settings, help, leave */
const hideEl = (id) => ($(id).style.display = 'none');
function openSettings() {
  $('sMusic').value = CFG.music; $('sSfx').value = CFG.sfx; $('sShake').checked = CFG.shake !== false; $('sQual').value = CFG.quality;
  $('sLeave').style.display = S.code ? 'inline-block' : 'none'; $('settings').style.display = 'flex';
}
$('bSet').onclick = openSettings; $('bSetMenu').onclick = openSettings; $('sClose').onclick = () => hideEl('settings');
$('sMusic').oninput = (e) => { CFG.music = +e.target.value; saveCfg(); audioInit(); Music.setVol(); };
$('sSfx').oninput = (e) => { CFG.sfx = +e.target.value; saveCfg(); audioInit(); if (sfxGain) sfxGain.gain.setTargetAtTime(CFG.sfx / 100, AC.currentTime, 0.03); };
$('sSfx').onchange = () => SFX.fire(0.6, 0);
$('sShake').onchange = (e) => { CFG.shake = e.target.checked; saveCfg(); };
$('sQual').onchange = (e) => { CFG.quality = e.target.value; qLow = false; saveCfg(); applyQuality(); };
$('bHelp').onclick = () => showHowTo(() => {}, 'Got it'); $('bHelpMenu').onclick = () => showHowTo(() => {}, 'Got it');
function askLeave() { $('dlgT').textContent = S.isHost ? 'Close this room?' : 'Leave this room?'; $('dlgP').textContent = S.isHost ? 'The game ends for everyone in it.' : 'You will go back to the main menu.'; $('dlg').style.display = 'flex'; }
function goHome() { if (S.code) askLeave(); else showScreen('scrHome'); }
function toggleFull() {
  const d = document, el = d.documentElement, on = d.fullscreenElement || d.webkitFullscreenElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (on) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
  if (!req) { toast('On iPhone: tap Share, then Add to Home Screen, to play fullscreen.'); return; }
  Promise.resolve(req.call(el)).then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} }).catch(() => toast('Fullscreen is not allowed here.'));
}
$('bFull').onclick = toggleFull;
$('bHome').onclick = goHome; $('lobbyBack').onclick = goHome; $('sLeave').onclick = () => { hideEl('settings'); askLeave(); };
$('dlgNo').onclick = () => hideEl('dlg');
$('dlgYes').onclick = () => { try { location.hash = ''; } catch (e) {} location.reload(); };
addEventListener('keydown', (e) => { if (e.code === 'Escape') { if ($('settings').style.display === 'flex') hideEl('settings'); else if ($('dlg').style.display === 'flex') hideEl('dlg'); else if ($('howto').style.display === 'flex') hideEl('howto'); else openSettings(); } });
document.addEventListener('pointerdown', (e) => { const b = e.target.closest && e.target.closest('button'); if (!b || b.id === 'mute') return; audioInit(); (b.classList.contains('back') || b.id === 'dlgNo' || b.id === 'sClose' ? SFX.back : SFX.click)(); }, true);
$('btnJoin').onclick = () => {
  audioInit();
  const code = $('code').value.trim().toUpperCase();
  if (code.length !== 4) { $('menuErr').textContent = 'Enter the 4-letter code from the host screen.'; return; }
  if (window.__joinRemote) window.__joinRemote(code);
  S.phase = 'lobby'; connect({ t: 'join', code, name: $('jname').value.trim() });
};
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
$('addK1').onclick = () => send({ t: 'addLocal', ctl: 'kb1' });
$('addK2').onclick = () => send({ t: 'addLocal', ctl: 'kb2' });
$('addBot').onclick = () => send({ t: 'addBot' });
$('goal').onchange = (e) => send({ t: 'goal', n: +e.target.value });
$('btnStart').onclick = () => { $('lobbyErr').textContent = ''; showHowTo(() => send({ t: 'start' })); };
$('copyLink').onclick = () => { const u = $('inviteUrl'); u.select(); try { navigator.clipboard.writeText(u.value); } catch (e) { document.execCommand('copy'); } $('copyLink').textContent = 'Copied!'; setTimeout(() => ($('copyLink').textContent = 'Copy link'), 1600); };
$('mute').onclick = () => { audioInit(); Music.toggle(); };
addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) { audioInit(); Music.toggle(); } });
window.showHowTo = showHowTo;
function showHowTo(go, label) {
  $('howGo').textContent = label || 'Ready. Start the battle!';
  const box = $('howBody'), loc = localPlayers();
  const CT = { kb1: ['W', 'A', 'S', 'D', 'Space', 'E'], kb2: ['↑', '←', '↓', '→', 'Enter', '.'] };
  let h = '<div class="hcards">';
  for (const p of loc) {
    const k = CT[p.ctl] || CT.kb1;
    h += `<div class="hc" style="border-color:${p.color}"><b style="color:${p.color}">${p.name.replace(/[<>&]/g, '')}</b>` + (p.ctl === 'pad' || (isTouch() && p.ctl === 'kb') ? '<span>Touch: drag on the left side to drive (up = forward, sideways = turn)</span><span>Tap FIRE on the right. VIEW changes the camera.</span>' : p.ctl === 'kb' ? '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrow keys to drive</span><span><kbd>Space</kbd> or <kbd>Enter</kbd> fire · <kbd>E</kbd> camera</span>' : `<span><kbd>${k[0]}</kbd> forward · <kbd>${k[2]}</kbd> back · <kbd>${k[1]}</kbd><kbd>${k[3]}</kbd> turn</span><span><kbd>${k[4]}</kbd> fire · <kbd>${k[5]}</kbd> change camera</span>`) + '</div>';
  }
  if (!loc.length) h += '<div class="hc"><span>Use your keyboard: W A S D to drive, Space to fire</span></div>';
  h += '</div><div class="hgrid"><div><h3>How to win</h3><p>Shoot the other tanks. Last tank alive wins the round (+1 point). First to <b>' + S.goal + '</b> wins the match. A new random maze every round.</p></div>' +
    '<div><h3>Aim like a pro</h3><p>The dotted line shows where your shell will fly, bounces included. A red ring means it would hit a tank. Walls block the barrel: no shots through walls!</p></div>' +
    '<div><h3>Power-ups</h3><p><b style="color:#ff6a4d">Homing missile</b>: for 3 seconds it flies and bounces like a normal shell. Then it slows to tank speed and hunts the nearest tank (even you!). Run, or hide until it burns out. A red heart warns you.</p><p><b style="color:#ffb020">Mega shell</b>: slow. Press fire again to burst into shrapnel that pierces walls.</p><p><b style="color:#5fe3ff">Shield</b>: blocks the next shell that hits you.</p></div>' +
    '<div><h3>Good to know</h3><p>You see faint enemy outlines through walls. Shells bounce, so you can hit yourself. Crates drop in the maze every few seconds. <kbd>M</kbd> toggles music.</p></div></div>';
  box.innerHTML = h; $('howto').style.display = 'flex';
  $('howGo').onclick = () => { $('howto').style.display = 'none'; go(); };
}
$('btnAgain').onclick = () => send({ t: 'start' });
$('btnLobby').onclick = () => send({ t: 'lobby' });

let qrFor = '';
function showLobby() {
  $('menu').style.display = 'none'; $('lobby').style.display = 'block'; $('ui').classList.remove('off');
  $('lcode').textContent = S.code;
  const link = window.INVITE_BASE ? window.INVITE_BASE + '#room' + S.code : `${location.origin}/?code=${S.code}`;
  $('joinHint').textContent = 'Friends on other computers: send them this link (or the code).';
  $('invite').style.display = S.isHost ? 'flex' : 'none'; $('inviteUrl').value = link;
}
function updateQR() {
  const url = `${location.origin}/?code=${S.code}`;
  if (url === qrFor) return;
  qrFor = url;
  try {
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    $('qr').innerHTML = qr.createSvgTag(4, 0);
    const svg = $('qr').querySelector('svg'); if (svg) { svg.removeAttribute('width'); svg.removeAttribute('height'); }
  } catch (e) { $('qr').textContent = url; }
  $('qrHint').textContent = 'Scan with a phone to join this room and play on it.';
}
const CTL = { kb1: 'Keyboard: WASD + Space', kb2: 'Keyboard: arrows + Enter', kb: 'Keyboard: WASD or arrows', pad: 'Phone', bot: 'Bot' };
function updateLobby() {
  const list = $('plist'); if (list.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; list.innerHTML = '';
  for (const p of S.players) {
    const row = document.createElement('div'); row.className = 'pl';
    const dot = document.createElement('i'); dot.style.background = p.color;
    const name = document.createElement('b'); name.textContent = p.name + (p.owner === S.id && !p.bot ? ' (this screen)' : '');
    const tag = document.createElement('span');
    tag.textContent = p.owner !== S.id && !p.bot ? 'Remote screen' : (CTL[p.ctl] || '') + (p.ctl === 'pad' && !p.padOn ? ' (reconnecting)' : '');
    row.append(dot, name, tag);
    if (p.owner === S.id && !p.bot) {
      name.textContent = '';
      const inp = document.createElement('input'); inp.value = p.name; inp.maxLength = 14; inp.className = 'nm'; inp.setAttribute('aria-label', 'Tank name');
      inp.onchange = () => send({ t: 'style', pid: p.id, name: inp.value });
      name.appendChild(inp);
      const sw = document.createElement('div'); sw.className = 'sw';
      COLORS.forEach((c) => { const b = document.createElement('button'); b.className = 'swb' + (c === p.color ? ' on' : ''); b.style.background = c; b.title = 'Tank colour'; b.onclick = () => send({ t: 'style', pid: p.id, color: c }); sw.appendChild(b); });
      row.insertBefore(sw, tag);
    }
    if (S.isHost || p.owner === S.id) {
      const b = document.createElement('button'); b.textContent = 'Remove';
      b.onclick = () => send({ t: 'remove', pid: p.id }); row.appendChild(b);
    }
    list.appendChild(row);
  }
  $('pcount').textContent = `(${S.players.length}/8)`;
  $('hostBar').style.display = S.isHost ? 'grid' : 'none';
  $('waitHint').style.display = S.isHost ? 'none' : 'block';
  $('btnStart').disabled = S.players.length < 2;
  $('btnStart').title = S.players.length < 2 ? 'Add at least 2 players. For solo play, add a bot.' : '';
  $('goal').value = String(S.goal);
  $('goal').disabled = S.phase !== 'lobby';
  updateQR();
}
function onMeta(m) {
  S.players = m.players; S.hostId = m.host; S.isHost = m.host === S.id; S.goal = m.goal; S.msg = m.msg;
  const was = S.phase; S.phase = m.phase;
  if (m.phase === 'count' && was !== 'count') { S.goUntil = 0; }
  if (m.phase === 'count' && !S.isHost) $('howto').style.display = 'none';
  if (m.phase === 'play' && was === 'count') S.goUntil = performance.now() + 900;
  // A remote player's own player id (for phone pairing) is the one this screen owns.
  if (!S.isHost) { const mine = S.players.find((p) => p.owner === S.id); if (mine) S.myPid = mine.id; }
  if (m.phase === 'lobby') { $('ui').classList.remove('off'); updateLobby(); }
  else { $('ui').classList.add('off'); }
  $('again').style.display = m.phase === 'over' && S.isHost ? 'flex' : 'none'; updateTouchUI(); document.body.classList.toggle('ingame', m.phase !== 'lobby');
}

/* ================================= keyboard ================================== */
const keys = new Set();
const KEYMAP = {
  kb1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', fire: ['Space'] },
  kb2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', fire: ['Enter', 'NumpadEnter'] },
};
addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  keys.add(e.code);
  if (!e.repeat && (e.code === 'KeyE' || e.code === 'Period')) {
    for (const p of localPlayers()) if ((e.code === 'KeyE' && (p.ctl === 'kb1' || p.ctl === 'kb')) || (e.code === 'Period' && (p.ctl === 'kb2' || p.ctl === 'kb'))) S.overview[p.id] = ((S.overview[p.id] || 0) + 1) % 4;
  }
  if (S.phase !== 'lobby' && S.phase !== 'menu' && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const lastIn = {};
function readKeys(ctl) {
  const sets = ctl === 'kb' ? [KEYMAP.kb1, KEYMAP.kb2] : [KEYMAP[ctl]];
  let thr = 0, turn = 0, fire = false;
  for (const k of sets) {
    if (keys.has(k.up)) thr += 1; if (keys.has(k.down)) thr -= 1;
    if (keys.has(k.left)) turn -= 1; if (keys.has(k.right)) turn += 1;
    if (k.fire.some((c) => keys.has(c))) fire = true;
  }
  if (ctl === 'kb' || ctl === 'kb1') { thr += TOUCH.thr; turn += TOUCH.turn; fire = fire || TOUCH.fire; }
  return { thr: clamp(thr, -1, 1), turn: clamp(turn, -1, 1), fire };
}
/* ---- touch controls (phones / tablets): left stick drives, right button fires ---- */
const TOUCH = { thr: 0, turn: 0, fire: false };
const isTouch = () => window.__forceTouch || (window.matchMedia && matchMedia('(pointer:coarse)').matches) || 'ontouchstart' in window;
function setupTouch() {
  const zone = $('tStick'), base = $('tBase'), knob = $('tKnob'), R = 62; let sid = null, ox = 0, oy = 0;
  const place = (el, x, y, sz) => { el.style.left = x - sz / 2 + 'px'; el.style.top = y - sz / 2 + 'px'; };
  zone.addEventListener('pointerdown', (e) => { if (sid !== null) return; sid = e.pointerId; zone.setPointerCapture(sid); const b = zone.getBoundingClientRect(); ox = e.clientX - b.left; oy = e.clientY - b.top; base.style.display = knob.style.display = 'block'; place(base, ox, oy, 130); place(knob, ox, oy, 56); });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== sid) return; const b = zone.getBoundingClientRect();
    let dx = e.clientX - b.left - ox, dy = e.clientY - b.top - oy; const d = Math.hypot(dx, dy); if (d > R) { dx *= R / d; dy *= R / d; }
    place(knob, ox + dx, oy + dy, 56); const f = (v) => (Math.abs(v) < 0.14 ? 0 : Math.sign(v) * (Math.abs(v) - 0.14) / 0.86);
    TOUCH.thr = f(-dy / R); TOUCH.turn = f(dx / R);
  });
  const end = (e) => { if (e.pointerId !== sid) return; sid = null; TOUCH.thr = TOUCH.turn = 0; base.style.display = knob.style.display = 'none'; };
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  const fb = $('tFire'); fb.addEventListener('pointerdown', (e) => { fb.setPointerCapture(e.pointerId); TOUCH.fire = true; fb.classList.add('down'); });
  const fe = () => { TOUCH.fire = false; fb.classList.remove('down'); }; fb.addEventListener('pointerup', fe); fb.addEventListener('pointercancel', fe);
  $('tView').addEventListener('pointerdown', () => { for (const p of localPlayers()) S.overview[p.id] = ((S.overview[p.id] || 0) + 1) % 4; });
}
setupTouch();
function updateTouchUI() { $('touch').style.display = isTouch() && S.phase !== 'lobby' && S.phase !== 'menu' ? 'block' : 'none'; }
function logInput(pid, thr, turn, now) {
  const lg = S.inlog[pid] || (S.inlog[pid] = []), l = lg[lg.length - 1];
  if (!l || l[1] !== thr || l[2] !== turn) lg.push([now, thr, turn]);
  while (lg.length > 2 && lg[1][0] < now - 4000) lg.shift();
}
setInterval(() => {
  if (S.phase === 'lobby' || S.phase === 'menu') return;
  const now = performance.now();
  for (const p of localPlayers()) {
    if (p.ctl !== 'kb1' && p.ctl !== 'kb2' && p.ctl !== 'kb') continue;
    const i = readKeys(p.ctl), s = `${i.thr}|${i.turn}|${i.fire}`, l = lastIn[p.id];
    if (!l || l.s !== s || now - l.t > 400) { lastIn[p.id] = { s, t: now }; send({ t: 'in', pid: p.id, ...i }); }
    logInput(p.id, i.thr, i.turn, now);
  }
}, 33);

/* ================================== audio ==================================== */
let AC = null, master = null, noiseBuf = null, eng = null, sfxGain = null;
function audioInit() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const comp = AC.createDynamicsCompressor(); master = AC.createGain(); master.gain.value = 0.9;
    master.connect(comp); comp.connect(AC.destination); sfxGain = AC.createGain(); sfxGain.gain.value = CFG.sfx / 100; sfxGain.connect(master);
    const len = AC.sampleRate * 1.5; noiseBuf = AC.createBuffer(1, len, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const o1 = AC.createOscillator(), o2 = AC.createOscillator(), f = AC.createBiquadFilter(), g = AC.createGain();
    o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = 46; o2.frequency.value = 69; f.type = 'lowpass'; f.frequency.value = 240; g.gain.value = 0;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(sfxGain); o1.start(); o2.start();
    eng = { o1, o2, f, g }; setTimeout(() => Music.start(), 0);
  } catch (e) { AC = null; }
}
function outNode(pan) {
  const g = AC.createGain();
  if (AC.createStereoPanner) { const p = AC.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); p.connect(sfxGain); } else g.connect(sfxGain);
  return g;
}
function noiseBurst(vol, pan, dur, f0, f1, type = 'lowpass', delay = 0) {
  if (!AC || vol <= 0.002) return;
  const t = AC.currentTime + delay, src = AC.createBufferSource(), f = AC.createBiquadFilter(), g = outNode(pan);
  src.buffer = noiseBuf; f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); src.start(t, Math.random()); src.stop(t + dur + 0.05);
}
function osc(type, f0, f1, dur, vol, pan = 0, delay = 0) {
  if (!AC || vol <= 0.002) return;
  const t = AC.currentTime + delay, o = AC.createOscillator(), g = outNode(pan);
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); o.start(t); o.stop(t + dur + 0.05);
}
const SFX = {
  fire(v, p) { noiseBurst(0.55 * v, p, 0.3, 2600, 260); osc('sine', 150, 36, 0.38, 0.8 * v, p); osc('square', 900, 110, 0.07, 0.14 * v, p); noiseBurst(0.12 * v, p, 0.5, 700, 120, 'lowpass', 0.05); },
  ricochet(v, p) { osc('triangle', 2300, 1500, 0.22, 0.2 * v, p); osc('sine', 3400, 2700, 0.16, 0.09 * v, p); noiseBurst(0.2 * v, p, 0.06, 6000, 3000, 'highpass'); osc('sine', 190, 60, 0.14, 0.45 * v, p); noiseBurst(0.3 * v, p, 0.12, 2200, 300); },
  explode(v, p) { osc('sine', 60, 20, 1.4, 1.0 * v, p); noiseBurst(0.5 * v, p, 1.6, 900, 60); noiseBurst(1.0 * v, p, 1.0, 1900, 80); osc('sine', 85, 26, 0.95, 1.0 * v, p); osc('sawtooth', 320, 48, 0.45, 0.22 * v, p); noiseBurst(0.18 * v, p, 0.55, 4000, 900, 'highpass', 0.12); },
  pickup(v, p) { [620, 830, 1120].forEach((f, i) => osc('sine', f, f * 1.02, 0.1, 0.16 * v, p, i * 0.08)); },
  shield(v, p) { osc('triangle', 1300, 260, 0.3, 0.2 * v, p); noiseBurst(0.12 * v, p, 0.25, 7000, 2000, 'highpass'); },
  lock(v, p) { osc('square', 900, 1400, 0.09, 0.12 * v, p); osc('square', 900, 1400, 0.09, 0.12 * v, p, 0.14); },
  click() { osc('square', 520, 800, 0.05, 0.07); osc('sine', 1040, 1040, 0.05, 0.05); },
  back() { osc('square', 440, 260, 0.07, 0.07); },
  beep(f) { osc('square', f, f, 0.13, 0.12); },
  go() { osc('square', 880, 880, 0.35, 0.14); osc('sine', 1320, 1320, 0.35, 0.1); },
  heart() { osc('sine', 78, 42, 0.14, 0.6); osc('sine', 66, 38, 0.14, 0.42, 0, 0.17); },
  missile(v, p) { noiseBurst(0.5 * v, p, 0.7, 500, 5000, 'bandpass'); osc('sawtooth', 160, 520, 0.6, 0.18 * v, p); },
  mega(v, p) { osc('sine', 110, 28, 0.6, 0.9 * v, p); noiseBurst(0.5 * v, p, 0.4, 1500, 150); osc('square', 400, 90, 0.1, 0.14 * v, p); },
  burst(v, p) { noiseBurst(1.0 * v, p, 0.9, 3500, 200); osc('sine', 95, 24, 0.9, 1.0 * v, p); for (let i = 0; i < 6; i++) noiseBurst(0.22 * v, p, 0.12, 6000, 1800, 'highpass', 0.05 + i * 0.07); },
  thunk(v, p) { osc('sine', 130, 60, 0.12, 0.35 * v, p); noiseBurst(0.18 * v, p, 0.08, 1500, 300); },
  win() { [523, 659, 784, 1047].forEach((f, i) => osc('triangle', f, f, 0.22, 0.16, 0, i * 0.13)); },
};

/* ---- procedural military march music ---- */
const Music = (() => {
  const mv = () => CFG.music / 100 * 0.8; let on = true, timer = null, step = 0, nextT = 0, gain = null, started = false;
  const BPM = 112, SP = 60 / BPM / 4, ROOTS = [0, -4, -2, -5], TRI = [[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 3, 7]];
  const hz = (semi) => 55 * Math.pow(2, semi / 12);
  const nz = (t, dur, vol, f0, f1, type) => {
    const src = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    src.buffer = noiseBuf; f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); src.connect(f); f.connect(g); g.connect(gain); src.start(t, Math.random()); src.stop(t + dur + 0.05);
  };
  const tone = (t, type, f, dur, vol, lp, att = 0.005) => {
    const o = AC.createOscillator(), fl = AC.createBiquadFilter(), g = AC.createGain();
    o.type = type; o.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = lp || 4000;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + att); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(fl); fl.connect(g); g.connect(gain); o.start(t); o.stop(t + dur + 0.05);
  };
  const kick = (t) => { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.18); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28); o.connect(g); g.connect(gain); o.start(t); o.stop(t + 0.3); };
  const snare = (t, v = 0.5) => { nz(t, 0.16, v, 5000, 1500, 'bandpass'); tone(t, 'triangle', 190, 0.09, v * 0.5, 1500); };
  function play(i, t) {
    const bar = Math.floor(i / 16) % 4, k = i % 16, fight = S.phase === 'play' || S.phase === 'count';
    if (k === 0 || k === 8 || (fight && k === 10)) kick(t);
    if (k === 4 || k === 12) snare(t, 0.55);
    if (fight && (k === 14 || (bar === 3 && k >= 12))) snare(t, 0.3);
    if (fight && k % 2 === 0) nz(t, 0.04, 0.1, 9000, 6000, 'highpass');
    if (!fight && k % 4 === 2) nz(t, 0.03, 0.05, 9000, 6000, 'highpass');
    if ([0, 3, 6, 8, 11, 14].includes(k)) tone(t, 'sawtooth', hz(ROOTS[bar]) * (fight && k === 14 ? 2 : 1), SP * 2.4, 0.2, 380);
    if (k === 0 || k === 6 || (fight && k === 10)) for (const n of TRI[bar]) { tone(t, 'sawtooth', hz(ROOTS[bar] + 12 + n) * 1.003, k === 0 ? SP * 7 : SP * 2.5, 0.05, 1300, 0.03); tone(t, 'square', hz(ROOTS[bar] + 12 + n) * 0.997, k === 0 ? SP * 7 : SP * 2.5, 0.025, 1100, 0.03); }
    if (fight && k === 0 && bar % 2 === 1) tone(t, 'sawtooth', hz(ROOTS[bar] + 31), SP * 6, 0.035, 2200, 0.04);
  }
  function tick() { if (!AC || !on) return; while (nextT < AC.currentTime + 0.2) { play(step++, nextT); nextT += SP; } }
  return {
    start() { if (started || !AC) return; started = true; gain = AC.createGain(); gain.gain.value = on ? mv() : 0; gain.connect(master); nextT = AC.currentTime + 0.1; timer = setInterval(tick, 40); },
    setVol() { if (gain && on) gain.gain.setTargetAtTime(mv(), AC.currentTime, 0.05); },
    toggle() { on = !on; if (gain) gain.gain.setTargetAtTime(on ? mv() : 0, AC.currentTime, 0.05); if (on && AC) nextT = AC.currentTime + 0.1; const b = document.getElementById('mute'); if (b) b.textContent = on ? '♪' : '✕'; b.title = on ? 'Music on' : 'Music off'; return on; },
    duck(v) { if (gain && on) gain.gain.setTargetAtTime(v, AC.currentTime, 0.2); },
  };
})();
function listener() {
  const p = localPlayers()[0], v = p && S.views[p.id];
  if (v) return v;
  return S.round ? { x: S.round.W / 2, z: S.round.H / 2, h: 0 } : { x: 0, z: 0, h: 0 };
}
function spat(x, z) {
  const L = listener(), dx = x - L.x, dz = z - L.z, d = Math.hypot(dx, dz) || 1;
  const vol = Math.pow(clamp(1 - d / 75, 0.07, 1), 1.3);
  const pan = (dx * -Math.sin(L.h) + dz * Math.cos(L.h)) / d * 0.9;
  return [vol, pan];
}
function engineUpdate(speed) {
  if (!AC || !eng) return;
  const t = AC.currentTime, s = clamp(speed, 0, 1.5);
  eng.g.gain.setTargetAtTime(S.phase === 'play' ? 0.03 + 0.09 * Math.min(1, s) : 0, t, 0.08);
  eng.o1.frequency.setTargetAtTime(44 + s * 40, t, 0.1); eng.o2.frequency.setTargetAtTime(66 + s * 60, t, 0.1);
  eng.f.frequency.setTargetAtTime(210 + s * 260, t, 0.1);
}

/* ================================== three.js ================================= */
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const HAZE = '#f3dca8';
const scene = new THREE.Scene();
scene.background = new THREE.Color(HAZE);
scene.fog = new THREE.Fog(HAZE, 85, 340);
const hemi = new THREE.HemisphereLight('#cfe6ff', '#d9a95a', 1.0); scene.add(hemi); let skyDome = null;
const sun = new THREE.DirectionalLight('#fff0cc', 1.0);
sun.position.set(100, 150, 90); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 80, bottom: -80, near: 10, far: 400 }); sun.shadow.bias = -0.0006;
scene.add(sun); scene.add(sun.target);
const world = new THREE.Group(); scene.add(world);
let qLow = !!(window.__forceTouch || (window.matchMedia && matchMedia('(pointer:coarse)').matches));   // phones start in the light mode
const qIsLow = () => CFG.quality === 'low' || (CFG.quality === 'auto' && qLow);
let fw = 0, fh = 0, fpr = 0;
function fitRenderer(W, H) { const pr = renderer.getPixelRatio(); if (W !== fw || H !== fh || pr !== fpr) { renderer.setSize(W, H, false); fw = W; fh = H; fpr = pr; } }
function applyQuality() {
  const q = CFG.quality, low = q === 'low' || (q === 'auto' && qLow);
  renderer.setPixelRatio(low ? 1 : Math.min(devicePixelRatio || 1, q === 'high' ? 2 : 1.5)); fpr = -1;
  if (renderer.shadowMap.enabled === low) { renderer.shadowMap.enabled = !low; scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => (m.needsUpdate = true)); }); }
}
applyQuality();
let fpsAcc = 0, fpsN = 0;
const camera = new THREE.PerspectiveCamera(70, 1, 0.3, 1600);
const srgb = (t) => { if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t; };
function cvs(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
const rnd = (a, b) => a + Math.random() * (b - a);

/* cartoon (toon) shading: 3 flat light bands */
const toonGrad = (() => { const d = new THREE.DataTexture(new Uint8Array([95, 165, 255]), 3, 1, THREE.RedFormat); d.minFilter = d.magFilter = THREE.NearestFilter; d.needsUpdate = true; return d; })();
const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: toonGrad, ...extra });

/* sky dome: deep blue to warm desert haze, painted clouds */
(function sky() {
  const [c, x] = cvs(1024, 512);
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#2a7fdc'); g.addColorStop(0.32, '#5fb0ee'); g.addColorStop(0.5, '#a9d8f5'); g.addColorStop(0.62, '#f6e2b0'); g.addColorStop(1, '#f3dca8');
  x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 30; i++) {
    const cx = 40 + Math.random() * 640, cy = 90 + Math.random() * 110, r = 24 + Math.random() * 46;
    for (let k = 0; k < 5; k++) { const ox = cx + k * r * 0.6, oy = cy + (Math.random() - 0.5) * 14, rr_ = r * (0.7 + Math.random() * 0.5); const gg = x.createRadialGradient(ox, oy, 2, ox, oy, rr_); gg.addColorStop(0, 'rgba(255,255,255,.9)'); gg.addColorStop(0.6, 'rgba(255,255,255,.5)'); gg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gg; x.fillRect(ox - rr_, oy - rr_, rr_ * 2, rr_ * 2); }
  }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.MeshBasicMaterial({ map: srgb(new THREE.CanvasTexture(c)), side: THREE.BackSide, fog: false, depthWrite: false }));
  dome.renderOrder = -1; scene.add(dome); skyDome = dome;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ color: '#dcae62' }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.15; ground.receiveShadow = true; scene.add(ground);
})();

function sandTexture() {
  const [c, x] = cvs(256, 256);
  x.fillStyle = '#e6bd72'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 14; i++) { x.strokeStyle = i % 2 ? 'rgba(200,140,60,.22)' : 'rgba(255,230,160,.22)'; x.lineWidth = 3 + Math.random() * 4; x.beginPath(); const y0 = Math.random() * 256; x.moveTo(0, y0); for (let k = 0; k <= 256; k += 32) x.lineTo(k, y0 + Math.sin(k / 40 + i) * 8); x.stroke(); }
  for (let i = 0; i < 4500; i++) { x.fillStyle = Math.random() < 0.5 ? 'rgba(255,240,190,.55)' : 'rgba(160,100,40,.4)'; x.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  for (let i = 0; i < 10; i++) { x.fillStyle = 'rgba(120,80,40,.5)'; x.beginPath(); x.ellipse(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 3, 1.5 + Math.random() * 2, 0, 0, 6.28); x.fill(); }
  const t = srgb(new THREE.CanvasTexture(c)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function stoneTexture() {
  const [c, x] = cvs(256, 256);
  x.fillStyle = '#7b7e72'; x.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 2; r++) for (let q = 0; q < 2; q++) {
    const px = q * 128, py = r * 118, w = 128, h = 118, l = 50 + Math.random() * 8;
    x.fillStyle = `hsl(${68 + Math.random() * 14},9%,${l}%)`; x.fillRect(px + 3, py + 3, w - 6, h - 6);
    x.fillStyle = 'rgba(255,255,240,.18)'; x.fillRect(px + 3, py + 3, w - 6, 5); x.fillRect(px + 3, py + 3, 5, h - 6);
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(px + 3, py + h - 9, w - 6, 6); x.fillRect(px + w - 9, py + 3, 6, h - 6);
    for (let k = 0; k < 260; k++) { x.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.13)' : 'rgba(0,0,0,.13)'; x.fillRect(px + 6 + Math.random() * (w - 12), py + 6 + Math.random() * (h - 12), 2, 2); }
    for (let k = 0; k < 3; k++) { const sx = px + 12 + Math.random() * (w - 24), g = x.createLinearGradient(0, py, 0, py + h); g.addColorStop(0, 'rgba(70,45,25,0)'); g.addColorStop(0.5, 'rgba(70,45,25,.22)'); g.addColorStop(1, 'rgba(40,30,20,.05)'); x.fillStyle = g; x.fillRect(sx, py + 6, 3 + Math.random() * 4, h - 12); }
    for (const [bx, by] of [[px + 13, py + 13], [px + w - 13, py + 13], [px + 13, py + h - 17], [px + w - 13, py + h - 17]]) { x.fillStyle = '#3f413a'; x.beginPath(); x.arc(bx, by, 4.5, 0, 6.28); x.fill(); x.fillStyle = 'rgba(255,255,255,.35)'; x.beginPath(); x.arc(bx - 1.2, by - 1.2, 1.6, 0, 6.28); x.fill(); }
    if (Math.random() < 0.6) { const bx = px + 25 + Math.random() * 80, by = py + 25 + Math.random() * 60; x.fillStyle = 'rgba(20,20,18,.6)'; x.beginPath(); x.arc(bx, by, 4, 0, 6.28); x.fill(); x.strokeStyle = 'rgba(230,230,220,.5)'; x.lineWidth = 1.5; x.stroke(); x.strokeStyle = 'rgba(30,30,25,.4)'; x.beginPath(); x.moveTo(bx, by); x.lineTo(bx + 9, by + 11); x.moveTo(bx, by); x.lineTo(bx - 8, by + 6); x.stroke(); }
  }
  x.fillStyle = 'rgba(20,20,18,.55)'; x.fillRect(0, 120, 256, 3); x.fillRect(125, 0, 4, 236);
  x.save(); x.beginPath(); x.rect(0, 236, 256, 20); x.clip(); x.fillStyle = '#d9b21f'; x.fillRect(0, 236, 256, 20); x.fillStyle = '#1d1d1a';
  for (let k = -2; k < 20; k++) { x.beginPath(); x.moveTo(k * 20, 256); x.lineTo(k * 20 + 10, 256); x.lineTo(k * 20 + 30, 236); x.lineTo(k * 20 + 20, 236); x.fill(); } x.restore();
  x.fillStyle = 'rgba(235,235,220,.5)'; x.font = '700 14px monospace'; x.fillText('B-' + (10 + Math.floor(Math.random() * 89)), 20, 112);
  const t = srgb(new THREE.CanvasTexture(c)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function camoTexture() {
  const [c, x] = cvs(128, 128);
  x.fillStyle = '#d4d4d4'; x.fillRect(0, 0, 128, 128);
  for (const [col, n] of [['#a6a6a6', 9], ['#7c7c7c', 7], ['#5c5c5c', 5]]) for (let i = 0; i < n; i++) { x.fillStyle = col; x.beginPath(); const cx = Math.random() * 128, cy = Math.random() * 128; for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28, r = 12 + Math.random() * 18; x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.7); } x.closePath(); x.fill(); }
  const t = srgb(new THREE.CanvasTexture(c)); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function plankTexture() {
  const [c, x] = cvs(128, 128);
  x.fillStyle = '#7a4a22'; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 4; i++) { x.fillStyle = `hsl(${24 + Math.random() * 6},55%,${34 + Math.random() * 10}%)`; x.fillRect(0, i * 32 + 2, 128, 28); x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, i * 32 + 30, 128, 2); for (let k = 0; k < 5; k++) { x.fillStyle = 'rgba(40,20,5,.3)'; x.fillRect(Math.random() * 120, i * 32 + 6 + Math.random() * 20, 18, 1.5); } }
  return srgb(new THREE.CanvasTexture(c));
}
function treadTexture() {
  const [c, x] = cvs(64, 32);
  x.fillStyle = '#26262c'; x.fillRect(0, 0, 64, 32);
  for (let i = 0; i < 8; i++) { x.fillStyle = '#44444c'; x.fillRect(i * 8 + 1, 2, 5, 28); x.fillStyle = '#62626c'; x.fillRect(i * 8 + 1, 2, 5, 3); }
  const t = srgb(new THREE.CanvasTexture(c)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 1);
  return t;
}
function glowTexture() {
  const [c, x] = cvs(64, 64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
const floorTex = sandTexture(), stoneTex = stoneTexture(), treadBase = treadTexture(), glowTex = glowTexture();
const wallSideMat = toon('#ffffff', { map: stoneTex, vertexColors: true, side: THREE.DoubleSide });
const wallTopMat = toon('#7a8068', { side: THREE.DoubleSide }), camoTex = camoTexture();

function wallGeometries(rects) {
  const S_ = { p: [], n: [], u: [], c: [], i: [] }, T_ = { p: [], n: [], i: [] };
  let vr = 1;
  const quad = (g, ps, n, uvs, cols) => {
    const base = g.p.length / 3;
    ps.forEach((p, k) => { g.p.push(p[0], p[1], p[2]); g.n.push(n[0], n[1], n[2]); if (uvs) g.u.push(uvs[k][0], uvs[k][1]); if (cols) g.c.push(cols[k] * vr, cols[k] * vr, cols[k] * vr); });
    g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const H = WALL_H, K = 4;
  for (const r of rects) {
    const { x0, x1, z0, z1 } = r, dx = x1 - x0, dz = z1 - z0; vr = 0.84 + ((Math.sin(x0 * 12.9898 + z0 * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.16;
    quad(S_, [[x1, 0, z1], [x1, 0, z0], [x1, H, z0], [x1, H, z1]], [1, 0, 0], [[z1 / K, 0], [z0 / K, 0], [z0 / K, H / K], [z1 / K, H / K]], [0.7, 0.7, 1, 1]);
    quad(S_, [[x0, 0, z0], [x0, 0, z1], [x0, H, z1], [x0, H, z0]], [-1, 0, 0], [[z0 / K, 0], [z1 / K, 0], [z1 / K, H / K], [z0 / K, H / K]], [0.7, 0.7, 1, 1]);
    quad(S_, [[x0, 0, z1], [x1, 0, z1], [x1, H, z1], [x0, H, z1]], [0, 0, 1], [[x0 / K, 0], [x1 / K, 0], [x1 / K, H / K], [x0 / K, H / K]], [0.7, 0.7, 1, 1]);
    quad(S_, [[x1, 0, z0], [x0, 0, z0], [x0, H, z0], [x1, H, z0]], [0, 0, -1], [[x1 / K, 0], [x0 / K, 0], [x0 / K, H / K], [x1 / K, H / K]], [0.7, 0.7, 1, 1]);
    quad(T_, [[x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1]], [0, 1, 0], null, null);
  }
  const mk = (g, withUV) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
    if (withUV) { geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.u, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3)); }
    geo.setIndex(g.i); return geo;
  };
  return [mk(S_, true), mk(T_, false)];
}

const THEMES = [
  { haze: '#f3dca8', dome: '#ffffff', sun: '#fff0cc', hs: '#cfe6ff', hg: '#d9a95a', near: 85, far: 340 },
  { haze: '#f2a36e', dome: '#ffb98c', sun: '#ff9a55', hs: '#ffc9a0', hg: '#b5603a', near: 70, far: 320 },
  { haze: '#cdb48f', dome: '#d9c4a2', sun: '#f1ddb8', hs: '#e6d2b0', hg: '#b89a68', near: 38, far: 210 },
  { haze: '#c4d3ea', dome: '#b9c9ff', sun: '#ffe0bd', hs: '#c8d8ff', hg: '#c9a574', near: 80, far: 330 },
];
function applyTheme(t) {
  scene.background.set(t.haze); scene.fog.color.set(t.haze); scene.fog.near = t.near; scene.fog.far = t.far;
  if (skyDome) skyDome.material.color.set(t.dome);
  sun.color.set(t.sun); hemi.color.set(t.hs); hemi.groundColor.set(t.hg);
}
let mini = null;
function buildWorld(m) {
  applyTheme(THEMES[(m.rects.length * 7 + Math.floor(m.W)) % THEMES.length]);
  S.round = { W: m.W, H: m.H, C: m.C, rects: m.rects.map((r) => ({ x0: r[0], z0: r[1], x1: r[2], z1: r[3] })) };
  S.snaps = []; S.trails = {}; S.pings = {}; S.views = {}; S.lastBl = new Map(); S.aim = {};
  for (const m2 of bulletMeshes.values()) scene.remove(m2); bulletMeshes.clear();
  for (const m2 of crateMeshes.values()) scene.remove(m2); crateMeshes.clear();
  for (const f of fx) { scene.remove(f.s); f.s.material.dispose(); } fx.length = 0;
  for (const p of parts) scene.remove(p.m); parts.length = 0;
  world.clear();
  const { W, H, C, rects } = S.round;
  buildScenery(W, H);
  floorTex.repeat.set((W + 54) / C, (H + 54) / C);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 54, H + 54), new THREE.MeshLambertMaterial({ map: floorTex }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, 0, H / 2); floor.receiveShadow = true; world.add(floor);
  // soft contact shadow baked next to every wall
  const sc = 12, [ac, ax] = cvs(Math.ceil((W + 20) * sc), Math.ceil((H + 20) * sc));
  for (let i = 10; i >= 1; i--) { ax.fillStyle = 'rgba(0,0,0,0.05)'; const e = i * 0.16 * sc; for (const k of rects) ax.fillRect((k.x0 + 10) * sc - e, (k.z0 + 10) * sc - e, (k.x1 - k.x0) * sc + 2 * e, (k.z1 - k.z0) * sc + 2 * e); }
  ax.strokeStyle = 'rgba(70,50,25,0.07)'; ax.lineWidth = 2;
  for (let gx = 0; gx <= W; gx += C) { ax.beginPath(); ax.moveTo((gx + 10) * sc, 10 * sc); ax.lineTo((gx + 10) * sc, (H + 10) * sc); ax.stroke(); }
  for (let gz = 0; gz <= H; gz += C) { ax.beginPath(); ax.moveTo(10 * sc, (gz + 10) * sc); ax.lineTo((W + 10) * sc, (gz + 10) * sc); ax.stroke(); }
  for (let i = 0; i < 70; i++) { const cx = (10 + Math.random() * W) * sc, cz = (10 + Math.random() * H) * sc, r = (0.5 + Math.random() * 1.6) * sc, g = ax.createRadialGradient(cx, cz, 0, cx, cz, r); g.addColorStop(0, 'rgba(40,28,16,.22)'); g.addColorStop(1, 'rgba(40,28,16,0)'); ax.fillStyle = g; ax.fillRect(cx - r, cz - r, r * 2, r * 2); }
  ax.strokeStyle = 'rgba(60,40,20,.28)'; ax.lineWidth = 1.5;
  for (let i = 0; i < 40; i++) { let cx = (10 + Math.random() * W) * sc, cz = (10 + Math.random() * H) * sc; ax.beginPath(); ax.moveTo(cx, cz); for (let k = 0; k < 5; k++) { cx += (Math.random() - 0.5) * 1.6 * sc; cz += (Math.random() - 0.5) * 1.6 * sc; ax.lineTo(cx, cz); } ax.stroke(); }
  const ao = new THREE.Mesh(new THREE.PlaneGeometry(W + 20, H + 20), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(ac), transparent: true, depthWrite: false }));
  ao.rotation.x = -Math.PI / 2; ao.position.set(W / 2, 0.03, H / 2); world.add(ao);
  const [sideGeo, topGeo] = wallGeometries(rects);
  const sides = new THREE.Mesh(sideGeo, wallSideMat), tops = new THREE.Mesh(topGeo, wallTopMat);
  sides.castShadow = sides.receiveShadow = true; tops.castShadow = tops.receiveShadow = true;
  world.add(sides, tops);
  sun.target.position.set(W / 2, 0, H / 2); sun.position.set(W / 2 + 70, 140, H / 2 + 60);
  mini = document.createElement('canvas'); const s = 4; mini.width = W * s; mini.height = H * s;
  const x = mini.getContext('2d'); x.fillStyle = '#e8f1ff';
  for (const k of rects) x.fillRect(k.x0 * s, k.z0 * s, Math.max(2, (k.x1 - k.x0) * s), Math.max(2, (k.z1 - k.z0) * s));
}

/* ----------------------------- tanks / shells / fx ----------------------------- */
const tankMeshes = new Map(), bulletMeshes = new Map(), crateMeshes = new Map(), parts = [], fx = [];
const shellBodyGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.6, 10), shellNoseGeo = new THREE.ConeGeometry(0.15, 0.3, 10);
const shellBodyMat = new THREE.MeshLambertMaterial({ color: '#e0a93d', emissive: '#7a4a00' }), shellNoseMat = new THREE.MeshBasicMaterial({ color: '#fff0b8' });
const haloMat = new THREE.SpriteMaterial({ map: glowTex, color: '#ffb347', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 });
const debrisGeo = new THREE.BoxGeometry(0.55, 0.35, 0.45);

function addFx(o) {
  if (fx.length > (qIsLow() ? 70 : 170)) return;
  const mat = new THREE.SpriteMaterial({ map: glowTex, color: o.color, transparent: true, depthWrite: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: o.op ?? 1 });
  const s = new THREE.Sprite(mat); s.position.set(o.x, o.y, o.z); s.scale.set(o.size, o.size, 1); scene.add(s);
  fx.push({ s, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, life: o.life, max: o.life, size: o.size, grow: o.grow || 0, op: o.op ?? 1, drag: o.drag || 0 });
}
function updateFx(dt) {
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i]; f.life -= dt;
    if (f.life <= 0) { scene.remove(f.s); f.s.material.dispose(); fx.splice(i, 1); continue; }
    const k = 1 - f.life / f.max, dm = Math.max(0, 1 - f.drag * dt);
    f.vx *= dm; f.vy *= dm; f.vz *= dm;
    f.s.position.x += f.vx * dt; f.s.position.y += f.vy * dt; f.s.position.z += f.vz * dt;
    const sz = Math.max(0.05, f.size + f.grow * k); f.s.scale.set(sz, sz, 1); f.s.material.opacity = f.op * (1 - k) * (1 - k * 0.3);
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.life -= dt * 0.9; p.vy -= 26 * dt;
    p.m.position.x += p.vx * dt; p.m.position.y = Math.max(0.25, p.m.position.y + p.vy * dt); p.m.position.z += p.vz * dt;
    p.m.rotation.x += p.rx * dt; p.m.rotation.z += p.rz * dt;
    if (p.m.position.y <= 0.26) { p.vx *= 0.9; p.vz *= 0.9; p.vy = Math.abs(p.vy) * 0.25; }
    if (p.life <= 0) { scene.remove(p.m); p.m.material.dispose(); parts.splice(i, 1); }
  }
}
function sparks(x, y, z, n, color) {
  for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, sp = 3 + Math.random() * 8; addFx({ x, y, z, vx: Math.cos(a) * sp, vy: 2 + Math.random() * 6, vz: Math.sin(a) * sp, life: 0.35 + Math.random() * 0.25, size: 0.5, grow: -0.4, color, add: true, drag: 1.5 }); }
}
function explode(x, z, color) {
  const sc = new THREE.Mesh(new THREE.CircleGeometry(2.8, 22), new THREE.MeshBasicMaterial({ color: '#17110b', transparent: true, opacity: 0.5, depthWrite: false }));
  sc.rotation.x = -Math.PI / 2; sc.position.set(x, 0.07, z); world.add(sc);
  addFx({ x, y: 0.6, z, life: 0.55, size: 2, grow: 20, color: '#fff0c0', add: true, op: 0.55 });
  for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28; addFx({ x, y: 0.7, z, vx: Math.cos(a) * 9, vz: Math.sin(a) * 9, vy: 0.8, life: 0.9, size: 1.6, grow: 3.5, color: '#d8c59a', op: 0.5, drag: 2 }); }
  addFx({ x, y: 1.6, z, life: 0.25, size: 7, grow: 5, color: '#fff3c4', add: true });
  for (let i = 0; i < 5; i++) addFx({ x: x + (Math.random() - 0.5) * 2, y: 1.4 + Math.random(), z: z + (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3, life: 0.6 + Math.random() * 0.3, size: 3, grow: 6, color: '#ff8a1f', add: true, drag: 1 });
  for (let i = 0; i < 8; i++) addFx({ x: x + (Math.random() - 0.5) * 2, y: 1.5, z: z + (Math.random() - 0.5) * 2, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, vz: (Math.random() - 0.5) * 3, life: 1.6 + Math.random(), size: 2.5, grow: 5, color: '#2a2a2a', op: 0.55, drag: 0.6 });
  sparks(x, 1.5, z, 18, '#ffcf6b');
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(debrisGeo, new THREE.MeshLambertMaterial({ color: i % 3 ? color : '#2b2b30', transparent: true }));
    m.position.set(x, 1.5, z); const a = Math.random() * 6.28, sp = 4 + Math.random() * 9;
    parts.push({ m, vx: Math.cos(a) * sp, vy: 6 + Math.random() * 9, vz: Math.sin(a) * sp, rx: Math.random() * 10, rz: Math.random() * 10, life: 2.4 }); scene.add(m);
  }
}

function markerSprite(color, name) {
  const [c, x] = cvs(256, 176);
  x.font = '700 38px system-ui,sans-serif'; x.textAlign = 'center';
  const w = Math.min(240, x.measureText(name).width + 36);
  x.fillStyle = 'rgba(10,20,20,.72)'; x.beginPath(); x.roundRect(128 - w / 2, 6, w, 54, 14); x.fill();
  x.fillStyle = '#fff'; x.fillText(name, 128, 46);
  x.fillStyle = color; x.strokeStyle = '#fff'; x.lineWidth = 8;
  x.beginPath(); x.moveTo(128, 168); x.lineTo(84, 84); x.lineTo(172, 84); x.closePath(); x.stroke(); x.fill();
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: srgb(new THREE.CanvasTexture(c)), transparent: true, fog: false }));
  sp.scale.set(5.6, 3.85, 1); sp.position.y = 7.2;
  return sp;
}
/* ---- geometry baker: merges many small parts into few meshes (keeps draw calls low) ---- */
function makeBaker() {
  const groups = new Map(), out = { p: [], i: [] };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const pushGeo = (acc, g, full) => {
    const pos = g.attributes.position, base = acc.p.length / 3;
    for (let i = 0; i < pos.count; i++) {
      acc.p.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      if (full) { const n = g.attributes.normal, u = g.attributes.uv; acc.n.push(n.getX(i), n.getY(i), n.getZ(i)); acc.u.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0); }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) acc.i.push(base + g.index.getX(i)); else for (let i = 0; i < pos.count; i++) acc.i.push(base + i);
  };
  const mat4 = (o) => { const [x, y, z] = o.p || [0, 0, 0], [rx, ry, rz] = o.r || [0, 0, 0], [sx, sy, sz] = o.s || [1, 1, 1]; return m4.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), sc.set(sx, sy, sz)).clone(); };
  const geoOf = (a) => a;
  return {
    add(geo, mat, o = {}) {
      const M = mat4(o);
      if (mat) {
        let acc = groups.get(mat); if (!acc) { acc = { p: [], n: [], u: [], i: [] }; groups.set(mat, acc); }
        const g = geo.clone(); g.applyMatrix4(M); pushGeo(acc, g, true);
      }
      if (o.o !== false) { const go = geo.clone(); go.scale(o.k || 1.08, o.k || 1.08, o.k || 1.08); go.applyMatrix4(M); pushGeo(out, go, false); }
    },
    build(parent, cast = true, outlineMat = null) {
      const meshes = [];
      for (const [mat, acc] of groups) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(acc.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(acc.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(acc.u, 2));
        g.setIndex(new THREE.BufferAttribute(new Uint32Array(acc.i), 1));
        const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = cast; parent.add(m); meshes.push(m);
      }
      if (outlineMat && out.p.length) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out.p, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(out.i), 1));
        const m = new THREE.Mesh(g, outlineMat); parent.add(m); meshes.push(m);
      }
      return meshes;
    },
  };
}
const outlineMat = new THREE.MeshBasicMaterial({ color: '#1b120c', side: THREE.BackSide });

/* ------------------------------ desert scenery ------------------------------- */
let sceneryBuilt = false;
function buildScenery(W, H) {
  if (sceneryBuilt) return; sceneryBuilt = true;
  const bk = makeBaker();
  const sand = toon('#e9bf74'), sand2 = toon('#d9a65c'), trunk = toon('#8a5a2b'), leaf = toon('#3f9a45'), leaf2 = toon('#2f7f3a'), stone = toon('#d9b88a'), stone2 = toon('#b8946a'), dark = toon('#3b2a1e'), wood = toon('#8c5a2c'), rust = toon('#b8452e'), metal = toon('#8e969f');
  const cx = W / 2, cz = H / 2;
  const sph = new THREE.SphereGeometry(1, 20, 12), box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 14), cone = new THREE.ConeGeometry(1, 1, 8);
  // dunes
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * 6.283 + rnd(-0.1, 0.1), r = 120 + rnd(0, 140), s = rnd(35, 80);
    bk.add(sph, i % 3 ? sand : sand2, { p: [cx + Math.cos(a) * r * 1.2, -s * 0.08, cz + Math.sin(a) * r], s: [s * 1.6, s * 0.28, s], r: [0, rnd(0, 3), 0], o: false });
  }
  // palm trees
  const palm = (x, z, hgt, lean) => {
    const segs = 5; let px = x, pz = z, py = 0; const dirx = Math.cos(lean), dirz = Math.sin(lean);
    for (let k = 0; k < segs; k++) {
      const len = hgt / segs, tilt = 0.12;
      bk.add(cyl, trunk, { p: [px + dirx * len * 0.25, py + len / 2, pz + dirz * len * 0.25], s: [0.9 - k * 0.08, len * 1.05, 0.9 - k * 0.08], o: false });
      px += dirx * len * 0.5 * tilt * 4; pz += dirz * len * 0.5 * tilt * 4; py += len;
    }
    for (let l = 0; l < 9; l++) {
      const a = (l / 9) * 6.283;
      bk.add(cone, l % 2 ? leaf : leaf2, { p: [px + Math.cos(a) * 3.2, py - 0.6, pz + Math.sin(a) * 3.2], r: [Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15], s: [1.0, 7, 0.28], o: false });
    }
    bk.add(sph, trunk, { p: [px, py - 0.2, pz], s: [0.9, 0.9, 0.9], o: false });
  };
  for (let i = 0; i < 20; i++) { const a = rnd(0, 6.283), r = 70 + rnd(0, 80); palm(cx + Math.cos(a) * r * 1.35, cz + Math.sin(a) * r * 1.05, rnd(10, 18), rnd(0, 6.283)); }
  // ruined buildings far away
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.283 + rnd(-0.2, 0.2), r = 190 + rnd(0, 70), bx = cx + Math.cos(a) * r * 1.3, bz = cz + Math.sin(a) * r;
    const n = 3 + Math.floor(rnd(0, 4));
    for (let k = 0; k < n; k++) {
      const w = rnd(14, 28), h = rnd(20, 55), d = rnd(14, 24), ox = (k - n / 2) * 22 + rnd(-4, 4);
      bk.add(box, k % 2 ? stone : stone2, { p: [bx + ox, h / 2, bz + rnd(-8, 8)], s: [w, h, d], r: [0, a, 0], o: false });
      for (let wd = 0; wd < 3; wd++) bk.add(box, dark, { p: [bx + ox + rnd(-4, 4), h * rnd(0.3, 0.8), bz + d / 2 + 0.2], s: [3.2, 4.5, 0.5], r: [0, a, 0], o: false });
    }
  }
  // props just outside the arena: barrels, crates, planks, rocks, a rusty hull
  const ring = () => { const side = Math.floor(rnd(0, 4)), t = rnd(0, 1), m = rnd(5, 18); return side === 0 ? [t * W, -m] : side === 1 ? [t * W, H + m] : side === 2 ? [-m, t * H] : [W + m, t * H]; };
  for (let i = 0; i < 26; i++) {
    const [px, pz] = ring(), k = i % 4;
    if (k === 0) { bk.add(cyl, rust, { p: [px, 1.1, pz], s: [1.0, 2.2, 1.0], o: false }); bk.add(cyl, dark, { p: [px, 1.7, pz], s: [1.04, 0.15, 1.04], o: false }); }
    else if (k === 1) bk.add(box, wood, { p: [px, 0.9, pz], s: [2.0, 1.8, 2.0], r: [0, rnd(0, 3), 0], o: false });
    else if (k === 2) bk.add(sph, stone2, { p: [px, 0.6, pz], s: [rnd(1.2, 2.6), rnd(1, 1.8), rnd(1.2, 2.6)], o: false });
    else { bk.add(box, wood, { p: [px, 0.2, pz], s: [5, 0.25, 0.9], r: [0, rnd(0, 3), 0.05], o: false }); bk.add(box, wood, { p: [px + 1, 0.45, pz + 0.5], s: [4, 0.25, 0.9], r: [0, rnd(0, 3), -0.08], o: false }); }
  }
  bk.add(box, metal, { p: [W + 24, 1.3, H * 0.3], s: [9, 2.6, 4.5], r: [0, 0.4, 0.1], o: false });
  const g = new THREE.Group(); bk.build(g, false); scene.add(g);
}

/* ------------------------------------ tanks ---------------------------------- */
const BX = new THREE.BoxGeometry(1, 1, 1), CY = new THREE.CylinderGeometry(1, 1, 1, 16), SP = new THREE.SphereGeometry(1, 16, 10), HEMI = new THREE.SphereGeometry(1, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2);
const starMat = (() => {
  const [c, x] = cvs(128, 128); x.fillStyle = 'rgba(245,245,235,.92)'; x.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 24 : 58; x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } x.closePath(); x.fill();
  x.strokeStyle = 'rgba(30,30,25,.55)'; x.lineWidth = 3; x.stroke();
  return new THREE.MeshBasicMaterial({ map: srgb(new THREE.CanvasTexture(c)), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
})();
function makeTank(color, name) {
  const g = new THREE.Group(), root = new THREE.Group(); root.scale.setScalar(0.86); g.add(root);
  const col = new THREE.Color(color);
  const paint = toon(col.clone(), { map: camoTex }), paint2 = toon(col.clone().lerp(new THREE.Color('#ffffff'), 0.2), { map: camoTex }), shade = toon(col.clone().multiplyScalar(0.5)), olive = toon('#5d6148');
  const steel = toon('#a9b2bc'), dark = toon('#2b2b32'), orange = toon('#f08a24'), gold = new THREE.MeshBasicMaterial({ color: '#ffd45c' });
  const bk = makeBaker(), bkBarrel = makeBaker();
  const treads = [], treadMeshes = [];
  for (const z of [-1.3, 1.3]) {
    const tex = treadBase.clone(); tex.needsUpdate = true; treads.push(tex);
    const tm = new THREE.Mesh(new THREE.BoxGeometry(4.0, 1.0, 0.8), new THREE.MeshLambertMaterial({ map: tex })); tm.position.set(0, 0.6, z); tm.castShadow = true; root.add(tm); treadMeshes.push(tm);
    bk.add(BX, null, { p: [0, 0.6, z], s: [4.0, 1.0, 0.8] });
    for (let i = -2; i <= 2; i++) {
      bk.add(CY, dark, { p: [i * 0.82, 0.6, z + Math.sign(z) * 0.05], r: [Math.PI / 2, 0, 0], s: [0.56, 0.86, 0.56], o: false });
      bk.add(CY, orange, { p: [i * 0.82, 0.6, z + Math.sign(z) * 0.1], r: [Math.PI / 2, 0, 0], s: [0.34, 0.9, 0.34], o: false });
      bk.add(CY, steel, { p: [i * 0.82, 0.6, z + Math.sign(z) * 0.5], r: [Math.PI / 2, 0, 0], s: [0.14, 0.1, 0.14], o: false });
    }
    bk.add(BX, steel, { p: [0, 1.18, z], s: [4.1, 0.16, 1.05] });
  }
  bk.add(BX, paint, { p: [0, 1.15, 0], s: [3.6, 0.85, 2.15] });
  bk.add(BX, paint2, { p: [1.85, 1.2, 0], r: [0, 0, -0.5], s: [1.0, 0.16, 2.1] });
  bk.add(BX, steel, { p: [2.25, 0.95, 0], s: [0.22, 0.6, 2.35] });
  for (let i = -4; i <= 4; i++) bk.add(SP, steel, { p: [2.38, 0.95, i * 0.26], s: [0.09, 0.09, 0.09], o: false });
  for (const z of [-0.85, 0.85]) { bk.add(CY, shade, { p: [2.0, 1.6, z], r: [0, 0, Math.PI / 2], s: [0.34, 0.3, 0.34] }); bk.add(CY, gold, { p: [2.17, 1.6, z], r: [0, 0, Math.PI / 2], s: [0.24, 0.1, 0.24], o: false }); }
  bk.add(BX, paint2, { p: [-0.4, 1.85, 0], s: [2.5, 0.6, 1.9] });
  for (const z of [-0.95, 0.95]) for (let i = -3; i <= 3; i += 2) bk.add(SP, steel, { p: [-0.4 + i * 0.35, 2.0, z], s: [0.08, 0.08, 0.08], o: false });
  bk.add(BX, dark, { p: [-1.78, 1.5, 0], s: [0.12, 0.45, 1.2], o: false });
  for (const z of [-0.6, 0.6]) { bk.add(CY, steel, { p: [-1.5, 2.55, z], r: [0, 0, 0.25], s: [0.16, 1.4, 0.16] }); bk.add(CY, dark, { p: [-1.62, 3.2, z], r: [0, 0, 0.25], s: [0.2, 0.18, 0.2], o: false }); }
  for (const z of [-0.72, 0.72]) bk.add(BX, olive, { p: [-1.5, 1.72, z], s: [0.34, 0.5, 0.2] });
  bk.add(BX, olive, { p: [-1.45, 1.62, 0], s: [0.5, 0.3, 0.8], o: false });
  bk.add(CY, dark, { p: [-1.0, 3.45, -0.85], s: [0.03, 1.9, 0.03], o: false });
  for (const z of [-1.0, 1.0]) bk.add(BX, olive, { p: [0.4, 1.45, z * 1.05], s: [3.2, 0.12, 0.2], o: false });
  for (const z of [-1.78, 1.78]) { bk.add(BX, olive, { p: [0, 0.95, z], s: [3.7, 0.5, 0.08] }); for (let i = -1; i <= 1; i++) bk.add(SP, steel, { p: [i * 1.1, 0.95, z + Math.sign(z) * 0.06], s: [0.07, 0.07, 0.07], o: false }); }
  for (const z of [-1.0, 1.0]) for (let i = 0; i < 3; i++) bk.add(CY, dark, { p: [-0.1 - i * 0.16, 2.55, z * 0.95], r: [0.5 * Math.sign(z), 0, Math.PI / 2 - 0.5], s: [0.07, 0.4, 0.07], o: false });
  bk.add(CY, steel, { p: [-0.45, 3.0, 0.4], s: [0.38, 0.08, 0.38], o: false });
  // turret
  bk.add(CY, shade, { p: [-0.45, 2.85, 0.4], s: [0.34, 0.1, 0.34], o: false });
  bk.add(CY, dark, { p: [0.0, 3.0, 0.4], r: [0, 0, Math.PI / 2], s: [0.05, 0.9, 0.05], o: false });
  bk.add(HEMI, paint, { p: [-0.1, 2.15, 0], s: [1.15, 1.0, 1.15] });
  bk.add(CY, steel, { p: [-0.1, 2.18, 0], s: [1.18, 0.12, 1.18], o: false });
  bk.add(SP, gold, { p: [0.7, 2.75, 0], s: [0.3, 0.3, 0.3], o: false });
  bk.add(CY, shade, { p: [-0.6, 3.1, 0], s: [0.3, 0.3, 0.3] });
  for (const z of [-0.8, 0.8]) bk.add(SP, steel, { p: [0.1, 2.45, z * 0.9], s: [0.1, 0.1, 0.1], o: false });
  const bodyMeshes = bk.build(root, true, outlineMat);
  { const st = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), starMat); st.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); st.position.set(-0.55, 2.17, 0); root.add(st); }
  const ghostMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.36, depthWrite: false }); ghostMat.depthFunc = THREE.GreaterDepth;   // only where something hides the tank
  const ghosts = [new THREE.Mesh(bodyMeshes[bodyMeshes.length - 1].geometry, ghostMat)];
  ghosts[0].renderOrder = 6; root.add(ghosts[0]);
  // cannon (own group so it can recoil)
  const barrel = new THREE.Group(); barrel.position.set(0.7, 2.45, 0); root.add(barrel);
  bkBarrel.add(CY, steel, { p: [0.15, 0, 0], r: [0, 0, Math.PI / 2], s: [0.58, 0.7, 0.58] });
  bkBarrel.add(CY, paint, { p: [1.3, 0, 0], r: [0, 0, Math.PI / 2], s: [0.34, 1.9, 0.34] });
  bkBarrel.add(CY, steel, { p: [2.25, 0, 0], r: [0, 0, Math.PI / 2], s: [0.5, 0.45, 0.5] });
  bkBarrel.add(CY, dark, { p: [2.48, 0, 0], r: [0, 0, Math.PI / 2], s: [0.36, 0.04, 0.36], o: false });
  const barrelMeshes = bkBarrel.build(barrel, true, outlineMat);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffd37a', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  { const gb = new THREE.Mesh(barrelMeshes[barrelMeshes.length - 1].geometry, ghostMat); gb.renderOrder = 6; barrel.add(gb); ghosts.push(gb); }
  flash.position.set(2.9, 0, 0); flash.scale.set(3.2, 3.2, 1); flash.visible = false; barrel.add(flash);
  const sh = new THREE.Mesh(new THREE.SphereGeometry(2.7, 24, 16), new THREE.MeshBasicMaterial({ color: '#5fe3ff', transparent: true, opacity: 0.26, depthWrite: false }));
  sh.position.y = 1.4; sh.visible = false; g.add(sh);
  const marker = markerSprite(color, name); g.add(marker);
  g.userData = { sh, marker, color, name, flash, barrel, treads, ghosts, mats: [paint, paint2, shade], orig: [paint.color.clone(), paint2.color.clone(), shade.color.clone()], wreck: false, recoil: 0, flashT: 0, px: 0, pz: 0, smokeT: 0, dustT: 0, exT: 0 };
  scene.add(g);
  return g;
}
function setWreck(m, on) {
  const u = m.userData; if (u.wreck === on) return; u.wreck = on;
  u.mats.forEach((mt, i) => (on ? mt.color.set(i === 1 ? '#3a3a3e' : '#222226') : mt.color.copy(u.orig[i])));
  u.marker.visible = !on; u.sh.visible = false;
}
const lx = (m, a, b) => m.position.x + Math.cos(-m.rotation.y) * a - Math.sin(-m.rotation.y) * b;
const lz = (m, a, b) => m.position.z + Math.sin(-m.rotation.y) * a + Math.cos(-m.rotation.y) * b;

const CRATE_COL = { homing: '#ff6a4d', mega: '#ffb020', shield: '#5fe3ff', rapid: '#ff9f43', spread: '#c58bff', speed: '#7dff8a' };
const crateTex = {};
function crateTexture(type) {
  if (crateTex[type]) return crateTex[type];
  const [c, x] = cvs(128, 128);
  x.fillStyle = CRATE_COL[type]; x.fillRect(0, 0, 128, 128);
  x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(0, 0, 128, 10); x.fillRect(0, 118, 128, 10); x.fillRect(0, 0, 10, 128); x.fillRect(118, 0, 10, 128);
  x.strokeStyle = '#11201e'; x.fillStyle = '#11201e'; x.lineWidth = 9; x.lineCap = 'round'; x.lineJoin = 'round';
  if (type === 'shield') { x.beginPath(); x.moveTo(64, 22); x.lineTo(98, 36); x.lineTo(94, 76); x.quadraticCurveTo(80, 100, 64, 108); x.quadraticCurveTo(48, 100, 34, 76); x.lineTo(30, 36); x.closePath(); x.stroke(); }
  else if (type === 'rapid') { for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(30 + i * 24, 34); x.lineTo(54 + i * 24, 64); x.lineTo(30 + i * 24, 94); x.stroke(); } }
  else if (type === 'spread') { for (const a of [-0.5, 0, 0.5]) { x.beginPath(); x.moveTo(64, 100); x.lineTo(64 + Math.sin(a) * 70, 100 - Math.cos(a) * 76); x.stroke(); } }
  else if (type === 'homing') { x.beginPath(); x.moveTo(28, 100); x.lineTo(86, 42); x.stroke(); x.beginPath(); x.arc(92, 36, 13, 0, 6.28); x.fill(); x.beginPath(); x.moveTo(28, 100); x.lineTo(20, 76); x.moveTo(28, 100); x.lineTo(52, 108); x.stroke(); }
  else if (type === 'mega') { for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; x.beginPath(); x.moveTo(64 + Math.cos(a) * 16, 64 + Math.sin(a) * 16); x.lineTo(64 + Math.cos(a) * 46, 64 + Math.sin(a) * 46); x.stroke(); } x.beginPath(); x.arc(64, 64, 13, 0, 6.28); x.fill(); }
  else { x.beginPath(); x.moveTo(76, 18); x.lineTo(42, 70); x.lineTo(64, 70); x.lineTo(52, 112); x.lineTo(90, 56); x.lineTo(66, 56); x.closePath(); x.fill(); }
  return (crateTex[type] = srgb(new THREE.CanvasTexture(c)));
}
function makeCrate(type) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 1.8), new THREE.MeshLambertMaterial({ map: crateTexture(type), emissive: CRATE_COL[type], emissiveIntensity: 0.28 })); m.castShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.1, 8, 28), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8 })); ring.rotation.x = Math.PI / 2;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: CRATE_COL[type], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7 })); halo.scale.set(5, 5, 1);
  g.add(m, ring, halo); g.userData = { m, ring }; scene.add(g);
  return g;
}
function makeShell(kind) {
  const g = new THREE.Group(); g.userData = { t: 0, t2: 0, kind };
  if (kind === 'm') {                       // homing missile
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.6, 10), toon('#e24a38')); body.rotation.z = Math.PI / 2;
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 10), toon('#ffd45c')); nose.rotation.z = -Math.PI / 2; nose.position.x = 1.15;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.25, 10), toon('#f4f1ea')); band.rotation.z = Math.PI / 2; band.position.x = 0.3;
    g.add(body, nose, band);
    for (let k = 0; k < 4; k++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.8), toon('#2b2b32')); f.position.x = -0.7; f.rotation.x = (k * Math.PI) / 2; f.translateZ(0.35); g.add(f); }
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffa030', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); flame.position.x = -1.2; flame.scale.set(2.2, 2.2, 1); g.add(flame);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ff4d3a', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.5 })); halo.scale.set(4, 4, 1); g.add(halo);
    g.userData.flame = flame; g.userData.halo = halo;
  } else if (kind === 'g') {                // mega shell
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.85, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffd36a' }));
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12), new THREE.MeshBasicMaterial({ color: '#ff8a1f', transparent: true, opacity: 0.55 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.1, 8, 24), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffb020', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8 })); halo.scale.set(6, 6, 1);
    g.add(core, shell, ring, halo); g.userData.ring = ring; g.userData.halo = halo;
  } else if (kind === 'f') {                // shrapnel piece
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffe08a', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); sp.scale.set(1.1, 1.1, 1); g.add(sp);
  } else {
    const b = new THREE.Mesh(shellBodyGeo, shellBodyMat); b.rotation.z = Math.PI / 2;
    const n = new THREE.Mesh(shellNoseGeo, shellNoseMat); n.rotation.z = -Math.PI / 2; n.position.x = 0.45;
    const h = new THREE.Sprite(haloMat); h.scale.set(1.8, 1.8, 1); g.add(b, n, h);
  }
  scene.add(g);
  return g;
}

/* ================================== snapshots ================================ */
function muzzle(m) { const u = m.userData; return u; }
function onSnap(m) {
  m.rt = performance.now();
  m.tm = new Map(m.tk.map((e) => [e[0], e]));
  S.snaps.push(m); if (S.snaps.length > 12) S.snaps.shift();
  // ricochet detection: a shell whose direction changed since the previous snapshot
  const prev = S.lastBl || new Map(), cur = new Map();
  for (const b of m.bl) {
    cur.set(b[0], [b[3], b[4]]);
    const p = prev.get(b[0]);
    if ((b[6] === 'n' || b[6] === 'g' || (b[6] === 'm' && !b[7])) && p && (Math.sign(p[0]) !== Math.sign(b[3]) || Math.sign(p[1]) !== Math.sign(b[4]))) {
      const [v, pan] = spat(b[1], b[2]); SFX.ricochet(v, pan); sparks(b[1], 1.7, b[2], 9, '#ffe6a0'); addShake(0.18, v);
      addFx({ x: b[1], y: 1.7, z: b[2], vy: 0.8, life: 0.7, size: 0.9, grow: 2.6, color: '#cdbf9c', op: 0.5, drag: 1.5 });
      for (let q = 0; q < 4; q++) addFx({ x: b[1], y: 1.7, z: b[2], vx: (Math.random() - 0.5) * 6, vy: 2 + Math.random() * 4, vz: (Math.random() - 0.5) * 6, life: 0.5, size: 0.32, grow: -0.1, color: '#8d887a', drag: 1 });
    }
  }
  S.lastBl = cur;
  for (const e of m.ev) {
    const [k, pid, x, z] = e, p = pById(pid), [v, pan] = spat(x, z);
    if (k === 'f') {
      S.pings[pid] = { x, z, t: performance.now() }; SFX.fire(v, pan);
      const tm = tankMeshes.get(pid);
      if (tm) { tm.userData.recoil = 1; tm.userData.flashT = 0.09; } addShake(0.35, v);
      const t = m.tm.get(pid);
      if (t) { const mx = x + Math.cos(t[3]) * 2.6, mz = z + Math.sin(t[3]) * 2.6; addFx({ x: mx, y: 1.95, z: mz, vx: Math.cos(t[3]) * 3, vz: Math.sin(t[3]) * 3, life: 0.7, size: 1.2, grow: 3, color: '#cfcfcf', op: 0.5, drag: 2 }); sparks(mx, 1.95, mz, 5, '#ffd37a'); }
    } else if (k === 'h') {
      SFX.lock(v, pan); sparks(x, 1.8, z, 12, '#ff6a4d'); addFx({ x, y: 1.8, z, life: 0.5, size: 1, grow: 6, color: '#ff4d3a', add: true, op: 0.8 });
    } else if (k === 'm' || k === 'g') {
      if (k === 'm') SFX.missile(v, pan); else SFX.mega(v, pan); addShake(0.6, v);
      const tm = tankMeshes.get(pid); if (tm) { tm.userData.recoil = 1; tm.userData.flashT = 0.12; }
      addFx({ x, y: 1.9, z, life: 0.8, size: 1.6, grow: 4, color: '#d8d8d8', op: 0.55, drag: 2 }); sparks(x, 1.9, z, 8, '#ffb347');
    } else if (k === 'x') {
      SFX.burst(Math.max(v, 0.5), pan); addShake(1.1, v);
      addFx({ x, y: 1.7, z, life: 0.45, size: 3, grow: 22, color: '#fff1c2', add: true });
      addFx({ x, y: 1.7, z, life: 0.7, size: 2, grow: 12, color: '#ff8a1f', add: true, op: 0.8 });
      sparks(x, 1.7, z, 36, '#ffd36a');
    } else if (k === 'w') { SFX.thunk(v, pan); sparks(x, 1.6, z, 6, '#ffe6a0'); addFx({ x, y: 1.2, z, life: 0.5, size: 1.2, grow: 2.4, color: '#e8c98c', op: 0.5 }); }
    else if (k === 'd') { explode(x, z, p ? p.color : '#ffffff'); SFX.explode(v, pan); addShake(1.6, v); }
    else if (k === 's') { SFX.shield(v, pan); sparks(x, 1.5, z, 14, '#8defff'); }
    else if (k === 'p') { SFX.pickup(p && p.owner === S.id ? 1 : v, p && p.owner === S.id ? 0 : pan); sparks(x, 1.6, z, 10, '#ffffff'); }
  }
}
/* ---- client-side prediction: your own tank reacts instantly instead of waiting for the server ---- */
function pushOutC(o, r, rects) {
  for (let pass = 0; pass < 2; pass++) for (const k of rects) {
    const cx = clamp(o.x, k.x0, k.x1), cz = clamp(o.z, k.z0, k.z1), dx = o.x - cx, dz = o.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-6) { const d = Math.sqrt(d2); o.x += dx / d * (r - d); o.z += dz / d * (r - d); }
    else { const pl = o.x - k.x0, pr = k.x1 - o.x, pt = o.z - k.z0, pb = k.z1 - o.z, m = Math.min(pl, pr, pt, pb); if (m === pl) o.x = k.x0 - r; else if (m === pr) o.x = k.x1 + r; else if (m === pt) o.z = k.z0 - r; else o.z = k.z1 + r; }
  }
}
function predictOwn(pid, e, t0, t1) {
  const lg = S.inlog[pid] || [], o = { x: e[1], z: e[2] }; let h = e[3], idx = -1;
  const rects = S.round.rects, dt = 1 / 60;
  t0 = Math.max(t0, t1 - 700);
  for (let i = 0; i < lg.length && lg[i][0] <= t0; i++) idx = i;
  for (let t = t0; t < t1; t += dt * 1000) {
    while (idx + 1 < lg.length && lg[idx + 1][0] <= t) idx++;
    const en = idx >= 0 ? lg[idx] : null, thr = en ? en[1] : 0, turn = en ? en[2] : 0;
    h += turn * 2.5 * dt;
    const spd = thr >= 0 ? thr * 10 : thr * 10 * 0.6;
    o.x += Math.cos(h) * spd * dt; o.z += Math.sin(h) * spd * dt;
    pushOutC(o, 1.5, rects);
  }
  return { x: o.x, z: o.z, h };
}
function sample(now) {
  const sn = S.snaps; if (!sn.length) return null;
  const T = now - 90;
  let a = sn[0], b = sn[0];
  for (let i = sn.length - 1; i >= 0; i--) if (sn[i].rt <= T) { a = sn[i]; b = sn[i + 1] || sn[i]; break; }
  const k = a === b ? 0 : clamp((T - a.rt) / (b.rt - a.rt), 0, 1);
  const tanks = new Map();
  for (const [pid, eb] of b.tm) {
    const ea = a.tm.get(pid) || eb;
    const jump = ea[4] !== eb[4] || Math.hypot(eb[1] - ea[1], eb[2] - ea[2]) > 8;
    tanks.set(pid, { x: jump ? eb[1] : lerp(ea[1], eb[1], k), z: jump ? eb[2] : lerp(ea[2], eb[2], k), h: jump ? eb[3] : angLerp(ea[3], eb[3], k), alive: !!eb[4], power: eb[5], ammo: eb[6], pt: eb[7], shield: !!eb[8] });
  }
  const last = sn[sn.length - 1], dt = clamp((now - last.rt) / 1000, 0, 0.15);
  if (last.ph === 'play' && S.round && !window.__noPredict) {
    const pdt = clamp((now - (S.pvT || now)) / 1000, 0, 0.1); S.pvT = now;
    for (const p of localPlayers()) {
      if (p.ctl !== 'kb' && p.ctl !== 'kb1' && p.ctl !== 'kb2') continue;
      const e = last.tm.get(p.id), cur = tanks.get(p.id); if (!e || !e[4] || !cur) continue;
      const pr = predictOwn(p.id, e, last.rt - (S.rtt || 80) - 16, now), pv = S.pv[p.id];
      if (!pv || Math.hypot(pv.x - pr.x, pv.z - pr.z) > 4) S.pv[p.id] = { x: pr.x, z: pr.z, h: pr.h };
      else { const k = 1 - Math.exp(-pdt * 28); pv.x = lerp(pv.x, pr.x, k); pv.z = lerp(pv.z, pr.z, k); pv.h = angLerp(pv.h, pr.h, k); }
      const v = S.pv[p.id]; cur.x = v.x; cur.z = v.z; cur.h = v.h; cur.pred = true;
    }
  }
  S.dbg = tanks;
  return { tanks, bullets: last.bl.map((e) => ({ id: e[0], x: e[1] + e[3] * dt, z: e[2] + e[4] * dt, vx: e[3], vz: e[4], own: e[5], kind: e[6], tgt: e[7] })), crates: last.cr, ph: last.ph, pt: last.pt };
}

/* ============================ aim preview (bounces) ========================== */
function firstWall(px, pz, dx, dz, len) {
  const R = 0.3; let best = null;
  for (const k of S.round.rects) {
    const x0 = k.x0 - R, x1 = k.x1 + R, z0 = k.z0 - R, z1 = k.z1 + R;
    let te = -1e9, tx = 1e9;
    if (Math.abs(dx) < 1e-9) { if (px <= x0 || px >= x1) continue; } else { let a = (x0 - px) / dx, b = (x1 - px) / dx; if (a > b) [a, b] = [b, a]; te = Math.max(te, a); tx = Math.min(tx, b); }
    if (Math.abs(dz) < 1e-9) { if (pz <= z0 || pz >= z1) continue; } else { let a = (z0 - pz) / dz, b = (z1 - pz) / dz; if (a > b) [a, b] = [b, a]; te = Math.max(te, a); tx = Math.min(tx, b); }
    if (te > tx || te < 0 || te > len) continue;
    if (best === null || te < best) best = te;
  }
  return best;
}
function predictPath(sx, sz, h, selfId, sim) {
  const R = 0.3, rects = S.round.rects;
  const tw = firstWall(sx, sz, Math.cos(h), Math.sin(h), 2.4);
  if (tw !== null) return { pts: [[sx, sz], [sx + Math.cos(h) * tw, sz + Math.sin(h) * tw]], hit: null, blocked: true };
  let px = sx + Math.cos(h) * 2.1, pz = sz + Math.sin(h) * 2.1, dx = Math.cos(h), dz = Math.sin(h);
  const pts = [[px, pz]]; let left = 165, hit = null;
  const targets = []; for (const [pid, tk] of sim.tanks) if (tk.alive) targets.push({ pid, x: tk.x, z: tk.z });
  for (let seg = 0; seg <= 6 && left > 0; seg++) {
    let best = left, axis = null;
    for (const k of rects) {
      const x0 = k.x0 - R, x1 = k.x1 + R, z0 = k.z0 - R, z1 = k.z1 + R;
      let te = -1e9, tx = 1e9, ax = 0;
      if (Math.abs(dx) < 1e-9) { if (px <= x0 || px >= x1) continue; }
      else { let t1 = (x0 - px) / dx, t2 = (x1 - px) / dx; if (t1 > t2) [t1, t2] = [t2, t1]; if (t1 > te) { te = t1; ax = 0; } if (t2 < tx) tx = t2; }
      if (Math.abs(dz) < 1e-9) { if (pz <= z0 || pz >= z1) continue; }
      else { let t1 = (z0 - pz) / dz, t2 = (z1 - pz) / dz; if (t1 > t2) [t1, t2] = [t2, t1]; if (t1 > te) { te = t1; ax = 1; } if (t2 < tx) tx = t2; }
      if (te > tx || te < 1e-4) continue;
      if (te < best) { best = te; axis = ax; }
    }
    for (const q of targets) {
      if (q.pid === selfId && seg === 0) continue;
      const rx = q.x - px, rz = q.z - pz, proj = rx * dx + rz * dz; if (proj < 0) continue;
      const rad = 1.5 * 0.85 + R, d2 = rx * rx + rz * rz - proj * proj; if (d2 > rad * rad) continue;
      const th = proj - Math.sqrt(rad * rad - d2);
      if (th >= 0 && th < best) { best = th; axis = null; hit = { pid: q.pid, x: px + dx * th, z: pz + dz * th }; }
    }
    px += dx * best; pz += dz * best; left -= best; pts.push([px, pz]);
    if (hit || axis === null) break;
    if (axis === 0) dx = -dx; else dz = -dz;
  }
  return { pts, hit };
}
const aimLines = new Map();
function aimLine(pid, color) {
  let l = aimLines.get(pid);
  if (!l) {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 3), 3));
    l = new THREE.Line(geo, new THREE.LineDashedMaterial({ color, dashSize: 1.1, gapSize: 0.7, transparent: true, opacity: 0.85 }));
    l.frustumCulled = false; scene.add(l); aimLines.set(pid, l);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.6, 24), new THREE.MeshBasicMaterial({ color: '#ff3b3b', side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring); l.userData.ring = ring;
  }
  l.material.color.set(color);
  return l;
}
function updateAimLine(l, aim) {
  const a = l.geometry.attributes.position.array;
  aim.pts.forEach((p, i) => { a[i * 3] = p[0]; a[i * 3 + 1] = 1.75; a[i * 3 + 2] = p[1]; });
  if (aim.blocked) l.material.color.set('#ff3b3b');
  l.geometry.attributes.position.needsUpdate = true; l.geometry.setDrawRange(0, aim.pts.length); l.computeLineDistances();
  const r = l.userData.ring; r.visible = !!aim.hit; if (aim.hit) r.position.set(aim.hit.x, 0.4, aim.hit.z);
}

/* =================================== views =================================== */
function layout(n, w, h) {
  if (n <= 1) return [{ x: 0, y: 0, w, h }];
  if (n === 2) return w >= h * 1.25 ? [{ x: 0, y: 0, w: w / 2, h }, { x: w / 2, y: 0, w: w / 2, h }] : [{ x: 0, y: 0, w, h: h / 2 }, { x: 0, y: h / 2, w, h: h / 2 }];
  return [{ x: 0, y: 0, w: w / 2, h: h / 2 }, { x: w / 2, y: 0, w: w / 2, h: h / 2 }, { x: 0, y: h / 2, w: w / 2, h: h / 2 }, { x: w / 2, y: h / 2, w: w / 2, h: h / 2 }];
}
function camDistance(x, z, h, maxD) {
  const fx_ = Math.cos(h), fz_ = Math.sin(h);
  for (let d = 1; d <= maxD; d += 0.5) {
    const px = x - fx_ * d, pz = z - fz_ * d;
    for (const k of S.round.rects) if (px > k.x0 - 0.9 && px < k.x1 + 0.9 && pz > k.z0 - 0.9 && pz < k.z1 + 0.9) return Math.max(2.4, d - 0.5);
  }
  return maxD;
}
function placeCamera(p, tk, dt, high) {
  const v = S.views[p.id] || (S.views[p.id] = { x: tk.x, z: tk.z, h: tk.h, d: 9 });
  const kp = 1 - Math.exp(-dt * 16), kh = 1 - Math.exp(-dt * 11);
  v.x = lerp(v.x, tk.x, kp); v.z = lerp(v.z, tk.z, kp); v.h = angLerp(v.h, tk.h, kh);
  if (high) {
    const fx0 = Math.cos(v.h), fz0 = Math.sin(v.h);
    camera.fov = 60; camera.position.set(v.x - fx0 * 8, 23, v.z - fz0 * 8); camera.lookAt(v.x + fx0 * 14, 0, v.z + fz0 * 14);
    shakeCam(); return;
  }
  const target = camDistance(v.x, v.z, v.h, 9);
  v.d = target < v.d ? target : lerp(v.d, target, 1 - Math.exp(-dt * 3));
  const fx_ = Math.cos(v.h), fz_ = Math.sin(v.h);
  camera.fov = 70; camera.position.set(v.x - fx_ * v.d, 1.6 + 2.9 * (v.d / 9), v.z - fz_ * v.d);
  camera.lookAt(v.x + fx_ * 9, 1.2, v.z + fz_ * 9);
  shakeCam();
}
function shakeCam() { const k = S.shake || 0; if (k > 0.01) camera.position.set(camera.position.x + (Math.random() - 0.5) * k, camera.position.y + (Math.random() - 0.5) * k * 0.7, camera.position.z + (Math.random() - 0.5) * k); }
const addShake = (a, vol = 1) => { if (CFG.shake === false) return; S.shake = Math.min(1.5, (S.shake || 0) + a * vol); };
function placeOverview(aspect) {
  const { W, H } = S.round, fov = 50, t = Math.tan(fov * Math.PI / 360);
  const d = Math.max((H / 2 + 8) / t, (W / 2 + 8) / (t * (aspect || 1.6)));
  camera.fov = fov; camera.position.set(W / 2, d, H / 2 + d * 0.22); camera.lookAt(W / 2, 0, H / 2);
}


/* ------------------------- opening scene (menu / lobby backdrop) ------------------------- */
const COLORS = ['#ff4d5e', '#3a9bff', '#43d17a', '#ffc83d', '#b46bff', '#ff8a3d', '#2fd6c8', '#ff6bb5'];
const menuG = new THREE.Group(); scene.add(menuG);
let menuTank = null, menuTankColor = '', menuShotT = 2.5, menuT0 = performance.now();
function buildMenuScene() {
  buildScenery(108, 72);
  const cx = 54, cz = 36, rects = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    rects.push({ x0: Math.min(cx + sx * 17, cx + sx * 17 + 0.6), x1: Math.max(cx + sx * 17, cx + sx * 17 + 0.6), z0: Math.min(cz + sz * 15, cz + sz * 15 - sz * 11), z1: Math.max(cz + sz * 15, cz + sz * 15 - sz * 11) });
    rects.push({ x0: Math.min(cx + sx * 17, cx + sx * 17 - sx * 12), x1: Math.max(cx + sx * 17, cx + sx * 17 - sx * 12), z0: Math.min(cz + sz * 15, cz + sz * 15 + 0.6), z1: Math.max(cz + sz * 15, cz + sz * 15 + 0.6) });
  }
  const [sideGeo, topGeo] = wallGeometries(rects);
  const a = new THREE.Mesh(sideGeo, wallSideMat), b = new THREE.Mesh(topGeo, wallTopMat);
  a.castShadow = a.receiveShadow = b.castShadow = b.receiveShadow = true; menuG.add(a, b);
  floorTex.repeat.set(162 / 9, 126 / 9);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(162, 126), new THREE.MeshLambertMaterial({ map: floorTex }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0, cz); floor.receiveShadow = true; menuG.add(floor);
  sun.target.position.set(cx, 0, cz); sun.position.set(cx + 60, 110, cz + 50);
}
function setMenuTank(color) {
  if (menuTank && menuTankColor === color) return;
  if (menuTank) scene.remove(menuTank);
  menuTank = makeTank(color, 'x'); menuTank.userData.marker.visible = false; menuTank.userData.ghosts.forEach((g) => (g.visible = false)); menuTank.position.set(54, 0, 36); menuTank.rotation.y = -0.5; menuTankColor = color;
}
function renderMenu(now, dt) {
  if (!menuG.children.length) buildMenuScene();
  const W = innerWidth, H = innerHeight, mine = localPlayers()[0];
  const col = mine ? mine.color : COLORS[Math.floor(now / 4200) % COLORS.length];
  setMenuTank(col);
  menuG.visible = true; world.visible = false; menuTank.visible = true;
  for (const m of tankMeshes.values()) m.visible = false;
  for (const l of aimLines.values()) { l.visible = false; l.userData.ring.visible = false; }
  const u = menuTank.userData;
  menuShotT -= dt; u.recoil = Math.max(0, u.recoil - dt * 6); u.barrel.position.x = 0.8 - u.recoil * 0.45; u.flashT -= dt; u.flash.visible = u.flashT > 0;
  u.exT -= dt; if (u.exT <= 0) { u.exT = 0.18; for (const zz of [-0.6, 0.6]) addFx({ x: 54 - 1.6, y: 3.0, z: 36 + zz, vx: -1.2, vy: 1.8, vz: 0, life: 0.9, size: 0.45, grow: 1.7, color: '#3a3a3a', op: 0.4, drag: 0.8 }); }
  if (menuShotT <= 0) { menuShotT = 4.2; u.recoil = 1; u.flashT = 0.09; const a = 0.5; const mx = 54 + Math.cos(a) * 2.7, mz = 36 + Math.sin(a) * 2.7; addFx({ x: mx, y: 2.1, z: mz, vx: 4, vz: 2, life: 0.8, size: 1.3, grow: 3, color: '#cfcfcf', op: 0.5, drag: 2 }); sparks(mx, 2.1, mz, 8, '#ffd37a'); SFX.fire(0.4, 0); addShake(0.3, 1); }
  const t = (now - menuT0) / 1000, k = clamp(t / 3.6, 0, 1), e = 1 - Math.pow(1 - k, 3), ang = 0.6 + t * 0.07, r = lerp(46, 12.5, e), hgt = lerp(30, 4.6, e);
  camera.fov = 50; camera.aspect = W / H;
  camera.position.set(54 + Math.cos(ang) * r, hgt, 36 + Math.sin(ang) * r); camera.lookAt(54, lerp(0, 1.6, e), 36);
  const sh = S.shake || 0; if (sh > 0.01) camera.position.y += (Math.random() - 0.5) * sh * 0.5;
  camera.setViewOffset(W, H, W > 900 ? -W * 0.27 : 0, 0, W, H); camera.updateProjectionMatrix();
  fitRenderer(W, H); renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); renderer.render(scene, camera);
  camera.clearViewOffset();
  hx.clearRect(0, 0, hud.width, hud.height);
  engineUpdate(0);
}

/* ================================== HUD ====================================== */
const hud = $('hud'), hx = hud.getContext('2d');
function rr(x, y, w, h, r) { hx.beginPath(); hx.roundRect(x, y, w, h, r); }
function txt(s, x, y, size, color, align = 'left', weight = 700) {
  hx.font = `${weight} ${size}px 'Bricolage Grotesque',system-ui,sans-serif`; hx.textAlign = align; hx.fillStyle = color; hx.fillText(s, x, y);
}
function drawMini(rect, p, tk, sim, now, big) {
  const { W, H } = S.round;
  let mw = clamp(rect.w * 0.27, 110, 210), mh, x, y;
  if (big) mw = Math.min(rect.w * 0.8, rect.h * 0.72 * W / H);
  mh = mw * H / W;
  x = big ? rect.x + (rect.w - mw) / 2 : rect.x + 12; y = big ? rect.y + (rect.h - mh) / 2 - 8 : rect.y + 12;
  const k = mw / W, z = big ? 1.8 : 1;
  hx.fillStyle = big ? 'rgba(8,22,20,.84)' : 'rgba(8,22,20,.7)'; rr(x - 8, y - 8, mw + 16, mh + 16, 12); hx.fill();
  if (mini) hx.drawImage(mini, x, y, mw, mh);
  const tr = S.trails[p.id];
  if (tr && tr.length > 1) { hx.strokeStyle = 'rgba(255,255,255,.4)'; hx.lineWidth = 1.2 * z; hx.beginPath(); tr.forEach((q, i) => (i ? hx.lineTo(x + q[0] * k, y + q[1] * k) : hx.moveTo(x + q[0] * k, y + q[1] * k))); hx.stroke(); }
  for (const c of sim.crates) { const cx_ = x + c[1] * k, cy_ = y + c[2] * k; hx.fillStyle = CRATE_COL[c[3]]; hx.fillRect(cx_ - 4 * z, cy_ - 4 * z, 8 * z, 8 * z); hx.strokeStyle = '#fff'; hx.lineWidth = 1.2; hx.strokeRect(cx_ - 4 * z, cy_ - 4 * z, 8 * z, 8 * z); }
  for (const b of sim.bullets) {            // every shell moving through the maze
    const bx = x + b.x * k, by = y + b.z * k;
    if (b.kind === 'f') { hx.fillStyle = '#ffe08a'; hx.fillRect(bx - 1 * z, by - 1 * z, 2 * z, 2 * z); }
    else if (b.kind === 'g') { hx.fillStyle = '#ffb020'; hx.strokeStyle = '#fff'; hx.lineWidth = 1.5; hx.beginPath(); hx.arc(bx, by, 4.5 * z, 0, 6.28); hx.fill(); hx.stroke(); }
    else if (b.kind === 'm') {
      hx.save(); hx.translate(bx, by); hx.rotate(Math.atan2(b.vz, b.vx)); hx.fillStyle = '#ff4d3a'; hx.strokeStyle = '#fff'; hx.lineWidth = 1.2;
      hx.beginPath(); hx.moveTo(7 * z, 0); hx.lineTo(-5 * z, -4 * z); hx.lineTo(-5 * z, 4 * z); hx.closePath(); hx.fill(); hx.stroke(); hx.restore();
      if (b.tgt === p.id) { hx.strokeStyle = '#ff3b3b'; hx.lineWidth = 2; hx.beginPath(); hx.arc(bx, by, (8 + 3 * Math.sin(now / 90)) * z, 0, 6.28); hx.stroke(); }
    } else { hx.fillStyle = '#fff'; hx.beginPath(); hx.arc(bx, by, 2 * z, 0, 6.28); hx.fill(); }
  }
  const aim = S.aim[p.id];
  if (aim && tk.alive) {
    hx.save(); hx.strokeStyle = aim.blocked ? '#ff3b3b' : p.color; hx.lineWidth = 2 * z; hx.setLineDash([5 * z, 3 * z]); hx.beginPath();
    aim.pts.forEach((q, i) => (i ? hx.lineTo(x + q[0] * k, y + q[1] * k) : hx.moveTo(x + q[0] * k, y + q[1] * k))); hx.stroke(); hx.setLineDash([]);
    hx.fillStyle = '#fff'; aim.pts.slice(1, -1).forEach((q) => { hx.beginPath(); hx.arc(x + q[0] * k, y + q[1] * k, 2 * z, 0, 6.28); hx.fill(); });
    if (aim.hit) { const hxp = x + aim.hit.x * k, hyp = y + aim.hit.z * k, r = 4 * z; hx.strokeStyle = '#ff3b3b'; hx.lineWidth = 2.5; hx.beginPath(); hx.arc(hxp, hyp, 6 * z, 0, 6.28); hx.moveTo(hxp - r, hyp - r); hx.lineTo(hxp + r, hyp + r); hx.moveTo(hxp + r, hyp - r); hx.lineTo(hxp - r, hyp + r); hx.stroke(); }
    hx.restore();
  }
  for (const [pid, t2] of sim.tanks) {
    if (pid === p.id || !t2.alive) continue;
    const q = pById(pid); if (!q) continue;
    hx.fillStyle = q.color; hx.strokeStyle = '#fff'; hx.lineWidth = 1.5; hx.beginPath(); hx.arc(x + t2.x * k, y + t2.z * k, 4 * z, 0, 6.28); hx.fill(); hx.stroke();
    if (big) txt(q.name, x + t2.x * k, y + t2.z * k - 9, 13, '#fff', 'center', 700);
  }
  if (tk.alive) {
    hx.save(); hx.translate(x + tk.x * k, y + tk.z * k); hx.rotate(tk.h); hx.scale(z, z);
    hx.fillStyle = p.color; hx.strokeStyle = '#fff'; hx.lineWidth = 1.5;
    hx.beginPath(); hx.moveTo(7, 0); hx.lineTo(-5, -5); hx.lineTo(-3, 0); hx.lineTo(-5, 5); hx.closePath(); hx.fill(); hx.stroke(); hx.restore();
    txt('you', x + tk.x * k, y + tk.z * k + 17 * z, big ? 14 : 11, '#fff', 'center', 600);
  }
}
function drawCompass(rect, tk) {
  const w = clamp(rect.w * 0.42, 150, 380), h = 26, x = rect.x + rect.w / 2 - w / 2, y = rect.y + 12, ppd = w / 120;
  hx.fillStyle = 'rgba(8,22,20,.55)'; rr(x, y, w, h, 8); hx.fill();
  hx.save(); rr(x, y, w, h, 8); hx.clip();
  const me = (Math.atan2(Math.cos(tk.h), -Math.sin(tk.h)) * 180 / Math.PI + 360) % 360;
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let b = 0; b < 360; b += 15) {
    let d = b - me; while (d > 180) d -= 360; while (d < -180) d += 360;
    if (Math.abs(d) > 62) continue;
    const px = x + w / 2 + d * ppd;
    if (names[b]) txt(names[b], px, y + 18, b % 90 === 0 ? 16 : 12, b === 0 ? '#ff7a7a' : '#fff', 'center');
    else { hx.fillStyle = 'rgba(255,255,255,.6)'; hx.fillRect(px - 0.5, y + 8, 1.5, 10); }
  }
  hx.restore();
  hx.fillStyle = '#ffd23e'; hx.beginPath(); hx.moveTo(x + w / 2 - 6, y + h + 2); hx.lineTo(x + w / 2 + 6, y + h + 2); hx.lineTo(x + w / 2, y + h - 5); hx.fill();
}
function drawWeapon(rect, p, tk) {
  const w = 168, h = 62, x = rect.x + rect.w - w - 12, y = rect.y + 12;
  hx.fillStyle = 'rgba(8,22,20,.7)'; rr(x, y, w, h, 10); hx.fill();
  hx.fillStyle = '#cfd5dc'; rr(x + 10, y + 12, 52, 14, 5); hx.fill(); hx.fillStyle = '#8a929c'; hx.fillRect(x + 12, y + 14, 38, 3);
  hx.fillStyle = p.color; rr(x + 8, y + 10, 14, 18, 4); hx.fill();
  for (let i = 0; i < 6; i++) { hx.fillStyle = i < tk.ammo ? '#ffd23e' : 'rgba(255,255,255,.18)'; rr(x + 72 + i * 15, y + 9, 10, 20, 3); hx.fill(); }
  txt(String(tk.ammo), x + w - 12, y + 26, 20, '#fff', 'right');
  const pw = POWER_INFO[tk.power], live = S.megaLive && S.megaLive[p.id];
  if (live) { hx.fillStyle = 'rgba(255,176,32,' + (0.25 + 0.25 * Math.sin(performance.now() / 90)) + ')'; rr(x, y, w, h, 10); hx.fill(); txt('MEGA SHELL FLYING', x + 10, y + 46, 12, '#ffb020'); txt('FIRE NOW: detonate!', x + 10, y + 59, 11, '#fff', 'left', 700); }
  else if (pw) { txt(pw[0], x + 10, y + 46, 12, pw[1]); txt(pw[2], x + 10, y + 59, 10.5, '#e6f2ee', 'left', 500); }
  else txt('Standard shells', x + 10, y + 52, 12, '#9fb8b2', 'left', 500);
  if (tk.shield) txt('SHIELD READY', x + w - 10, y + 59, 11, '#5fe3ff', 'right', 800);
}
function beatShape(ph) { return Math.exp(-ph * 15) + (ph > 0.2 ? 0.65 * Math.exp(-(ph - 0.2) * 15) : 0); }
function drawHeart(rect, p, d, now) {
  const ph = (S.beat && S.beat[p.id] || 0) % 1, pulse = beatShape(ph);
  const cx = rect.x + rect.w / 2, cy = rect.y + 150, sz = 20 + 12 * pulse;
  const g = hx.createRadialGradient(rect.x + rect.w / 2, rect.y + rect.h / 2, Math.min(rect.w, rect.h) * 0.3, rect.x + rect.w / 2, rect.y + rect.h / 2, Math.max(rect.w, rect.h) * 0.75);
  g.addColorStop(0, 'rgba(255,0,0,0)'); g.addColorStop(1, `rgba(255,30,30,${0.18 + 0.3 * pulse})`);
  hx.fillStyle = g; hx.fillRect(rect.x, rect.y, rect.w, rect.h);
  hx.save(); hx.shadowColor = '#ff2a2a'; hx.shadowBlur = 18 * pulse + 6; hx.fillStyle = '#ff2a3a'; hx.strokeStyle = '#fff'; hx.lineWidth = 3;
  hx.beginPath(); hx.moveTo(cx, cy + sz * 0.9); hx.bezierCurveTo(cx - sz * 1.3, cy - sz * 0.1, cx - sz * 0.6, cy - sz * 1.1, cx, cy - sz * 0.4); hx.bezierCurveTo(cx + sz * 0.6, cy - sz * 1.1, cx + sz * 1.3, cy - sz * 0.1, cx, cy + sz * 0.9); hx.closePath(); hx.fill(); hx.stroke(); hx.restore();
  txt('MISSILE LOCKED ON YOU', cx, cy + 52, 15, '#fff', 'center', 800); txt(Math.round(d) + ' m', cx, cy + 70, 13, '#ffd0d0', 'center', 600);
}
function drawHud(views, sim, now, W, H) {
  const dpr = qIsLow() ? 1 : Math.min(devicePixelRatio || 1, 1.5);
  const hw = Math.round(W * dpr), hh = Math.round(H * dpr);
  if (hud.width !== hw || hud.height !== hh) { hud.width = hw; hud.height = hh; }
  hx.setTransform(hud.width / W, 0, 0, hud.height / H, 0, 0);
  hx.clearRect(0, 0, W, H);
  for (const v of views) {
    if (v.p) {
      const tk = sim.tanks.get(v.p.id);
      if (tk) {
        drawCompass(v.rect, tk); drawMini(v.rect, v.p, tk, sim, now, S.overview[v.p.id] === 3); drawWeapon(v.rect, v.p, tk);
        if (S.lock && S.lock[v.p.id] !== undefined && tk.alive) drawHeart(v.rect, v.p, S.lock[v.p.id], now);
        { const key = v.p.ctl === 'kb2' ? '.' : 'E', md = S.overview[v.p.id] || 0; if (v.p.ctl !== 'pad' && !isTouch()) txt(['whole maze', 'low view', 'big map', 'high view'][md] ? `${key}  next: ` + ['whole maze', 'low view', 'big map', 'high view'][md] : '', v.rect.x + 14, v.rect.y + v.rect.h - 56, 13, 'rgba(255,255,255,.92)', 'left', 600); }
        hx.fillStyle = v.p.color; rr(v.rect.x + 12, v.rect.y + v.rect.h - 44, Math.min(220, 40 + v.p.name.length * 11), 30, 15); hx.fill();
        txt(v.p.name, v.rect.x + 26, v.rect.y + v.rect.h - 23, 16, '#fff');
        if (!tk.alive && sim.ph === 'play') {
          hx.fillStyle = 'rgba(0,0,0,.35)'; hx.fillRect(v.rect.x, v.rect.y, v.rect.w, v.rect.h);
          txt('DESTROYED', v.rect.x + v.rect.w / 2, v.rect.y + v.rect.h / 2, clamp(v.rect.w / 12, 22, 48), '#fff', 'center', 800);
        }
      }
    }
    hx.strokeStyle = v.p ? v.p.color : '#fff'; hx.lineWidth = views.length > 1 ? 4 : 0; hx.strokeRect(v.rect.x + 2, v.rect.y + 2, v.rect.w - 4, v.rect.h - 4);
  }
  const ps = S.players, pw = 136, total = ps.length * (pw + 8) - 8, sx = W / 2 - total / 2, sy = 46;
  ps.forEach((p, i) => {
    const x = sx + i * (pw + 8);
    hx.fillStyle = 'rgba(10,16,10,.82)'; rr(x, sy, pw, 38, 19); hx.fill();
    hx.strokeStyle = p.color; hx.lineWidth = 3; rr(x, sy, pw, 38, 19); hx.stroke();
    hx.fillStyle = p.color; hx.beginPath(); hx.arc(x + 20, sy + 19, 9, 0, 6.28); hx.fill();
    txt(p.name.slice(0, 8), x + 36, sy + 25, 14, '#fff', 'left', 700);
    txt(String(p.score), x + pw - 14, sy + 27, 21, '#ffd23e', 'right', 800);
  });
  txt(`FIRST TO ${S.goal}`, W / 2, sy + 56, 12, 'rgba(255,255,255,.8)', 'center', 700);
  let big = '', small = '';
  if (sim.ph === 'count') big = String(Math.max(1, Math.ceil(sim.pt)));
  else if (sim.ph === 'play' && now < S.goUntil) big = 'GO!';
  else if (sim.ph === 'between' || sim.ph === 'over') { big = S.msg; small = sim.ph === 'between' ? 'Next maze coming up…' : S.isHost ? '' : 'Waiting for the host…'; }
  if (big) {
    if (big.length > 3) { const sz = clamp(W / 18, 26, 52); hx.font = '800 ' + sz + 'px system-ui,sans-serif'; const bw = hx.measureText(big).width + 70; hx.fillStyle = 'rgba(10,16,10,.72)'; rr(W / 2 - bw / 2, H / 2 - 20 - sz * 0.95, bw, sz * 1.5 + (small ? 40 : 14), 16); hx.fill(); hx.strokeStyle = '#ffd23e'; hx.lineWidth = 3; hx.stroke(); }
    hx.save(); hx.shadowColor = 'rgba(0,0,0,.6)'; hx.shadowBlur = 12;
    txt(big, W / 2, H / 2 - 20, big.length > 3 ? clamp(W / 18, 26, 52) : clamp(W / 14, 36, 84), '#fff', 'center', 800); hx.restore();
    if (small) txt(small, W / 2, H / 2 + 20, 20, '#e6f2ee', 'center', 500);
  }
}

/* =================================== frame =================================== */
let lastT = performance.now(), trailT = 0, lastCount = 0, lastPh = '';
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  updateFx(dt); S.shake = (S.shake || 0) * Math.exp(-dt * 6);
  if ($('ui').classList.contains('off') === false || !S.round) { renderMenu(now, dt); return; }
  fpsAcc += dt; if (++fpsN >= 60) { if (fpsAcc / fpsN > 0.032 && CFG.quality === 'auto' && !qLow) { qLow = true; applyQuality(); } fpsAcc = fpsN = 0; }
  menuG.visible = false; world.visible = true; if (menuTank) menuTank.visible = false; for (const m of tankMeshes.values()) m.visible = true;
  const sim = sample(now); if (!sim) return;
  const W = innerWidth, H = innerHeight;
  fitRenderer(W, H);

  // sounds tied to phase changes
  if (sim.ph === 'count') { const c = Math.ceil(sim.pt); if (c !== lastCount && c > 0) { SFX.beep(520); lastCount = c; } }
  if (lastPh === 'count' && sim.ph === 'play') SFX.go();
  if ((sim.ph === 'between' || sim.ph === 'over') && lastPh === 'play') SFX.win();
  lastPh = sim.ph; if (sim.ph !== 'count') lastCount = 0;

  let maxSpeed = 0;
  const locals = localPlayers();
  for (const [pid, tk] of sim.tanks) {
    const meta = pById(pid); if (!meta) continue;
    let m = tankMeshes.get(pid);
    if (!m || m.userData.color !== meta.color || m.userData.name !== meta.name) { if (m) scene.remove(m); m = makeTank(meta.color, meta.name); tankMeshes.set(pid, m); m.userData.px = tk.x; m.userData.pz = tk.z; }
    const u = m.userData;
    const mvx = tk.x - u.px, mvz = tk.z - u.pz; u.px = tk.x; u.pz = tk.z;
    const fwd = Math.abs(mvx) + Math.abs(mvz) > 6 ? 0 : mvx * Math.cos(tk.h) + mvz * Math.sin(tk.h);
    if (tk.alive) for (const t of u.treads) t.offset.x -= fwd * 0.14;
    if (locals.some((p) => p.id === pid) && tk.alive) maxSpeed = Math.max(maxSpeed, Math.abs(fwd) / Math.max(dt, 0.001) / 10);
    setWreck(m, !tk.alive);
    if (tk.alive) {
      u.dustT -= dt;
      if (Math.abs(fwd) > 0.03 && u.dustT <= 0) { u.dustT = 0.045; for (const zz of [-1.3, 1.3]) addFx({ x: lx(m, -2.0, zz), y: 0.5, z: lz(m, -2.0, zz), vx: (Math.random() - 0.5) * 2, vy: 0.9, vz: (Math.random() - 0.5) * 2, life: 0.7, size: 0.9, grow: 2.6, color: '#e8c98c', op: 0.42, drag: 1.5 }); }
      u.exT -= dt;
      if (u.exT <= 0) { u.exT = 0.16 - Math.min(0.08, Math.abs(fwd) * 0.4); for (const zz of [-0.6, 0.6]) addFx({ x: lx(m, -1.9, zz), y: 3.1, z: lz(m, -1.9, zz), vx: -Math.cos(tk.h) * 1.2, vy: 1.8, vz: -Math.sin(tk.h) * 1.2, life: 0.9, size: 0.45, grow: 1.7, color: '#3a3a3a', op: 0.45, drag: 0.8 }); }
    }
    m.position.set(tk.x, 0, tk.z); m.rotation.y = -tk.h; u.sh.visible = tk.alive && !!tk.shield;
    u.recoil = Math.max(0, u.recoil - dt * 6); u.barrel.position.x = 0.8 - u.recoil * 0.45;
    u.flashT -= dt; u.flash.visible = u.flashT > 0;
    if (!tk.alive && Math.abs(tk.x) < 500) { u.smokeT -= dt; if (u.smokeT <= 0) { u.smokeT = 0.18; addFx({ x: tk.x, y: 1.8, z: tk.z, vy: 3, life: 1.6, size: 1.2, grow: 4, color: '#303030', op: 0.5, drag: 0.5 }); } }
  }
  for (const [pid, m] of tankMeshes) if (!sim.tanks.has(pid)) { scene.remove(m); tankMeshes.delete(pid); }
  engineUpdate(maxSpeed);

  const seen = new Set();
  S.lock = {}; S.megaLive = {};
  for (const p of locals) {
    const tk = sim.tanks.get(p.id); if (!tk || !tk.alive) continue;
    let best;
    for (const b of sim.bullets) {
      if (b.kind === 'm' && b.tgt === p.id) { const d = Math.hypot(b.x - tk.x, b.z - tk.z); if (best === undefined || d < best) best = d; }
      if (b.kind === 'g' && b.own === p.id) S.megaLive[p.id] = true;
    }
    if (best !== undefined) S.lock[p.id] = best;
  }
  if (S.forceLock !== undefined) for (const p of locals) S.lock[p.id] = S.forceLock;   // test switch
  S.beat = S.beat || {};
  for (const p of locals) {
    const d = S.lock[p.id]; if (d === undefined) { S.beat[p.id] = 0; continue; }
    const bpm = lerp(150, 55, clamp(d / 45, 0, 1)), before = Math.floor(S.beat[p.id] || 0);
    S.beat[p.id] = (S.beat[p.id] || 0) + dt * bpm / 60;
    if (Math.floor(S.beat[p.id]) !== before) SFX.heart();
  }
  for (const b of sim.bullets) {
    let m = bulletMeshes.get(b.id); if (!m) { m = makeShell(b.kind); bulletMeshes.set(b.id, m); }
    const u = m.userData;
    m.position.set(b.x, b.kind === 'f' ? 1.6 : 1.75, b.z); if (b.kind !== 'f') m.rotation.y = -Math.atan2(b.vz, b.vx); seen.add(b.id);
    u.t -= dt; u.t2 -= dt;
    if (b.kind === 'n') {
      if (u.t <= 0) { u.t = 0.025; addFx({ x: b.x, y: 1.75, z: b.z, life: 0.3, size: 0.9, grow: -0.7, color: '#ff9a2e', add: true, op: 0.9 }); }
      if (u.t2 <= 0) { u.t2 = 0.07; addFx({ x: b.x, y: 1.75, z: b.z, vy: 0.6, life: 0.7, size: 0.5, grow: 1.6, color: '#d8d8d8', op: 0.22 }); }
    } else if (b.kind === 'm') {
      if (u.t <= 0) { u.t = 0.02; addFx({ x: b.x - b.vx * 0.05, y: 1.75, z: b.z - b.vz * 0.05, life: 0.3, size: 1.4, grow: -1.1, color: '#ff8a2a', add: true, op: 0.95 }); }
      if (u.t2 <= 0) { u.t2 = 0.045; addFx({ x: b.x, y: 1.75, z: b.z, vy: 0.5, life: 1.2, size: 0.9, grow: 2.4, color: '#e8e8e8', op: 0.5 }); }
      u.flame.scale.setScalar(2 + 0.6 * Math.sin(now / 40)); u.halo.material.opacity = b.tgt && locals.some((p) => p.id === b.tgt) ? 0.6 + 0.35 * Math.sin(now / 80) : 0.4;
    } else if (b.kind === 'g') {
      if (u.t <= 0) { u.t = 0.03; addFx({ x: b.x, y: 1.75, z: b.z, life: 0.45, size: 1.5, grow: -1.2, color: '#ffa020', add: true, op: 0.9 }); }
      u.ring.rotation.x = now / 220; u.ring.rotation.y = now / 310; u.halo.scale.setScalar(5.5 + Math.sin(now / 100));
    } else if (b.kind === 'f') {
      if (u.t <= 0) { u.t = 0.04; addFx({ x: b.x, y: 1.6, z: b.z, life: 0.25, size: 0.8, grow: -0.6, color: '#ffcf60', add: true, op: 0.8 }); }
    }
  }
  for (const [id, m] of bulletMeshes) if (!seen.has(id)) { scene.remove(m); bulletMeshes.delete(id); }
  const cseen = new Set();
  for (const c of sim.crates) {
    let m = crateMeshes.get(c[0]); if (!m) { m = makeCrate(c[3]); crateMeshes.set(c[0], m); }
    m.position.set(c[1], 1.9 + Math.sin(now / 350 + c[0]) * 0.35, c[2]); m.userData.m.rotation.y = now / 700; m.userData.ring.rotation.z = now / 500; cseen.add(c[0]);
  }
  for (const [id, m] of crateMeshes) if (!cseen.has(id)) { scene.remove(m); crateMeshes.delete(id); }

  trailT += dt;
  if (trailT > 0.3) { trailT = 0; for (const p of locals) { const tk = sim.tanks.get(p.id); if (tk && tk.alive) { const t = S.trails[p.id] || (S.trails[p.id] = []); t.push([tk.x, tk.z]); if (t.length > 90) t.shift(); } } }

  // aim preview for each local player
  for (const p of locals) {
    const tk = sim.tanks.get(p.id), l = aimLine(p.id, p.color);
    if (tk && tk.alive && sim.ph !== 'between' && sim.ph !== 'over') { const ls = S.snaps[S.snaps.length - 1], le = !tk.pred && ls && ls.tm.get(p.id), ax_ = le ? le[1] : tk.x, az_ = le ? le[2] : tk.z, ah_ = le ? le[3] : tk.h; S.aim[p.id] = predictPath(ax_, az_, ah_, p.id, sim); updateAimLine(l, S.aim[p.id]); }
    else { delete S.aim[p.id]; l.userData.ring.visible = false; }
  }

  const rects = layout(Math.max(1, locals.length), W, H);
  const views = rects.map((rect, i) => ({ rect, p: locals[i] || null }));
  renderer.setScissorTest(true);
  for (const v of views) {
    const r = v.rect;
    camera.aspect = r.w / r.h;
    const tk = v.p && sim.tanks.get(v.p.id);
    const md = (v.p && S.overview[v.p.id]) || 0, ov = !tk || md === 1, high = md === 0 || md === 3;
    if (!ov) placeCamera(v.p, tk, dt, high); else placeOverview(r.w / r.h);
    camera.updateProjectionMatrix();
    for (const [pid, m] of tankMeshes) { const mk = m.userData.marker; mk.visible = !m.userData.wreck && (ov || !(v.p && pid === v.p.id)); mk.scale.set(ov ? 9 : high ? 7.5 : 5.6, ov ? 6.2 : high ? 5.2 : 3.85, 1); mk.position.y = ov ? 8.5 : high ? 8 : 7.2; for (const gm of m.userData.ghosts) gm.visible = !m.userData.wreck && !(v.p && pid === v.p.id); }
    for (const [pid, l] of aimLines) { const show = !!(v.p && pid === v.p.id && S.aim[pid]); l.visible = show; l.userData.ring.visible = show && !!S.aim[pid].hit; }
    renderer.setViewport(r.x, H - r.y - r.h, r.w, r.h); renderer.setScissor(r.x, H - r.y - r.h, r.w, r.h);
    renderer.render(scene, camera);
  }
  renderer.setScissorTest(false);
  drawHud(views, sim, now, W, H);
}
requestAnimationFrame(frame);
