import * as THREE from 'three';

/* ============================== helpers / state ============================== */
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const angLerp = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };
const WALL_H = 4.2;
const POWER_INFO = { homing: ['HOMING MISSILE', '#ff6a4d', 'Flies straight 3s, then hunts'], mega: ['MEGA SHELL', '#ffb020', 'FIRE, then FIRE again to burst'], mine: ['LAND MINE', '#ff9a3d', 'FIRE drops it behind you'], decoy: ['DECOY TANK', '#c58bff', 'FIRE places a fake tank'] };

const MODE_INFO = {
  random:   { name: 'Random', icon: '🎲', unit: 'ROUND WINS', tag: 'A surprise mode every round', how: 'Every round is a different mode on its own designed map: duels, storms, blackouts, races, capture plates and more. Score once in a point mode to win the round. First to the round goal wins.' },
  classic:  { name: 'Open Duel', icon: '⚔', unit: 'ROUND WINS', tag: 'Last tank alive wins', how: 'Last tank alive wins the round. Shells bounce, crates drop power-ups. A new random maze every round.' },
  dust:     { name: 'Dust Front', icon: '🌪', unit: 'ROUND WINS', tag: 'Outrun the sandstorm', how: 'Be the last tank alive while a sandstorm closes in from one edge. A siren and a yellow line on the minimap show which corridors the storm swallows next. Caught behind the front? You get a short grace period to get out. Move early to line up bank shots at the exits everyone else must use.' },
  blackout: { name: 'City Blackout', icon: '🌧', unit: 'ROUND WINS', tag: 'Lights out. Listen and look.', how: 'Survive an elimination round while city blocks lose and regain power. In dark blocks, enemies vanish from the minimap and lose their through-wall outline and hit ring. Headlights, muzzle flashes and ricochet sparks give positions away. The dotted line still shows wall bounces, so take a blind bank shot where you last saw someone.' },
  toy:      { name: 'Block Party', icon: '🧱', unit: 'ROUND WINS', tag: 'Break the maze open', how: 'Be the last tank standing in a maze you can break open. Striped toy walls crack on the first standard shell and break on the second. Solid bricks always bounce shells. Blow open an escape route, or spend a shell removing the wall your opponent is using for bank shots.' },
  arcade:   { name: 'Bank Shot', icon: '🕹', unit: 'POINTS', tag: 'Bank shots score double', how: 'Respawn after every hit and race to the score target. A direct hit is worth 1 point, a hit after a wall bounce is worth 2 and gets a big 2× popup. You can only have 3 shells alive at a time, so every missed shot that keeps bouncing ties up a slot.' },
  ice:      { name: 'Ice Relay', icon: '❄', unit: 'ROUND WINS', tag: 'Race the checkpoints', how: 'Be the first to clear the checkpoints in order and cross the finish line. Ice lanes are faster but your tank slides through turns. Snow lanes give better control. A hit sends you back to your last checkpoint, so bank a shell into the next turn to stop the leader.' },
  phase:    { name: 'Phase Shift', icon: '🌀', unit: 'ROUND WINS', tag: 'Gates swap on the timer', how: 'Be the last tank alive while pairs of energy gates swap states on a countdown. Closed gates (magenta) reflect shells. Open gates (cyan) let tanks and shells pass. Time a shot through a gate just as it opens, or bait someone into a corridor before their escape route closes.' },
  foundry:  { name: 'Foundry Control', icon: '⚙', unit: 'CAPTURES', tag: 'Hold the plate alone', how: 'Fill the capture meter by holding the glowing control plate alone. Progress pauses while it is contested. A full meter earns a point and moves the plate to another sector. Steam vents burst now and then and hide anyone standing in them from the minimap and outlines. Every plate has at least two approaches, so clear it with a bank shot from outside.' },
  relic:    { name: 'Relic Run', icon: '🗿', unit: 'DELIVERIES', tag: 'Carry the relic home', how: 'Grab the neutral golden relic and carry it to the glowing extraction tile. Every delivery is a point. The carrier keeps their cannon but moves slightly slower, and the relic pings their location every few seconds. Any hit drops the relic where the carrier stood, so a well-placed ricochet turns a chase into a scramble.' },
};
const MODE_ORDER = ['random', 'classic', 'dust', 'blackout', 'toy', 'arcade', 'ice', 'phase', 'foundry', 'relic'];
const SKIN_LIST = [['std', 'Plain', 1], ['camo', 'Camo', 1], ['stripe', 'Stripes', 2], ['dots', 'Polka dots', 3], ['checker', 'Checker', 4], ['flame', 'Flames', 5], ['stars', 'Stars', 6], ['gold', 'Gold', 8]];
const PROF = Object.assign({ xp: 0, skin: 'camo', matches: 0, wins: 0 }, (() => { try { return JSON.parse(localStorage.getItem('rt-prof') || '{}'); } catch (e) { return {}; } })());
const saveProf = () => { try { localStorage.setItem('rt-prof', JSON.stringify(PROF)); } catch (e) {} };
const levelOf = (xp) => Math.floor(Math.sqrt(xp / 40)) + 1, lvStart = (L) => (L - 1) * (L - 1) * 40;
const S = window.__S = {
  ws: null, id: 0, code: '', hostId: 0, isHost: false, myPid: 0,
  players: [], phase: 'menu', goal: 5, msg: '', lobbyMode: 'classic', mods: true, target: 5, skinSent: {}, stats: null, winner: 0,
  round: null, rtt: 0, inlog: {}, pv: {}, overview: {}, snaps: [], pings: {}, trails: {}, views: {}, goUntil: 0, lastPhase: '',
};
const CFG = Object.assign({ music: 60, sfx: 90, shake: true, cam: 'calm', quality: 'auto' }, (() => { try { return JSON.parse(localStorage.getItem('rt-cfg') || '{}'); } catch (e) { return {}; } })());
const saveCfg = () => { try { localStorage.setItem('rt-cfg', JSON.stringify(CFG)); } catch (e) {} };
const pById = (id) => S.players.find((p) => p.id === id);
const localPlayers = () => S.players.filter((p) => p.owner === S.id && !p.bot);

/* ================================== network ================================== */
function connect(first) {
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  S.ws = ws;
  ws.onopen = () => { S.retry = 0; ws.send(JSON.stringify(first)); };
  ws.onmessage = (e) => onMsg(JSON.parse(e.data));
  ws.onclose = () => {
    if (S.ws !== ws || S.phase === 'menu') return;
    S.retry = (S.retry || 0) + 1;
    if (S.code && S.retry <= 6) { toast('Connection lost, reconnecting (' + S.retry + ')…'); setTimeout(() => { if (S.ws === ws) connect({ t: 'join', code: S.code, name: ($('jname') && $('jname').value.trim()) || 'Player' }); }, Math.min(4000, 600 * S.retry)); }
    else { toast('Disconnected from the game.'); setTimeout(() => location.reload(), 1800); }
  };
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
    if (S.code && S.isHost) { clearInterval(iv); kinds.forEach((k) => send({ t: 'addLocal', ctl: k })); for (let i = 0; i < bots; i++) send({ t: 'addBot' }); }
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
$('modsOn').onchange = (e) => send({ t: 'mods', on: e.target.checked });
$('stClose').onclick = () => hideEl('stats'); $('stAgain').onclick = () => { hideEl('stats'); send({ t: 'start' }); }; $('stLobby').onclick = () => { hideEl('stats'); send({ t: 'lobby' }); };
$('btnStart').onclick = () => { $('lobbyErr').textContent = ''; showHowTo(() => send({ t: 'start' })); };
$('copyLink').onclick = () => { const u = $('inviteUrl'); u.select(); try { navigator.clipboard.writeText(u.value); } catch (e) { document.execCommand('copy'); } $('copyLink').textContent = 'Copied!'; setTimeout(() => ($('copyLink').textContent = 'Copy link'), 1600); };
let _lastHover = null;
addEventListener('mouseover', (e) => { const b = e.target.closest && e.target.closest('.mbtn,#goSolo'); if (b && b !== _lastHover && AC) SFX.tick(); _lastHover = b || null; });
$('mute').onclick = () => { audioInit(); Music.toggle(); };
updateProf();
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
  const mi = MODE_INFO[S.lobbyMode] || MODE_INFO.classic;
  h += '</div><div class="hgrid"><div><h3>' + mi.icon + ' ' + mi.name + '</h3><p>' + mi.how + '</p><p>First to <b>' + S.target + '</b> ' + mi.unit.toLowerCase() + ' wins the match.</p></div>' +
    '<div><h3>One hit and you are out</h3><p>Any shell kills a tank, yours too, so watch your own bounces. You can have only <b>3 shells</b> alive at once: you fire again when one disappears. The dotted line shows your bounce path, a red ring means a hit.</p></div>' +
    '<div><h3>Power-ups</h3><p><b style="color:#ff6a4d">Homing missile</b>: for 3 seconds it flies and bounces like a normal shell. Then it slows to tank speed and hunts the nearest tank (even you!). Run, or hide until it burns out. A red heart warns you.</p><p><b style="color:#ffb020">Mega shell</b>: slow. Press fire again to burst into shrapnel that pierces walls.</p><p><b style="color:#5fe3ff">Shield</b>: blocks the next hit.</p><p><b style="color:#ff9a3d">Mine</b>: fire to drop it behind you. <b style="color:#c58bff">Decoy</b>: a fake tank that draws missiles. <b style="color:#7dff8a">Radar</b>: see every tank for 9s. <b style="color:#ff7aa8">Repair</b>: +1 heart.</p></div>' +
    '<div><h3>Good to know</h3><p>You see faint enemy outlines through walls. Shells bounce, so you can hit yourself. A random twist can change a round (speed rush, glass cannons...). Win matches to earn XP and unlock tank paint. <kbd>M</kbd> toggles music.</p></div></div>';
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
function buildModes() {
  const box = $('modes'); if (!box.children.length) {
    MODE_ORDER.forEach((id) => { const b = document.createElement('button'); b.className = 'mode'; b.dataset.id = id; b.innerHTML = `<i>${MODE_INFO[id].icon}</i><b>${MODE_INFO[id].name}</b>`; b.onclick = () => { if (S.isHost) send({ t: 'mode', id }); }; box.appendChild(b); });
  }
  for (const b of box.children) { b.classList.toggle('on', b.dataset.id === S.lobbyMode); b.disabled = !S.isHost && b.dataset.id !== S.lobbyMode; }
  const mi = MODE_INFO[S.lobbyMode] || MODE_INFO.classic; $('modeDesc').innerHTML = `<b style="color:var(--gold)">${mi.name}.</b> ${mi.how}`;
}
function updateProf() {
  const L = levelOf(PROF.xp), a = lvStart(L), b = lvStart(L + 1);
  $('profBar').innerHTML = `<span class="lvl">LV ${L}</span><span class="xpbar"><i style="width:${Math.round((PROF.xp - a) / (b - a) * 100)}%"></i></span><span class="xpn">${PROF.xp - a}/${b - a} XP</span>`;
  $('profBar2').innerHTML = $('profBar').innerHTML;
}
function showStats(m) {
  const rows = (m.stats || []).map((st) => ({ st, p: pById(st.id) })).filter((r) => r.p).sort((a, b) => b.p.score - a.p.score);
  const win = pById(m.winner), me = localPlayers()[0], myst = me && (m.stats || []).find((x) => x.id === me.id);
  let h = `<table class="stt"><tr><th></th><th>Tank</th><th>Score</th><th>Kills</th><th>Bank</th><th>Deaths</th><th>Shots</th></tr>`;
  rows.forEach(({ st, p }) => { h += `<tr class="${p.id === m.winner ? 'win' : ''}"><td><i style="background:${p.color}"></i></td><td>${p.name.replace(/[<>&]/g, '')}${p.id === m.winner ? ' 🏆' : ''}</td><td>${p.score}</td><td>${st.k}</td><td>${st.bank}</td><td>${st.d}</td><td>${st.shots}</td></tr>`; });
  h += '</table>';
  let xpHtml = '';
  if (myst) {
    const gain = 25 + 15 * myst.k + 10 * myst.bank + 30 * myst.caps + 5 * myst.rw + (m.winner === me.id ? 150 : 0), oldL = levelOf(PROF.xp);
    PROF.xp += gain; PROF.matches++; if (m.winner === me.id) PROF.wins++; saveProf();
    const L = levelOf(PROF.xp), unl = SKIN_LIST.filter((k) => k[2] > oldL && k[2] <= L).map((k) => k[1]);
    xpHtml = `<div class="xpbox"><b>+${gain} XP</b> <span>(25 played${myst.k ? ' + ' + 15 * myst.k + ' kills' : ''}${myst.bank ? ' + ' + 10 * myst.bank + ' bank shots' : ''}${myst.caps ? ' + ' + 30 * myst.caps + ' objectives' : ''}${m.winner === me.id ? ' + 150 win' : ''})</span><div id="profBar3" class="prof"></div>${L > oldL ? `<p class="lvup">LEVEL UP! You are level ${L}.${unl.length ? ' New tank paint: ' + unl.join(', ') + '.' : ''}</p>` : ''}</div>`;
  }
  $('statsTitle').textContent = win ? `${win.name} wins!` : 'Match over';
  $('statsBody').innerHTML = h + xpHtml;
  if ($('profBar3')) { const L = levelOf(PROF.xp), a = lvStart(L), b = lvStart(L + 1); $('profBar3').innerHTML = `<span class="lvl">LV ${L}</span><span class="xpbar"><i style="width:${Math.round((PROF.xp - a) / (b - a) * 100)}%"></i></span><span class="xpn">${PROF.xp - a}/${b - a} XP</span>`; }
  $('stAgain').style.display = $('stLobby').style.display = S.isHost ? 'inline-block' : 'none';
  $('stats').style.display = 'flex'; SFX.win();
}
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
      const sk = document.createElement('select'); sk.className = 'skin'; sk.title = 'Tank paint (unlock more by leveling up)'; const L = levelOf(PROF.xp);
      SKIN_LIST.forEach(([id, nm, lv]) => { const o = document.createElement('option'); o.value = id; o.textContent = L >= lv ? nm : `${nm} (Lv ${lv})`; o.disabled = L < lv; sk.appendChild(o); }); sk.value = p.skin || 'camo';
      sk.onchange = () => { if (p === localPlayers()[0]) { PROF.skin = sk.value; saveProf(); } send({ t: 'style', pid: p.id, skin: sk.value }); };
      row.insertBefore(sk, tag);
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
  buildModes(); updateProf();
  $('modsOn').checked = S.mods; $('modsOn').disabled = !S.isHost;
  $('goalUnit').textContent = (MODE_INFO[S.lobbyMode] || MODE_INFO.classic).unit.toLowerCase();
  updateQR();
}
function onMeta(m) {
  S.players = m.players; S.hostId = m.host; S.isHost = m.host === S.id; S.goal = m.goal; S.msg = m.msg; S.lobbyMode = m.mode || 'classic'; S.rand = !!m.rand; S.mods = m.mods !== false; S.target = m.target || m.goal; S.winner = m.winner || 0;
  { const mine1 = localPlayers()[0]; if (mine1 && !S.skinSent[mine1.id]) { S.skinSent[mine1.id] = 1; if (mine1.skin !== PROF.skin) send({ t: 'style', pid: mine1.id, skin: PROF.skin }); } }
  const was = S.phase; S.phase = m.phase;
  if (m.phase === 'count' && was !== 'count') { S.goUntil = 0; }
  if (m.phase === 'count' && !S.isHost) $('howto').style.display = 'none';
  if (m.phase === 'play' && was === 'count') S.goUntil = performance.now() + 900;
  // A remote player's own player id (for phone pairing) is the one this screen owns.
  if (!S.isHost) { const mine = S.players.find((p) => p.owner === S.id); if (mine) S.myPid = mine.id; }
  if (m.phase === 'lobby') { $('ui').classList.remove('off'); updateLobby(); }
  else { $('ui').classList.add('off'); }
  if (m.phase === 'over' && was !== 'over') showStats(m); else if (m.phase !== 'over') hideEl('stats');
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
function updateTouchUI() { document.body.classList.toggle('touchui', !!isTouch());
  $('touch').style.display = isTouch() && S.phase !== 'lobby' && S.phase !== 'menu' ? 'block' : 'none'; }
updateTouchUI();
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
let revIn = null, AC = null, master = null, noiseBuf = null, eng = null, sfxGain = null;
function audioInit() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const comp = AC.createDynamicsCompressor(); master = AC.createGain(); master.gain.value = 0.9;
    master.connect(comp); comp.connect(AC.destination); sfxGain = AC.createGain(); sfxGain.gain.value = CFG.sfx / 100; sfxGain.connect(master);
    try { const cv = AC.createConvolver(), il = Math.floor(AC.sampleRate * 1.6), ib = AC.createBuffer(2, il, AC.sampleRate); for (let c = 0; c < 2; c++) { const dd = ib.getChannelData(c); for (let i = 0; i < il; i++) dd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / il, 3.2); } cv.buffer = ib; const rg = AC.createGain(); rg.gain.value = 0.2; sfxGain.connect(cv); cv.connect(rg); rg.connect(master); revIn = cv; } catch (e) {}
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
  click() { noiseBurst(0.18, 0, 0.03, 6000, 2500, 'highpass'); osc('square', 180, 90, 0.07, 0.12); osc('sine', 1500, 1100, 0.04, 0.05); noiseBurst(0.1, 0, 0.06, 900, 300); },
  tick() { osc('triangle', 1900, 1700, 0.025, 0.035); noiseBurst(0.05, 0, 0.02, 7000, 4000, 'highpass'); },
  back() { osc('square', 440, 260, 0.07, 0.07); },
  beep(f) { osc('square', f, f, 0.13, 0.12); },
  go() { osc('square', 880, 880, 0.35, 0.14); osc('sine', 1320, 1320, 0.35, 0.1); },
  heart() { osc('sine', 78, 42, 0.14, 0.6); osc('sine', 66, 38, 0.14, 0.42, 0, 0.17); },
  missile(v, p) { noiseBurst(0.5 * v, p, 0.7, 500, 5000, 'bandpass'); osc('sawtooth', 160, 520, 0.6, 0.18 * v, p); },
  mega(v, p) { osc('sine', 110, 28, 0.6, 0.9 * v, p); noiseBurst(0.5 * v, p, 0.4, 1500, 150); osc('square', 400, 90, 0.1, 0.14 * v, p); },
  burst(v, p) { noiseBurst(1.0 * v, p, 0.9, 3500, 200); osc('sine', 95, 24, 0.9, 1.0 * v, p); for (let i = 0; i < 6; i++) noiseBurst(0.22 * v, p, 0.12, 6000, 1800, 'highpass', 0.05 + i * 0.07); },
  portal(v, p) { osc('sine', 300, 1400, 0.25, 0.16 * v, p); osc('triangle', 1400, 400, 0.3, 0.12 * v, p, 0.08); noiseBurst(0.1 * v, p, 0.3, 6000, 1200, 'highpass'); },
  thunk(v, p) { osc('sine', 130, 60, 0.12, 0.35 * v, p); noiseBurst(0.18 * v, p, 0.08, 1500, 300); },
  win() { [523, 659, 784, 1047].forEach((f, i) => osc('triangle', f, f, 0.22, 0.16, 0, i * 0.13)); },
  hit(v, p) { noiseBurst(0.45 * v, p, 0.16, 3200, 400); osc('sine', 220, 60, 0.22, 0.6 * v, p); osc('square', 700, 200, 0.06, 0.1 * v, p); },
  repair(v) { [660, 880, 1320].forEach((f, i) => osc('sine', f, f, 0.14, 0.14 * v, 0, i * 0.07)); },
  radar(v) { osc('sine', 400, 1600, 0.6, 0.12 * v); osc('sine', 800, 3200, 0.6, 0.06 * v, 0, 0.1); },
  mineSet(v, p) { osc('square', 300, 200, 0.06, 0.1 * v, p); osc('square', 200, 320, 0.06, 0.1 * v, p, 0.08); },
  decoy(v, p) { osc('sawtooth', 500, 1400, 0.35, 0.1 * v, p); osc('sine', 1000, 300, 0.3, 0.12 * v, p); },
  crack(v, p) { noiseBurst(0.4 * v, p, 0.1, 4000, 800, 'highpass'); osc('square', 160, 70, 0.08, 0.2 * v, p); },
  wallbreak(v, p) { noiseBurst(0.8 * v, p, 0.35, 3000, 200); osc('sine', 120, 40, 0.3, 0.7 * v, p); for (let i = 0; i < 5; i++) noiseBurst(0.2 * v, p, 0.06, 5000, 1500, 'highpass', 0.04 + i * 0.05); },
  siren() { for (let i = 0; i < 3; i++) { osc('sawtooth', 500, 900, 0.5, 0.12, 0, i * 1.0); osc('sawtooth', 900, 500, 0.5, 0.12, 0, i * 1.0 + 0.5); } },
  rumble() { osc('sine', 52, 24, 1.2, 0.8); noiseBurst(0.5, 0, 1.2, 500, 60); },
  power(on) { (on ? [400, 600, 900] : [900, 520, 260]).forEach((f, i) => osc('square', f, f * (on ? 1.05 : 0.9), 0.12, 0.09, 0, i * 0.09)); if (!on) noiseBurst(0.18, 0, 0.3, 3000, 200); },
  gate() { osc('sine', 300, 1300, 0.4, 0.12); noiseBurst(0.15, 0, 0.4, 6000, 800, 'highpass'); osc('sine', 1300, 300, 0.4, 0.1, 0, 0.4); },
  checkpoint(v, p) { [784, 988, 1319].forEach((f, i) => osc('triangle', f, f, 0.12, 0.16 * v, p, i * 0.07)); },
  rewind(v, p) { osc('sawtooth', 1200, 200, 0.4, 0.12 * v, p); noiseBurst(0.2 * v, p, 0.3, 5000, 500, 'bandpass'); },
  capture() { [523, 659, 784, 1047, 1319].forEach((f, i) => osc('square', f, f, 0.14, 0.09, 0, i * 0.08)); osc('sine', 130, 65, 0.5, 0.5); },
  relicGrab() { [440, 554, 659, 880].forEach((f, i) => osc('triangle', f, f, 0.14, 0.15, 0, i * 0.07)); },
  relicDrop() { osc('sawtooth', 500, 120, 0.4, 0.14); noiseBurst(0.25, 0, 0.3, 2000, 300); },
  ping(v, p) { osc('sine', 1500, 1500, 0.5, 0.1 * v, p); osc('sine', 1500, 1500, 0.5, 0.05 * v, p, 0.15); },
  jingle(big) { (big ? [523, 659, 784, 1047, 1319, 1047, 1319, 1568] : [880, 1175]).forEach((f, i) => osc('square', f, f, 0.09, 0.11, 0, i * 0.075)); },
  spawn(v, p) { osc('sine', 300, 1200, 0.3, 0.1 * v, p); },
};

const aliveCount = () => S.aliveN || 9;
/* ---- procedural military march music ---- */
const Music = (() => {
  const mv = () => CFG.music / 100 * 0.8; let on = true, timer = null, step = 0, nextT = 0, gain = null, started = false;
  const BPM = 112, SP = 60 / BPM / 4, ROOTS = [0, -4, -2, -5], TRI = [[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 3, 7]];
  const hz = (semi) => 55 * Math.pow(2, (semi + (KEYS[keyI % KEYS.length] || 0)) / 12);
  const KEYS = [0, 2, -2, 3], PENT = [0, 3, 5, 7, 10]; let keyI = 0, lastPh = '';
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
    const lvl = !fight ? 0 : (aliveCount() <= 2 ? 2 : 1), key = KEYS[keyI % KEYS.length];
    if (lvl >= 1 && k % 2 === 1 && ((i * 7 + bar * 3 + k) % 5 < 2)) tone(t, 'square', hz(ROOTS[bar] + key + 24 + PENT[(i * 3 + k) % 5]), SP * 1.6, 0.03, 2600, 0.004);
    if (lvl === 2) { if (k % 2 === 1) nz(t, 0.03, 0.08, 9000, 7000, 'highpass'); if (k % 4 === 0) tone(t, 'sawtooth', hz(ROOTS[bar] - 12), SP * 1.8, 0.16, 320); if (k === 15) snare(t, 0.25); }
    if (!fight && k === 0) for (const n of TRI[bar]) tone(t, 'sine', hz(ROOTS[bar] + 24 + n), SP * 14, 0.025, 1800, 0.4);
    if (fight && k === 0 && bar % 2 === 1) tone(t, 'sawtooth', hz(ROOTS[bar] + 31), SP * 6, 0.035, 2200, 0.04);
  }
  function tick() { if (!AC || !on) return; if (S.phase !== lastPh) { if (S.phase === 'count') keyI++; lastPh = S.phase; } while (nextT < AC.currentTime + 0.2) { play(step++, nextT); nextT += SP; } }
  return {
    start() { if (started || !AC) return; started = true; gain = AC.createGain(); gain.gain.value = on ? mv() : 0; gain.connect(master); if (revIn) { const mg = AC.createGain(); mg.gain.value = 0.35; gain.connect(mg); mg.connect(revIn); } nextT = AC.currentTime + 0.1; timer = setInterval(tick, 40); },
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
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const HAZE = '#f3dca8';
const scene = new THREE.Scene();
scene.background = new THREE.Color(HAZE);
scene.fog = new THREE.Fog(HAZE, 85, 340);
const hemi = new THREE.HemisphereLight('#cfe6ff', '#d9a95a', 1.0); scene.add(hemi); let skyDome = null, skyBase = null, groundMesh = null;
const sun = new THREE.DirectionalLight('#fff0cc', 1.0);
sun.position.set(100, 150, 90); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 80, bottom: -80, near: 10, far: 400 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.035; sun.shadow.radius = 3;
const rim = new THREE.DirectionalLight('#8fb4ff', 0.28); rim.position.set(-90, 60, -80); scene.add(rim);
scene.add(sun); scene.add(sun.target);
const world = new THREE.Group(); scene.add(world);
let qLow = false;   // phones start in the light mode
let qScale = 1;
const qIsLow = () => CFG.quality === 'low' || (CFG.quality === 'auto' && qLow);
let fw = 0, fh = 0, fpr = 0;
function fitRenderer(W, H) { const pr = renderer.getPixelRatio(); if (W !== fw || H !== fh || pr !== fpr) { renderer.setSize(W, H, false); fw = W; fh = H; fpr = pr; } }
function applyQuality() {
  const q = CFG.quality, low = q === 'low' || (q === 'auto' && qLow);
  const px = S.mode === 'arcade' && S.round; renderer.setPixelRatio(px ? (low ? 0.4 : 0.5) : low ? 1 : Math.min(devicePixelRatio || 1, q === 'high' ? 2.5 : 2) * qScale); $('gl').style.imageRendering = px ? 'pixelated' : ''; fpr = -1;
  if (renderer.shadowMap.enabled === low) { renderer.shadowMap.enabled = !low; scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => (m.needsUpdate = true)); }); }
}
applyQuality();
let fpsAcc = 0, fpsN = 0;
const camera = new THREE.PerspectiveCamera(70, 1, 0.3, 1600);
const srgb = (t) => { if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t; };
function cvs(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

/* cartoon (toon) shading: 3 flat light bands */
const grainBump = (() => {
  const [c, x] = cvs(256, 256); x.fillStyle = '#808080'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) { const v = 90 + Math.random() * 90 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2); }
  x.lineCap = 'round'; for (let i = 0; i < 70; i++) { x.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.4)'; x.lineWidth = 0.6 + Math.random(); const a = Math.random() * 256, b = Math.random() * 256, l = 6 + Math.random() * 26, an = Math.random() * 6.28; x.beginPath(); x.moveTo(a, b); x.lineTo(a + Math.cos(an) * l, b + Math.sin(an) * l); x.stroke(); }
  for (let i = 0; i < 14; i++) { x.fillStyle = 'rgba(0,0,0,.25)'; x.beginPath(); x.arc(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 7, 0, 6.28); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
})();
const toonGrad = (() => { const d = new THREE.DataTexture(new Uint8Array([95, 165, 255]), 3, 1, THREE.RedFormat); d.minFilter = d.magFilter = THREE.NearestFilter; d.needsUpdate = true; return d; })();
const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: toonGrad, ...extra });
const toonB = (color, extra = {}) => toon(color, { bumpMap: grainBump, bumpScale: 0.9, ...extra });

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
  dome.renderOrder = -1; scene.add(dome); skyDome = dome; skyBase = dome.material.map;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ color: '#dcae62' }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.15; ground.receiveShadow = true; scene.add(ground); groundMesh = ground;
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
  const [c, x] = cvs(128, 32);
  x.fillStyle = '#17171b'; x.fillRect(0, 0, 128, 32);
  for (let i = 0; i < 8; i++) {
    const bx = i * 16 + 1;
    const gr = x.createLinearGradient(0, 0, 0, 32); gr.addColorStop(0, '#5a5a64'); gr.addColorStop(0.5, '#3b3b44'); gr.addColorStop(1, '#2a2a31');
    x.fillStyle = gr; x.beginPath(); x.roundRect(bx, 2, 13, 28, 2); x.fill();
    x.fillStyle = 'rgba(255,255,255,.22)'; x.fillRect(bx + 1, 3, 11, 2);
    x.fillStyle = '#6d6d78'; x.fillRect(bx + 5, 10, 3, 12);                            // guide horn
    x.fillStyle = '#0d0d10'; for (const py of [6, 26]) { x.beginPath(); x.arc(bx + 6.5, py, 1.6, 0, 6.28); x.fill(); }   // pins
    x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(bx + 12, 2, 1, 28);
  }
  for (let k = 0; k < 160; k++) { x.fillStyle = Math.random() < 0.6 ? 'rgba(120,90,50,.35)' : 'rgba(0,0,0,.3)'; x.fillRect(Math.random() * 128, Math.random() * 32, 2, 1); }   // mud and wear
  const t = srgb(new THREE.CanvasTexture(c)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 1); t.anisotropy = 4;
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

function wallGeometries(rects, tintFn) {
  const S_ = { p: [], n: [], u: [], c: [], i: [] }, T_ = { p: [], n: [], i: [] };
  let vc = [1, 1, 1];
  const quad = (g, ps, n, uvs, cols) => {
    const base = g.p.length / 3;
    ps.forEach((p, k) => { g.p.push(p[0], p[1], p[2]); g.n.push(n[0], n[1], n[2]); if (uvs) g.u.push(uvs[k][0], uvs[k][1]); if (cols) g.c.push(cols[k] * vc[0], cols[k] * vc[1], cols[k] * vc[2]); });
    g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const H = WALL_H, K = 4;
  rects.forEach((r, ri) => {
    const { x0, x1, z0, z1 } = r;
    if (tintFn) vc = tintFn(r, ri); else { const v = 0.84 + ((Math.sin(x0 * 12.9898 + z0 * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.16; vc = [v, v, v]; }
    quad(S_, [[x1, 0, z1], [x1, 0, z0], [x1, H, z0], [x1, H, z1]], [1, 0, 0], [[z1 / K, 0], [z0 / K, 0], [z0 / K, H / K], [z1 / K, H / K]], [0.7, 0.7, 1, 1]);
    quad(S_, [[x0, 0, z0], [x0, 0, z1], [x0, H, z1], [x0, H, z0]], [-1, 0, 0], [[z0 / K, 0], [z1 / K, 0], [z1 / K, H / K], [z0 / K, H / K]], [0.7, 0.7, 1, 1]);
    quad(S_, [[x0, 0, z1], [x1, 0, z1], [x1, H, z1], [x0, H, z1]], [0, 0, 1], [[x0 / K, 0], [x1 / K, 0], [x1 / K, H / K], [x0 / K, H / K]], [0.7, 0.7, 1, 1]);
    quad(S_, [[x1, 0, z0], [x0, 0, z0], [x0, H, z0], [x1, H, z0]], [0, 0, -1], [[x1 / K, 0], [x0 / K, 0], [x0 / K, H / K], [x1 / K, H / K]], [0.7, 0.7, 1, 1]);
    quad(T_, [[x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1]], [0, 1, 0], null, null);
    const bx = (d, y0, y1) => { const a = x0 - d, b = x1 + d, c = z0 - d, e = z1 + d;           // a slightly wider ring: cap lip and base skirt
      quad(T_, [[b, y0, e], [b, y0, c], [b, y1, c], [b, y1, e]], [1, 0, 0]); quad(T_, [[a, y0, c], [a, y0, e], [a, y1, e], [a, y1, c]], [-1, 0, 0]);
      quad(T_, [[a, y0, e], [b, y0, e], [b, y1, e], [a, y1, e]], [0, 0, 1]); quad(T_, [[b, y0, c], [a, y0, c], [a, y1, c], [b, y1, c]], [0, 0, -1]);
      quad(T_, [[a, y1, c], [b, y1, c], [b, y1, e], [a, y1, e]], [0, 1, 0]); };
    bx(0.14, H - 0.28, H + 0.12); bx(0.1, 0, 0.55);
  });
  const mk = (g, withUV) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
    if (withUV) { geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.u, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3)); }
    geo.setIndex(g.i); return geo;
  };
  return [mk(S_, true), mk(T_, false)];
}

/* ============================ the look of each map ============================ */
const GONE = { x0: -9999, x1: -9998, z0: -9999, z1: -9998, f: 0 };
const texCache = {};
const memo = (k, f) => texCache[k] || (texCache[k] = f());
function tile(w, h, draw, near) {
  const [c, x] = cvs(w, h); draw(x, w, h);
  const t = srgb(new THREE.CanvasTexture(c)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  if (near) t.magFilter = t.minFilter = THREE.NearestFilter;
  return t;
}
const speck = (x, w, h, n, cols, s = 2) => { for (let i = 0; i < n; i++) { x.fillStyle = cols[i % cols.length]; x.fillRect(Math.random() * w, Math.random() * h, s, s); } };
const crack = (x, w, h, n, col) => { x.strokeStyle = col; x.lineWidth = 1.5; for (let i = 0; i < n; i++) { let cx = Math.random() * w, cy = Math.random() * h; x.beginPath(); x.moveTo(cx, cy); for (let k = 0; k < 6; k++) { cx += (Math.random() - 0.5) * 46; cy += (Math.random() - 0.5) * 46; x.lineTo(cx, cy); } x.stroke(); } };

const FLOORS = {
  sand: () => floorTex,
  asphalt: () => memo('f-asph', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#2a2e38'; x.fillRect(0, 0, w, h); speck(x, w, h, 6000, ['rgba(255,255,255,.07)', 'rgba(0,0,0,.2)']); crack(x, w, h, 6, 'rgba(0,0,0,.5)');
    x.fillStyle = 'rgba(255,214,90,.55)'; for (let i = 0; i < 4; i++) x.fillRect(18 + i * 64, 124, 38, 6);
    for (const [px, py, r] of [[70, 190, 54], [200, 70, 40]]) { const g = x.createRadialGradient(px, py, 3, px, py, r); g.addColorStop(0, 'rgba(130,165,215,.38)'); g.addColorStop(1, 'rgba(130,165,215,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }
  })),
  baseplate: () => memo('f-base', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#2f6fd8'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const cx = 32 + i * 64, cy = 32 + j * 64, g = x.createRadialGradient(cx - 6, cy - 6, 2, cx, cy, 22); g.addColorStop(0, '#7db0ff'); g.addColorStop(0.6, '#3f82ec'); g.addColorStop(1, '#1f55b0'); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, 21, 0, 6.28); x.fill(); x.strokeStyle = 'rgba(10,30,90,.6)'; x.lineWidth = 2; x.stroke(); }
  })),
  grass: () => memo('f-grass', () => tile(128, 128, (x, w, h) => {
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#58b94c' : '#4fae45'; x.fillRect(i * 16, j * 16, 16, 16); }
    for (let i = 0; i < 40; i++) { x.fillStyle = Math.random() < 0.5 ? '#6fd25f' : '#3f9a39'; x.fillRect(Math.floor(Math.random() * 16) * 8, Math.floor(Math.random() * 16) * 8, 8, 8); }
  }, true)),
  snow: () => memo('f-snow', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#eef5fb'; x.fillRect(0, 0, w, h); speck(x, w, h, 4000, ['rgba(160,190,225,.35)', 'rgba(255,255,255,.9)']);
    for (let i = 0; i < 8; i++) { const cx = Math.random() * w, cy = Math.random() * h, g = x.createRadialGradient(cx, cy, 2, cx, cy, 30); g.addColorStop(0, 'rgba(150,180,220,.28)'); g.addColorStop(1, 'rgba(150,180,220,0)'); x.fillStyle = g; x.fillRect(cx - 30, cy - 30, 60, 60); }
  })),
  scifi: () => memo('f-sci', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#1c2236'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#222a42' : '#1a2034'; x.fillRect(i * 128 + 4, j * 128 + 4, 120, 120); x.strokeStyle = 'rgba(90,220,255,.55)'; x.lineWidth = 2; x.strokeRect(i * 128 + 8, j * 128 + 8, 112, 112); x.fillStyle = 'rgba(255,170,60,.7)'; x.fillRect(i * 128 + 20, j * 128 + 20, 16, 3); x.fillRect(i * 128 + 92, j * 128 + 100, 16, 3); }
    speck(x, w, h, 1500, ['rgba(255,255,255,.06)']);
  })),
  metal: () => memo('f-metal', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#4a3f38'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#51453d' : '#443a33'; x.fillRect(i * 32 + 2, j * 32 + 2, 28, 28); x.strokeStyle = 'rgba(0,0,0,.5)'; x.beginPath(); x.moveTo(i * 32 + 6, j * 32 + 16); x.lineTo(i * 32 + 26, j * 32 + 16); x.moveTo(i * 32 + 16, j * 32 + 6); x.lineTo(i * 32 + 16, j * 32 + 26); x.stroke(); }
    speck(x, w, h, 2500, ['rgba(255,170,90,.12)', 'rgba(0,0,0,.2)']);
    x.strokeStyle = 'rgba(255,190,40,.65)'; x.lineWidth = 6; x.setLineDash([22, 18]); x.beginPath(); x.moveTo(0, 128); x.lineTo(256, 128); x.stroke(); x.setLineDash([]);
  })),
  moss: () => memo('f-moss', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#6d7358'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = `hsl(${78 + Math.random() * 20},${14 + Math.random() * 10}%,${38 + Math.random() * 10}%)`; x.fillRect(i * 64 + 3, j * 64 + 3, 58, 58); }
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(${40 + Math.random() * 40},${120 + Math.random() * 60},50,.5)`; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 3 + Math.random() * 8, 0, 6.28); x.fill(); }
    x.strokeStyle = 'rgba(30,30,20,.55)'; x.lineWidth = 3; for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, h); x.moveTo(0, i * 64); x.lineTo(w, i * 64); x.stroke(); }
  })),
};
const WALLS = {
  concrete: () => ({ tex: stoneTex, top: '#7a8068' }),
  sandpanel: () => ({ top: '#a08c68', tex: memo('w-sandpanel', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#e0c690'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 2; i++) { const g2 = x.createLinearGradient(0, 0, 0, h); g2.addColorStop(0, '#f0dcae'); g2.addColorStop(1, '#d2b583'); x.fillStyle = g2; x.fillRect(i * 128 + 5, 22, 118, 190); x.strokeStyle = 'rgba(70,52,30,.6)'; x.lineWidth = 3; x.strokeRect(i * 128 + 5, 22, 118, 190);
      for (const [bx, by] of [[20, 38], [108, 38], [20, 196], [108, 196]]) { x.fillStyle = '#6b5a40'; x.beginPath(); x.arc(i * 128 + bx, by, 5, 0, 6.28); x.fill(); x.fillStyle = 'rgba(255,240,200,.5)'; x.beginPath(); x.arc(i * 128 + bx - 1, by - 1, 2, 0, 6.28); x.fill(); } }
    x.fillStyle = '#3a342c'; x.fillRect(0, 0, w, 20);
    x.save(); x.beginPath(); x.rect(0, 222, w, 34); x.clip(); x.fillStyle = '#e6b52a'; x.fillRect(0, 222, w, 34); x.fillStyle = '#1d1d1a'; for (let k = -2; k < 18; k++) { x.beginPath(); x.moveTo(k * 24, 256); x.lineTo(k * 24 + 12, 256); x.lineTo(k * 24 + 34, 222); x.lineTo(k * 24 + 22, 222); x.fill(); } x.restore();
    speck(x, w, h, 2200, ['rgba(90,60,30,.18)', 'rgba(255,240,210,.12)']); crack(x, w, h, 3, 'rgba(60,40,20,.35)');
  })) }),
  brick: () => ({ top: '#4a3a3a', tex: memo('w-brick', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#5b5560'; x.fillRect(0, 0, w, h);
    for (let r = 0; r < 8; r++) for (let q = -1; q < 4; q++) { const ox = (r % 2) * 32, bx = q * 64 + ox; x.fillStyle = `hsl(${12 + Math.random() * 10},${38 + Math.random() * 14}%,${26 + Math.random() * 12}%)`; x.fillRect(bx + 2, r * 32 + 2, 60, 28); x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(bx + 2, r * 32 + 2, 60, 3); }
    speck(x, w, h, 1800, ['rgba(0,0,0,.2)', 'rgba(255,255,255,.07)']);
    x.fillStyle = '#5f6677'; x.fillRect(0, 222, w, 34); x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect(0, 222, w, 3); x.fillStyle = 'rgba(0,0,0,.3)'; x.fillRect(0, 252, w, 4);
    for (let i = 0; i < 5; i++) { const sx = Math.random() * w, g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(20,30,40,.0)'); g.addColorStop(1, 'rgba(20,30,40,.35)'); x.fillStyle = g; x.fillRect(sx, 0, 4 + Math.random() * 5, h); }
  })) }),
  lego: () => ({ top: '#ffffff', tex: memo('w-lego', () => tile(128, 128, (x, w, h) => {
    x.fillStyle = '#f4f4f4'; x.fillRect(0, 0, w, h); const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,.6)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.2)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.strokeStyle = 'rgba(0,0,0,.28)'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, w - 3, h - 3); x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w, h / 2); x.stroke();
  })), tint: (r, i) => pick([[0.95, 0.2, 0.2], [1, 0.82, 0.1], [0.2, 0.75, 0.3], [0.2, 0.5, 1], [1, 0.5, 0.15]]) }),
  pixel: () => ({ top: '#8fa08a', tex: memo('w-pix', () => tile(128, 128, (x, w, h) => {
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { const l = 44 + Math.random() * 16; x.fillStyle = `hsl(${100 + Math.random() * 20},${8 + Math.random() * 10}%,${l}%)`; x.fillRect(i * 8, j * 8, 8, 8); if (Math.random() < 0.12) { x.fillStyle = '#3f8f3a'; x.fillRect(i * 8, j * 8, 8, 8); } }
    x.fillStyle = 'rgba(0,0,0,.35)'; for (let k = 0; k < 4; k++) { x.fillRect(0, k * 32, w, 3); x.fillRect(k * 32 + (k % 2) * 16, 0, 3, h); }
  }, true)) }),
  rock: () => ({ top: '#f4f8fc', tex: memo('w-rock', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#8a98ad'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { const cx = Math.random() * w, cy = Math.random() * h, r = 20 + Math.random() * 30, a = Math.random() * 6; x.fillStyle = `hsl(215,${12 + Math.random() * 10}%,${42 + Math.random() * 22}%)`; x.beginPath(); x.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); x.lineTo(cx + Math.cos(a + 2.1) * r, cy + Math.sin(a + 2.1) * r); x.lineTo(cx + Math.cos(a + 4.2) * r, cy + Math.sin(a + 4.2) * r); x.fill(); }
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.3, 'rgba(255,255,255,.75)'); g.addColorStop(0.42, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  })) }),
  scifi: () => ({ top: '#aab6cc', tex: memo('w-sci', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#d5dbe6'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 2; i++) { x.fillStyle = '#c0c8d6'; x.fillRect(i * 128 + 6, 10, 116, 236); x.strokeStyle = 'rgba(60,70,90,.55)'; x.lineWidth = 3; x.strokeRect(i * 128 + 6, 10, 116, 236); x.fillStyle = '#ff9a2e'; x.fillRect(i * 128 + 18, 170, 40, 10); x.fillStyle = '#26324a'; x.fillRect(i * 128 + 18, 190, 92, 40); }
    x.fillStyle = '#1de2ff'; x.fillRect(0, 100, w, 7); x.fillStyle = 'rgba(29,226,255,.4)'; x.fillRect(0, 107, w, 10);
    speck(x, w, h, 900, ['rgba(0,0,0,.1)']);
  })) }),
  rust: () => ({ top: '#6a5446', tex: memo('w-rust', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#6e5444'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = `hsl(${18 + Math.random() * 8},${32 + Math.random() * 12}%,${30 + Math.random() * 10}%)`; x.fillRect(i * 64 + 2, j * 64 + 2, 60, 60); for (const [bx, by] of [[10, 10], [54, 10], [10, 54], [54, 54]]) { x.fillStyle = '#2d2420'; x.beginPath(); x.arc(i * 64 + bx, j * 64 + by, 3.2, 0, 6.28); x.fill(); } }
    for (let i = 0; i < 16; i++) { const sx = Math.random() * w, g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(180,80,30,.0)'); g.addColorStop(1, 'rgba(180,80,30,.4)'); x.fillStyle = g; x.fillRect(sx, 0, 3 + Math.random() * 6, h); }
    x.save(); x.beginPath(); x.rect(0, 232, w, 24); x.clip(); x.fillStyle = '#e2b52a'; x.fillRect(0, 232, w, 24); x.fillStyle = '#1d1d1a'; for (let k = -2; k < 18; k++) { x.beginPath(); x.moveTo(k * 20, 256); x.lineTo(k * 20 + 10, 256); x.lineTo(k * 20 + 30, 232); x.lineTo(k * 20 + 20, 232); x.fill(); } x.restore();
  })) }),
  ruin: () => ({ top: '#7c8a60', tex: memo('w-ruin', () => tile(256, 256, (x, w, h) => {
    x.fillStyle = '#7b7f68'; x.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) { x.fillStyle = `hsl(${70 + Math.random() * 18},${10 + Math.random() * 10}%,${42 + Math.random() * 12}%)`; x.fillRect(q * 64 + 2, r * 64 + 2, 60, 60); }
    x.strokeStyle = 'rgba(30,40,25,.7)'; x.lineWidth = 3;
    for (let k = 0; k < 4; k++) { const gx = (Math.floor(Math.random() * 4)) * 64 + 14, gy = (Math.floor(Math.random() * 4)) * 64 + 14; x.strokeRect(gx, gy, 36, 36); x.beginPath(); x.moveTo(gx + 8, gy + 8); x.lineTo(gx + 28, gy + 8); x.lineTo(gx + 28, gy + 22); x.lineTo(gx + 14, gy + 22); x.lineTo(gx + 14, gy + 30); x.stroke(); }
    for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(${50 + Math.random() * 40},${130 + Math.random() * 60},60,.55)`; x.beginPath(); x.arc(Math.random() * w, Math.random() * 90 + (Math.random() < 0.3 ? 120 : 0), 3 + Math.random() * 9, 0, 6.28); x.fill(); }
  })) }),
};
function skyTexture(cols, stars) {
  return memo('sky' + cols.join('') + (stars ? 's' : ''), () => {
    const [c, x] = cvs(1024, 512), g = x.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, cols[0]); g.addColorStop(0.5, cols[1]); g.addColorStop(1, cols[2]); x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
    if (stars) { for (let i = 0; i < 360; i++) { x.fillStyle = `rgba(255,255,255,${0.35 + Math.random() * 0.65})`; const s = Math.random() < 0.08 ? 3 : 1.5; x.fillRect(Math.random() * 1024, Math.random() * 360, s, s); } const gl = x.createRadialGradient(700, 200, 10, 700, 200, 230); gl.addColorStop(0, 'rgba(120,80,220,.35)'); gl.addColorStop(1, 'rgba(120,80,220,0)'); x.fillStyle = gl; x.fillRect(400, 0, 600, 420); }
    else if (cols[1] !== '#0c1220') {
      for (let i = 0; i < 26; i++) { const cx = 40 + Math.random() * 940, cy = 70 + Math.random() * 120, r = 22 + Math.random() * 40; for (let k = 0; k < 5; k++) { const ox = cx + k * r * 0.6, oy = cy + (Math.random() - 0.5) * 14, rr_ = r * (0.7 + Math.random() * 0.5), gg = x.createRadialGradient(ox, oy, 2, ox, oy, rr_); gg.addColorStop(0, 'rgba(255,255,255,.85)'); gg.addColorStop(0.6, 'rgba(255,255,255,.45)'); gg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gg; x.fillRect(ox - rr_, oy - rr_, rr_ * 2, rr_ * 2); } }
    } else { for (let i = 0; i < 14; i++) { const cx = Math.random() * 1024, cy = 60 + Math.random() * 140, gg = x.createRadialGradient(cx, cy, 5, cx, cy, 120); gg.addColorStop(0, 'rgba(80,95,125,.35)'); gg.addColorStop(1, 'rgba(80,95,125,0)'); x.fillStyle = gg; x.fillRect(cx - 120, cy - 120, 240, 240); } }
    return srgb(new THREE.CanvasTexture(c));
  });
}
const STY = {
  dust:     { sky: ['#c88650', '#e2ad6e', '#e8bf86'], haze: '#d9a064', near: 18, far: 135, sun: '#ffc98a', sunI: 0.85, hs: '#f0c58e', hg: '#b88050', hemiI: 0.95, ground: '#d49f58', floor: 'sand', wall: 'sandpanel', scen: 'desert' },
  blackout: { sky: ['#04060c', '#0c1220', '#18222f'], haze: '#0b1018', near: 55, far: 260, sun: '#a8bce8', sunI: 0.8, hs: '#7d92c8', hg: '#2c3446', hemiI: 1.0, ground: '#10151e', floor: 'asphalt', wall: 'brick', scen: 'city' },
  toy:      { sky: ['#6fc0ff', '#b0e2ff', '#e8f8ff'], haze: '#d4eeff', near: 160, far: 520, sun: '#ffffff', sunI: 1.05, hs: '#ffffff', hg: '#9bb8ff', hemiI: 1.05, ground: '#2a62c4', floor: 'baseplate', wall: 'lego', scen: 'toy' },
  arcade:   { sky: ['#3aa4ff', '#8fd8ff', '#dff6ff'], haze: '#cdeeff', near: 170, far: 520, sun: '#ffffff', sunI: 1.0, hs: '#ffffff', hg: '#9fdc8a', hemiI: 1.05, ground: '#4fae45', floor: 'grass', wall: 'pixel', scen: 'arcade' },
  ice:      { sky: ['#78aee6', '#b9d6f0', '#e8f2fb'], haze: '#d7e7f4', near: 120, far: 420, sun: '#fff6e0', sunI: 1.0, hs: '#dcecff', hg: '#c0d4ea', hemiI: 1.05, ground: '#e6f0f9', floor: 'snow', wall: 'rock', scen: 'alpine' },
  phase:    { sky: ['#03040c', '#080b1e', '#171538'], haze: '#0a0b1c', near: 120, far: 520, sun: '#c4d6ff', sunI: 0.95, hs: '#8ea0e0', hg: '#2c3050', hemiI: 1.0, ground: '#0b0c1a', floor: 'scifi', wall: 'scifi', scen: 'space', stars: true },
  foundry:  { sky: ['#2c231d', '#54402f', '#86654a'], haze: '#6a5240', near: 60, far: 300, sun: '#ffd0a0', sunI: 0.8, hs: '#c9a07a', hg: '#4a382c', hemiI: 0.85, ground: '#46382c', floor: 'metal', wall: 'rust', scen: 'foundry' },
  relic:    { sky: ['#4ea776', '#a5dcae', '#e4f4c8'], haze: '#bcdfae', near: 80, far: 360, sun: '#fff3c0', sunI: 0.95, hs: '#d8f4cc', hg: '#4f7a36', hemiI: 1.0, ground: '#33642e', floor: 'moss', wall: 'ruin', scen: 'jungle' },
};
const sceneries = {};
function ensureScenery(key, W, H) {
  if (sceneries[key]) return sceneries[key];
  const bk = makeBaker(), cx = W / 2, cz = H / 2, g = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1), sph = new THREE.SphereGeometry(1, 14, 10), cyl = new THREE.CylinderGeometry(1, 1, 1, 12), cone = new THREE.ConeGeometry(1, 1, 9);
  const ring = (n, r0, r1, fn) => { for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + rnd(-0.12, 0.12), r = rnd(r0, r1); fn(cx + Math.cos(a) * r * 1.3, cz + Math.sin(a) * r, a, i); } };
  const edge = () => { const side = Math.floor(rnd(0, 4)), t = rnd(0, 1), m = rnd(6, 20); return side === 0 ? [t * W, -m] : side === 1 ? [t * W, H + m] : side === 2 ? [-m, t * H] : [W + m, t * H]; };
  if (key === 'desert') return (sceneries[key] = sceneryDesert(W, H));
  if (key === 'city') {
    const wm = new THREE.MeshBasicMaterial({ color: '#ffd66a' }), wm2 = new THREE.MeshBasicMaterial({ color: '#7ec8ff' });
    ring(26, 120, 200, (x, z, a, i) => {
      const w = rnd(16, 30), d = rnd(16, 30), h = rnd(30, 90);
      bk.add(box, toon(pick(['#2a2f3d', '#343a4c', '#262b38', '#3a3040'])), { p: [x, h / 2, z], s: [w, h, d], r: [0, a, 0], o: false });
      for (let k = 0; k < 14; k++) bk.add(box, Math.random() < 0.7 ? wm : wm2, { p: [x + rnd(-w / 2.4, w / 2.4), rnd(4, h - 3), z + rnd(-d / 2.4, d / 2.4)], s: [2, 2.4, 2], r: [0, a, 0], o: false });
    });
    for (let i = 0; i < 16; i++) { const [px, pz] = edge(); bk.add(cyl, toon('#2d3140'), { p: [px, 4, pz], s: [0.25, 8, 0.25], o: false }); bk.add(sph, wm, { p: [px, 8.4, pz], s: [0.7, 0.7, 0.7], o: false }); }
  } else if (key === 'toy') {
    const cols = ['#e63a3a', '#ffcc1f', '#2fb455', '#2f7cf0', '#ff8a2a', '#b46bff'];
    for (let i = 0; i < 26; i++) { const [px, pz] = edge(), s = rnd(3, 8), m = toon(pick(cols)); bk.add(box, m, { p: [px, s / 2, pz], s: [s * 1.6, s, s], r: [0, rnd(0, 3), 0], o: false }); for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) bk.add(cyl, m, { p: [px + (a - 0.5) * s * 0.7, s + 0.25, pz + (b - 0.5) * s * 0.7], s: [s * 0.22, 0.5, s * 0.22], o: false }); }
    for (let i = 0; i < 7; i++) { const [px, pz] = edge(); bk.add(sph, toon(pick(cols)), { p: [px, 4, pz], s: [4, 4, 4], o: false }); }
    ring(9, 170, 240, (x, z, a, i) => { const s = rnd(30, 60); bk.add(box, toon(pick(cols)), { p: [x, s / 2, z], s: [s * 1.5, s, s], r: [0, a, 0], o: false }); });
  } else if (key === 'arcade') {
    const lv = toon('#2f8f3a'), lv2 = toon('#3fae48'), tr = toon('#8a5a2b'), cl = toon('#ffffff');
    for (let i = 0; i < 40; i++) { const [px, pz] = edge(); bk.add(box, tr, { p: [px, 2, pz], s: [1.4, 4, 1.4], o: false }); for (let k = 0; k < 3; k++) bk.add(box, k % 2 ? lv : lv2, { p: [px, 4.5 + k * 1.8, pz], s: [6 - k * 1.7, 1.9, 6 - k * 1.7], o: false }); }
    for (let i = 0; i < 24; i++) { const x = rnd(-200, W + 200), z = rnd(-200, H + 200), y = rnd(60, 110); for (let k = 0; k < 4; k++) bk.add(box, cl, { p: [x + k * 6, y + (k % 2) * 3, z], s: [7, 4, 5], o: false }); }
    ring(14, 150, 220, (x, z, a, i) => { const s = rnd(30, 60); bk.add(box, lv2, { p: [x, s / 2, z], s: [s * 1.4, s, s], r: [0, a, 0], o: false }); });
  } else if (key === 'alpine') {
    const wh = toon('#f6fafd'), gr = toon('#2f7a4a'), gr2 = toon('#3f9a5c'), rk = toon('#8e9cb4'), ic = toon('#8fe8ff');
    for (let i = 0; i < 44; i++) { const [px, pz] = edge(), h = rnd(7, 14); bk.add(cyl, toon('#6b4a2c'), { p: [px, 1, pz], s: [0.5, 2, 0.5], o: false }); for (let k = 0; k < 3; k++) bk.add(cone, k === 2 ? wh : (k % 2 ? gr : gr2), { p: [px, 3 + k * (h / 4), pz], s: [3.8 - k * 0.9, h / 2.2, 3.8 - k * 0.9], o: false }); }
    ring(14, 190, 260, (x, z, a, i) => { const s = rnd(60, 120); bk.add(cone, rk, { p: [x, s * 0.5, z], s: [s * 0.8, s, s * 0.8], o: false }); bk.add(cone, wh, { p: [x, s * 0.78, z], s: [s * 0.4, s * 0.45, s * 0.4], o: false }); });
    for (let i = 0; i < 16; i++) { const [px, pz] = edge(); bk.add(cone, ic, { p: [px, 2.4, pz], s: [1, 4.8, 1], r: [0, rnd(0, 3), rnd(-0.2, 0.2)], o: false }); }
    for (let i = 0; i < 14; i++) { const [px, pz] = edge(); bk.add(sph, wh, { p: [px, 0.4, pz], s: [rnd(2, 5), rnd(1, 2), rnd(2, 5)], o: false }); }
  } else if (key === 'space') {
    const pts = new Float32Array(900); for (let i = 0; i < 300; i++) { const a = rnd(0, 6.283), e = rnd(-0.1, 1.2), r = 800; pts[i * 3] = cx + Math.cos(a) * Math.cos(e) * r; pts[i * 3 + 1] = Math.sin(e) * r * 0.8 + 20; pts[i * 3 + 2] = cz + Math.sin(a) * Math.cos(e) * r; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pts, 3)); g.add(new THREE.Points(pg, new THREE.PointsMaterial({ color: '#ffffff', size: 3, sizeAttenuation: false, fog: false })));
    const pl = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 20), new THREE.MeshBasicMaterial({ color: '#3b6fd0', fog: false })); pl.position.set(cx - 300, 160, cz - 420); g.add(pl);
    const pl2 = new THREE.Mesh(new THREE.SphereGeometry(156, 32, 20), new THREE.MeshBasicMaterial({ color: '#7fb4ff', transparent: true, opacity: 0.25, fog: false })); pl2.position.copy(pl.position); g.add(pl2);
    for (let i = 0; i < 22; i++) { const [px, pz] = edge(); bk.add(new THREE.DodecahedronGeometry(1, 0), toon(pick(['#59607a', '#6c7390', '#474d66'])), { p: [px, rnd(0, 6), pz], s: [rnd(1.5, 4), rnd(1.5, 3), rnd(1.5, 4)], r: [rnd(0, 3), rnd(0, 3), 0], o: false }); }
    for (let i = 0; i < 12; i++) { const [px, pz] = edge(); bk.add(cyl, toon('#c9d2e6'), { p: [px, 6, pz], s: [0.8, 12, 0.8], o: false }); bk.add(sph, new THREE.MeshBasicMaterial({ color: i % 2 ? '#1de2ff' : '#ff9a2e' }), { p: [px, 12.4, pz], s: [0.9, 0.9, 0.9], o: false }); }
  } else if (key === 'foundry') {
    const cu = toon('#b8742c'), cu2 = toon('#8a5522');
    for (const [px, pz, len, ang] of [[W / 2, -9, W + 20, 0], [W / 2, H + 9, W + 20, 0], [-9, H / 2, H + 20, 1], [W + 9, H / 2, H + 20, 1]]) { bk.add(cyl, cu, { p: [px, 11, pz], r: ang ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2], s: [1.3, len, 1.3], o: false }); for (let k = -3; k <= 3; k++) bk.add(cyl, cu2, { p: ang ? [px, 11, pz + k * len / 7] : [px + k * len / 7, 11, pz], r: ang ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2], s: [1.6, 0.7, 1.6], o: false }); }
    const dk = toon('#3a312b'), rt = toon('#8a4a2a'), mt = toon('#7a7068'), bk2 = new THREE.MeshBasicMaterial({ color: '#ffb040' });
    ring(14, 130, 210, (x, z, a, i) => { const h = rnd(30, 70); bk.add(cyl, i % 2 ? dk : rt, { p: [x, h / 2, z], s: [rnd(4, 7), h, rnd(4, 7)], o: false }); bk.add(cyl, bk2, { p: [x, h, z], s: [4.4, 0.6, 4.4], o: false }); });
    for (let i = 0; i < 24; i++) { const [px, pz] = edge(); bk.add(cyl, mt, { p: [px, 1.6, pz], r: [0, 0, Math.PI / 2], s: [1.1, rnd(8, 18), 1.1], o: false }); }
    for (let i = 0; i < 12; i++) { const [px, pz] = edge(); bk.add(sph, rt, { p: [px, 3, pz], s: [3.2, 3.2, 3.2], o: false }); bk.add(box, dk, { p: [px + 5, 1.2, pz], s: [3, 2.4, 3], o: false }); }
  } else if (key === 'jungle') {
    const vn = toon('#2f7a36');
    for (let i = 0; i < 40; i++) { const [px, pz] = edge(), hh = rnd(5, 12); bk.add(cyl, vn, { p: [px, 14 - hh / 2, pz], s: [0.12, hh, 0.12], o: false }); bk.add(sph, toon('#58b04a'), { p: [px, 14 - hh, pz], s: [0.5, 0.9, 0.5], o: false }); }
    const tr = toon('#6a4a2a'), l1 = toon('#2f8a3a'), l2 = toon('#47a548'), l3 = toon('#1f6a34'), st = toon('#9aa282'), mo = toon('#6f8a52');
    for (let i = 0; i < 42; i++) { const [px, pz] = edge(), h = rnd(9, 20); bk.add(cyl, tr, { p: [px, h / 2, pz], s: [rnd(0.8, 1.4), h, rnd(0.8, 1.4)], o: false }); for (let k = 0; k < 4; k++) bk.add(sph, pick([l1, l2, l3]), { p: [px + rnd(-2.5, 2.5), h + rnd(-1.5, 2), pz + rnd(-2.5, 2.5)], s: [rnd(3, 5.5), rnd(2, 3.6), rnd(3, 5.5)], o: false }); }
    ring(12, 150, 240, (x, z, a, i) => { const h = rnd(22, 46); for (let k = 0; k < 5; k++) bk.add(box, k % 2 ? st : mo, { p: [x, k * 6 + 3, z], s: [(5 - k) * 7 + 6, 6, (5 - k) * 7 + 6], r: [0, a, 0], o: false }); });
    for (let i = 0; i < 18; i++) { const [px, pz] = edge(), h = rnd(5, 9); bk.add(cyl, st, { p: [px, h / 2, pz], s: [1.1, h, 1.1], o: false }); bk.add(box, mo, { p: [px, h + 0.4, pz], s: [2.2, 0.8, 2.2], o: false }); }
  }
  bk.build(g, false); scene.add(g); sceneries[key] = g; return g;
}
function setStyle(key, rndTheme) {                // lights, sky, fog, ground and scenery of a map
  let sty = STY[key], t;
  if (!sty) { t = rndTheme || THEMES[0]; sty = { sky: ['#2a7fdc', '#a9d8f5', '#f3dca8'], haze: t.haze, near: t.near, far: t.far, sun: t.sun, sunI: 1, hs: t.hs, hg: t.hg, hemiI: 1, ground: '#e2b66c', floor: 'sand', wall: 'sandpanel', scen: 'desert', dome: t.dome }; }
  scene.background.set(sty.haze); scene.fog.color.set(sty.haze); scene.fog.near = sty.near; scene.fog.far = sty.far;
  if (skyDome) { skyDome.material.map = key && STY[key] ? skyTexture(sty.sky, sty.stars) : skyBase; skyDome.material.color.set(sty.dome || '#ffffff'); skyDome.material.needsUpdate = true; }
  if (groundMesh) { groundMesh.material.color.set(sty.ground); const ft2 = FLOORS[sty.floor] ? FLOORS[sty.floor]().clone() : null; if (ft2) { ft2.needsUpdate = true; ft2.wrapS = ft2.wrapT = THREE.RepeatWrapping; ft2.repeat.set(90, 90); groundMesh.material.map = ft2; groundMesh.material.needsUpdate = true; } }
  sun.color.set(sty.sun); sun.intensity = sty.sunI; hemi.color.set(sty.hs); hemi.groundColor.set(sty.hg); hemi.intensity = sty.hemiI;
  for (const k of Object.keys(sceneries)) sceneries[k].visible = k === sty.scen;
  S.sty = sty; return sty;
}

const THEMES = [
  { haze: '#f3dca8', dome: '#ffffff', sun: '#fff0cc', hs: '#cfe6ff', hg: '#d9a95a', near: 85, far: 340 },
  { haze: '#f2a36e', dome: '#ffb98c', sun: '#ff9a55', hs: '#ffc9a0', hg: '#b5603a', near: 70, far: 320 },
  { haze: '#cdb48f', dome: '#d9c4a2', sun: '#f1ddb8', hs: '#e6d2b0', hg: '#b89a68', near: 38, far: 210 },
  { haze: '#c4d3ea', dome: '#b9c9ff', sun: '#ffe0bd', hs: '#c8d8ff', hg: '#c9a574', near: 80, far: 330 },
];

let mini = null;
const circle = (x, cx, cy, r) => { x.beginPath(); x.arc(cx, cy, r, 0, 6.2832); };
function labelSprite(text, color, size = 5, fs = 90) {
  const [c, x] = cvs(128, 128); x.font = `800 ${fs}px 'Bricolage Grotesque',system-ui,sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 12; x.strokeStyle = 'rgba(10,20,20,.85)'; x.strokeText(text, 64, 68); x.fillStyle = color; x.fillText(text, 64, 68);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: srgb(new THREE.CanvasTexture(c)), transparent: true, depthWrite: false, fog: false })); sp.scale.set(size, size, 1); sp.userData.c = c; return sp;
}
function stripeTex(crackLevel) {
  return memo('stripe' + crackLevel, () => tile(128, 128, (x, w, h) => {
    x.fillStyle = '#fff4e6'; x.fillRect(0, 0, w, h); x.fillStyle = '#ff5a4d';
    for (let k = -4; k < 12; k++) { x.beginPath(); x.moveTo(k * 24, h); x.lineTo(k * 24 + 12, h); x.lineTo(k * 24 + 12 + h, 0); x.lineTo(k * 24 + h, 0); x.fill(); }
    x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 6; x.strokeRect(3, 3, w - 6, h - 6);
    if (crackLevel) { x.strokeStyle = '#1b1210'; x.lineWidth = 5; x.beginPath(); x.moveTo(60, 0); x.lineTo(44, 36); x.lineTo(70, 62); x.lineTo(40, 100); x.lineTo(56, 128); x.moveTo(44, 36); x.lineTo(14, 52); x.moveTo(70, 62); x.lineTo(104, 56); x.stroke(); }
  }));
}
function gateTex(open) {
  return memo('gate' + open, () => { const [c, x] = cvs(128, 128), col = open ? '#2cf0ff' : '#ff3df0';
    x.fillStyle = open ? 'rgba(20,200,255,.16)' : 'rgba(255,40,230,.32)'; x.fillRect(0, 0, 128, 128);
    x.strokeStyle = col; x.lineWidth = 8; x.strokeRect(5, 5, 118, 118); x.lineWidth = 9; x.lineCap = 'round'; x.lineJoin = 'round';
    if (open) { x.beginPath(); x.moveTo(38, 66); x.lineTo(56, 86); x.lineTo(92, 42); x.stroke(); } else { x.beginPath(); x.arc(64, 64, 26, 0, 6.28); x.moveTo(44, 84); x.lineTo(84, 44); x.stroke(); }
    return srgb(new THREE.CanvasTexture(c)); });
}
function drawPortalsMini(x, s) { for (const [ax, az, bx, bz, col] of (S.round.portals || [])) { x.fillStyle = col; for (const [px, pz] of [[ax, az], [bx, bz]]) { x.beginPath(); x.arc(px * s, pz * s, 7, 0, 6.28); x.fill(); x.strokeStyle = '#111'; x.lineWidth = 2; x.stroke(); } } }
function redrawMini() {
  const { W, H, rects } = S.round, s = 4; if (!mini) { mini = document.createElement('canvas'); mini.width = W * s; mini.height = H * s; }
  const x = mini.getContext('2d'); x.clearRect(0, 0, mini.width, mini.height);
  if (S.round.ice) for (let j = 0; j < 8; j++) for (let i = 0; i < 12; i++) if (S.round.ice[j * 12 + i]) { x.fillStyle = 'rgba(80,200,255,.35)'; x.fillRect(i * 9 * s, j * 9 * s, 9 * s, 9 * s); }
  rects.forEach((k, i) => {
    if (k === GONE) return;
    const f = S.round.walls[i].f; x.fillStyle = f === 1 ? '#ffb199' : f >= 2 ? (f === 2 ? '#ff3df0' : '#ff3df0') : '#e8f1ff';
    x.fillRect(k.x0 * s, k.z0 * s, Math.max(2, (k.x1 - k.x0) * s), Math.max(2, (k.z1 - k.z0) * s));
  });
  drawPortalsMini(x, s);
  for (const gt of S.gates || []) if (S.round.rects[gt.idx] === GONE) { const k = S.round.walls[gt.idx]; x.strokeStyle = '#2cf0ff'; x.lineWidth = 2; x.setLineDash([4, 4]); x.strokeRect(k.x0 * s, k.z0 * s, Math.max(2, (k.x1 - k.x0) * s), Math.max(2, (k.z1 - k.z0) * s)); x.setLineDash([]); }
}
const meshOf = (geo, mat) => new THREE.Mesh(geo, mat);
function buildWorld(m) {
  const mode = m.mode || 'classic';
  const rr_ = m.rects.map((r) => ({ x0: r[0], z0: r[1], x1: r[2], z1: r[3], f: r[4] || 0 }));
  S.round = { W: m.W, H: m.H, C: m.C, mode, mod: m.mod || { id: 'none' }, sv: m.sv || 1, rects: rr_, walls: rr_.slice(), ice: m.ice ? [...m.ice].map(Number) : null, cps: m.cps || null, start: m.start || null, plates: m.plates || null, vents: m.vents || null, extract: m.extract || null, storm: m.storm || null };
  S.round.portals = m.portals || [];
  rr_.forEach((k, i) => { if (k.f === 2) S.round.rects[i] = GONE; });          // phase shift: group A starts open
  S.mode = mode; S.snaps = []; S.trails = {}; S.pings = {}; S.views = {}; S.lastBl = new Map(); S.aim = {}; S.reveal = {}; S.feed = []; S.pops = []; S.mx = { front: 0 }; S.lastSnap = null; S.hurtT = {}; S.cpDone = {};
  for (const m2 of bulletMeshes.values()) scene.remove(m2); bulletMeshes.clear();
  for (const m2 of crateMeshes.values()) scene.remove(m2); crateMeshes.clear();
  for (const m2 of mineMeshes.values()) scene.remove(m2); mineMeshes.clear();
  for (const m2 of decoyMeshes.values()) scene.remove(m2); decoyMeshes.clear();
  for (const f of fx) { scene.remove(f.s); f.s.material.dispose(); } fx.length = 0;
  for (const p of parts) scene.remove(p.m); parts.length = 0; for (const m of marks) m.visible = false;
  world.clear(); mini = null; S.soft = new Map(); S.gates = []; S.dark = []; S.cpObjs = []; S.plateObjs = []; S.vents = [];
  const { W, H, C, rects } = S.round;
  const classicTheme = THEMES[(m.rects.length * 7 + Math.floor(m.W)) % THEMES.length];
  ensureScenery(({ dust: 'desert', blackout: 'city', toy: 'toy', arcade: 'arcade', ice: 'alpine', phase: 'space', foundry: 'foundry', relic: 'jungle' })[mode] || 'desert', W, H);
  S.classicTheme = classicTheme;
  const sty = setStyle(mode, classicTheme);
  const ft = FLOORS[sty.floor](); ft.repeat.set((W + 54) / C, (H + 54) / C);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 54, H + 54), new THREE.MeshLambertMaterial({ map: ft, bumpMap: ft, bumpScale: 0.8 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, 0, H / 2); floor.receiveShadow = true; world.add(floor);
  // soft contact shadow baked next to every wall
  const sc = 12, [ac, ax] = cvs(Math.ceil((W + 20) * sc), Math.ceil((H + 20) * sc));
  for (let i = 10; i >= 1; i--) { ax.fillStyle = 'rgba(0,0,0,0.05)'; const e = i * 0.16 * sc; for (const k of rects) if (k !== GONE) ax.fillRect((k.x0 + 10) * sc - e, (k.z0 + 10) * sc - e, (k.x1 - k.x0) * sc + 2 * e, (k.z1 - k.z0) * sc + 2 * e); }
  ax.strokeStyle = 'rgba(70,50,25,0.07)'; ax.lineWidth = 2;
  for (let gx = 0; gx <= W; gx += C) { ax.beginPath(); ax.moveTo((gx + 10) * sc, 10 * sc); ax.lineTo((gx + 10) * sc, (H + 10) * sc); ax.stroke(); }
  for (let gz = 0; gz <= H; gz += C) { ax.beginPath(); ax.moveTo(10 * sc, (gz + 10) * sc); ax.lineTo((W + 10) * sc, (gz + 10) * sc); ax.stroke(); }
  if (sty.floor === 'sand') {
    for (let i = 0; i < 70; i++) { const cx = (10 + Math.random() * W) * sc, cz = (10 + Math.random() * H) * sc, r = (0.5 + Math.random() * 1.6) * sc, g = ax.createRadialGradient(cx, cz, 0, cx, cz, r); g.addColorStop(0, 'rgba(40,28,16,.22)'); g.addColorStop(1, 'rgba(40,28,16,0)'); ax.fillStyle = g; ax.fillRect(cx - r, cz - r, r * 2, r * 2); }
    ax.strokeStyle = 'rgba(60,40,20,.28)'; ax.lineWidth = 1.5;
    for (let i = 0; i < 40; i++) { let cx = (10 + Math.random() * W) * sc, cz = (10 + Math.random() * H) * sc; ax.beginPath(); ax.moveTo(cx, cz); for (let k = 0; k < 5; k++) { cx += (Math.random() - 0.5) * 1.6 * sc; cz += (Math.random() - 0.5) * 1.6 * sc; ax.lineTo(cx, cz); } ax.stroke(); }
  }
  if (S.round.ice) for (let j = 0; j < ROWS_; j++) for (let i = 0; i < COLS_; i++) if (S.round.ice[j * COLS_ + i]) {          // glossy ice lanes
    const x0 = (10 + i * C) * sc, z0 = (10 + j * C) * sc, g = ax.createLinearGradient(x0, z0, x0 + C * sc, z0 + C * sc); g.addColorStop(0, 'rgba(120,225,255,.72)'); g.addColorStop(0.5, 'rgba(190,245,255,.6)'); g.addColorStop(1, 'rgba(90,200,255,.72)');
    ax.fillStyle = g; ax.fillRect(x0, z0, C * sc, C * sc); ax.strokeStyle = 'rgba(255,255,255,.7)'; ax.lineWidth = 3; for (let k = 1; k < 5; k++) { ax.beginPath(); ax.moveTo(x0, z0 + k * C * sc / 5); ax.lineTo(x0 + C * sc, z0 + k * C * sc / 5 - C * sc * 0.25); ax.stroke(); }
  }
  const ao = new THREE.Mesh(new THREE.PlaneGeometry(W + 20, H + 20), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(ac), transparent: true, depthWrite: false }));
  ao.rotation.x = -Math.PI / 2; ao.position.set(W / 2, 0.03, H / 2); world.add(ao);
  // walls
  const WS = WALLS[sty.wall](), solid = rects.filter((k) => k !== GONE && !k.f);
  const sideMat = sty.wall === 'concrete' ? wallSideMat : memo('wm' + sty.wall, () => toon('#ffffff', { map: WS.tex, bumpMap: WS.tex, bumpScale: 1.4, vertexColors: true, side: THREE.DoubleSide }));
  const topMat = sty.wall === 'concrete' ? wallTopMat : memo('wt' + sty.wall, () => toonB(WS.top, { side: THREE.DoubleSide }));
  const [sideGeo, topGeo] = wallGeometries(solid, WS.tint);
  const sides = new THREE.Mesh(sideGeo, sideMat), tops = new THREE.Mesh(topGeo, topMat);
  sides.castShadow = sides.receiveShadow = true; tops.castShadow = tops.receiveShadow = true; world.add(sides, tops);
  if (sty.wall === 'lego') {                       // studs on every brick
    const studGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10), pts = [];
    for (const k of solid) { const long = k.x1 - k.x0 > k.z1 - k.z0, n = Math.max(1, Math.round((long ? k.x1 - k.x0 : k.z1 - k.z0) / 1.8)); for (let i = 0; i < n; i++) pts.push(long ? [k.x0 + ((i + 0.5) / n) * (k.x1 - k.x0), (k.z0 + k.z1) / 2] : [(k.x0 + k.x1) / 2, k.z0 + ((i + 0.5) / n) * (k.z1 - k.z0)]); }
    const im = new THREE.InstancedMesh(studGeo, toon('#e8e8e8'), pts.length), mm = new THREE.Matrix4(); pts.forEach((p, i) => { mm.makeTranslation(p[0], WALL_H + 0.15, p[1]); im.setMatrixAt(i, mm); }); im.castShadow = true; world.add(im);
  }
  rects.forEach((k, i) => {
    if (k === GONE) return;
    const f = S.round.walls[i].f;
    if (f === 1) {                                 // toy box: breakable striped wall
      const dx = k.x1 - k.x0, dz = k.z1 - k.z0, me = meshOf(new THREE.BoxGeometry(dx, WALL_H * 0.98, dz), toon('#ffffff', { map: stripeTex(0) }));
      me.position.set((k.x0 + k.x1) / 2, WALL_H * 0.49, (k.z0 + k.z1) / 2); me.castShadow = me.receiveShadow = true; me.userData.idx = i; world.add(me); S.soft.set(i, me);
    } else if (f >= 2) {                           // phase shift: energy gate
      const dx = k.x1 - k.x0, dz = k.z1 - k.z0, mat = new THREE.MeshBasicMaterial({ map: gateTex(f === 3 ? 0 : 1), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const me = meshOf(new THREE.BoxGeometry(dx, WALL_H * 0.96, dz), mat); me.position.set((k.x0 + k.x1) / 2, WALL_H * 0.48, (k.z0 + k.z1) / 2); me.renderOrder = 3; world.add(me);
      const fr = new THREE.LineSegments(new THREE.EdgesGeometry(me.geometry), new THREE.LineBasicMaterial({ color: '#ff3df0' })); fr.position.copy(me.position); world.add(fr);
      S.gates.push({ idx: i, g: f - 2, mesh: me, frame: fr, open: f === 2 });
    }
  });
  sun.target.position.set(W / 2, 0, H / 2); sun.position.set(W / 2 + 70, 140, H / 2 + 60);
  buildModeObjects(mode, W, H, C);
  syncGates(S.gates.length ? 0 : -1); redrawMini(); S.styleKey = mode; applyQuality();
}
const COLS_ = 12, ROWS_ = 8;

function scatterDetail(mode, R) {              // lots of tiny floor details: flat decals and low bits, no collision
  if (CFG.quality === 'low') return;
  const bk = makeBaker(), { W, H } = R, rr = (a, b) => a + Math.random() * (b - a);
  const BXg = new THREE.BoxGeometry(1, 1, 1), CYg = new THREE.CylinderGeometry(1, 1, 1, 8), SPg = new THREE.SphereGeometry(1, 7, 5), CNg = new THREE.ConeGeometry(1, 1, 6), PLg = new THREE.CircleGeometry(1, 14);
  const cache = {}, lam = (c) => cache['l' + c] || (cache['l' + c] = new THREE.MeshLambertMaterial({ color: c })), fl = (c, o = 1) => cache['f' + c + o] || (cache['f' + c + o] = new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  const at = () => [rr(1.5, W - 1.5), rr(1.5, H - 1.5)];
  const disc = (m, x, z, r, sy = 1, rot = 0) => bk.add(PLg, m, { p: [x, 0.07, z], r: [-Math.PI / 2, 0, rot], s: [r, r * sy, 1], o: false });
  if (mode === 'dust') {
    const m1 = lam('#9c7c52'), m2 = lam('#c8a672'), m3 = lam('#6f8a3a'), tread = fl('#7a5a35', 0.5);
    for (let i = 0; i < 260; i++) { const [x, z] = at(), s = rr(0.08, 0.3); bk.add(SPg, i % 3 ? m1 : m2, { p: [x, s * 0.4, z], s: [s * 1.3, s * 0.7, s], o: false }); }
    for (let i = 0; i < 40; i++) { const [x, z] = at(); disc(tread, x, z, rr(0.6, 1.8), 0.4, rr(0, 3)); }
    for (let i = 0; i < 26; i++) { const [x, z] = at(); for (let k = 0; k < 4; k++) bk.add(CNg, m3, { p: [x + rr(-0.3, 0.3), 0.35, z + rr(-0.3, 0.3)], s: [0.1, 0.7, 0.1], r: [rr(-0.3, 0.3), 0, rr(-0.3, 0.3)], o: false }); }
  } else if (mode === 'blackout') {
    const pud = fl('#6f9ad0', 0.28), paint = fl('#e8d98a', 0.5), man = fl('#161a24', 0.9), rim = fl('#4a5568', 0.9);
    for (let i = 0; i < 40; i++) { const [x, z] = at(); disc(pud, x, z, rr(0.9, 2.6), rr(0.5, 1), rr(0, 3)); }
    for (let i = 0; i < 12; i++) { const [x, z] = at(); disc(rim, x, z, 1.05); disc(man, x, z, 0.9); }
    for (let i = 0; i < 30; i++) { const [x, z] = at(), a = rr(0, 3); bk.add(BXg, paint, { p: [x, 0.07, z], r: [0, a, 0], s: [rr(1.2, 2.4), 0.02, 0.2], o: false }); }
    for (let i = 0; i < 90; i++) { const [x, z] = at(); bk.add(BXg, lam('#3a3f4c'), { p: [x, 0.1, z], r: [0, rr(0, 3), 0], s: [rr(0.1, 0.3), 0.08, rr(0.1, 0.3)], o: false }); }
  } else if (mode === 'toy') {
    const cols = ['#e63a3a', '#ffcc1f', '#2fb455', '#2f7cf0', '#ff8a2a'];
    for (let i = 0; i < 120; i++) { const [x, z] = at(), m = lam(cols[i % 5]); bk.add(BXg, m, { p: [x, 0.07, z], r: [0, rr(0, 3), 0], s: [rr(0.22, 0.45), 0.12, rr(0.14, 0.3)], o: false }); }
    for (let i = 0; i < 40; i++) { const [x, z] = at(), m = lam(cols[i % 5]); bk.add(CYg, m, { p: [x, 0.12, z], s: [0.3, 0.12, 0.3], o: false }); bk.add(CYg, m, { p: [x, 0.22, z], s: [0.15, 0.08, 0.15], o: false }); }
  } else if (mode === 'arcade') {
    const fl1 = lam('#ffffff'), fl2 = lam('#ffd85b'), fl3 = lam('#ff7ab0'), st = lam('#9aa0a8');
    for (let i = 0; i < 110; i++) { const [x, z] = at(), m = [fl1, fl2, fl3][i % 3]; bk.add(BXg, lam('#3f9a39'), { p: [x, 0.2, z], s: [0.1, 0.4, 0.1], o: false }); bk.add(BXg, m, { p: [x, 0.5, z], s: [0.3, 0.2, 0.3], o: false }); bk.add(BXg, fl2, { p: [x, 0.62, z], s: [0.12, 0.1, 0.12], o: false }); }
    for (let i = 0; i < 70; i++) { const [x, z] = at(), s = rr(0.15, 0.4); bk.add(BXg, st, { p: [x, s / 2, z], s: [s, s, s], o: false }); }
  } else if (mode === 'ice') {
    const sn = lam('#ffffff'), fr = fl('#bfe8ff', 0.4), ic = lam('#a8e6ff');
    for (let i = 0; i < 180; i++) { const [x, z] = at(), s = rr(0.15, 0.5); bk.add(SPg, sn, { p: [x, s * 0.2, z], s: [s * 1.4, s * 0.5, s], o: false }); }
    for (let i = 0; i < 50; i++) { const [x, z] = at(); disc(fr, x, z, rr(0.8, 2), 0.6, rr(0, 3)); }
    for (let i = 0; i < 30; i++) { const [x, z] = at(), s = rr(0.2, 0.5); bk.add(CNg, ic, { p: [x, s, z], s: [s * 0.5, s * 2, s * 0.5], o: false }); }
  } else if (mode === 'phase') {
    const cy = new THREE.MeshBasicMaterial({ color: '#35e6ff' }), am = new THREE.MeshBasicMaterial({ color: '#ff9a2e' }), pn = fl('#2a3a66', 0.7);
    for (let i = 0; i < 140; i++) { const [x, z] = at(); bk.add(BXg, i % 4 ? cy : am, { p: [x, 0.08, z], s: [rr(0.3, 1.1), 0.03, 0.08], r: [0, Math.random() < 0.5 ? 0 : Math.PI / 2, 0], o: false }); }
    for (let i = 0; i < 40; i++) { const [x, z] = at(); disc(pn, x, z, rr(0.6, 1.2)); }
  } else if (mode === 'foundry') {
    const oil = fl('#0a0806', 0.5), rv = lam('#8a7a6a'), cu = lam('#b8742c'), gr = lam('#3a3430');
    for (let i = 0; i < 36; i++) { const [x, z] = at(); disc(oil, x, z, rr(0.7, 2), rr(0.5, 1), rr(0, 3)); }
    for (let i = 0; i < 140; i++) { const [x, z] = at(); bk.add(CYg, rv, { p: [x, 0.08, z], s: [0.14, 0.08, 0.14], o: false }); }
    for (let i = 0; i < 40; i++) { const [x, z] = at(); bk.add(BXg, i % 2 ? cu : gr, { p: [x, 0.1, z], r: [0, rr(0, 3), 0], s: [rr(0.3, 0.9), 0.1, 0.12], o: false }); }
  } else if (mode === 'relic') {
    const lf = [lam('#4f8a35'), lam('#7a9a3a'), lam('#a8883a')], mo = lam('#3f7a32'), st = lam('#8a8c74');
    for (let i = 0; i < 200; i++) { const [x, z] = at(); disc(fl(['#4f8a35', '#7a9a3a', '#a8883a'][i % 3], 0.85), x, z, rr(0.15, 0.4), 0.55, rr(0, 3)); }
    for (let i = 0; i < 50; i++) { const [x, z] = at(), s = rr(0.2, 0.7); bk.add(SPg, mo, { p: [x, s * 0.25, z], s: [s, s * 0.45, s], o: false }); }
    for (let i = 0; i < 30; i++) { const [x, z] = at(); for (let k = 0; k < 5; k++) bk.add(CNg, lf[0], { p: [x, 0.5, z], s: [0.14, 1.0, 0.14], r: [rr(-0.9, 0.9), rr(0, 6), 0.9 * (k - 2) / 2], o: false }); }
    for (let i = 0; i < 40; i++) { const [x, z] = at(), s = rr(0.15, 0.4); bk.add(BXg, st, { p: [x, s / 2, z], r: [0, rr(0, 3), 0], s: [s * 1.3, s, s], o: false }); }
  } else return;
  bk.build(world, false);
}
function syncGates(open) {
  if (open < 0 || !S.gates.length) return; let changed = false;
  for (const gt of S.gates) {
    const isOpen = gt.g === open, want = isOpen ? GONE : S.round.walls[gt.idx];
    if (S.round.rects[gt.idx] !== want) { S.round.rects[gt.idx] = want; changed = true; }
    gt.open = isOpen; gt.mesh.material.map = gateTex(isOpen ? 1 : 0); gt.frame.material.color.set(isOpen ? '#2cf0ff' : '#ff3df0'); gt.mesh.material.needsUpdate = true;
  }
  S.gateOpen = open; if (changed) redrawMini();
}
function buildModeObjects(mode, W, H, C) {
  const R = S.round;
  scatterDetail(mode, R);
  S.portalFx = [];
  let pairIdx = -1;
  for (const [ax, az, bx, bz, col] of R.portals || []) for (const [px, pz] of (pairIdx++, [[ax, az], [bx, bz]])) {
    const g = new THREE.Group(); g.position.set(px, 0.12, pz);
    const [c, x] = cvs(128, 128); const gr = x.createRadialGradient(64, 64, 2, 64, 64, 62); gr.addColorStop(0, '#0c0a18'); gr.addColorStop(0.35, '#1d1635'); gr.addColorStop(0.75, col); gr.addColorStop(1, col + '00'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    x.strokeStyle = '#ffffff'; x.lineWidth = 5; x.lineCap = 'round'; for (let a = 0; a < 3; a++) { x.beginPath(); for (let t = 0; t < 1; t += 0.04) { const r_ = 6 + t * 52, an = a * 2.094 + t * 5; x.lineTo(64 + Math.cos(an) * r_, 64 + Math.sin(an) * r_); } x.globalAlpha = 0.75; x.stroke(); }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.35, 36), new THREE.MeshBasicMaterial({ map: srgb(new THREE.CanvasTexture(c)), transparent: true, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; g.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.14, 8, 36), new THREE.MeshBasicMaterial({ color: col })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.15; g.add(ring);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.25, 7, 20, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })); beam.position.y = 3.5; g.add(beam);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55 })); halo.scale.set(5, 5, 1); halo.position.y = 1.2; g.add(halo);
    world.add(g); S.portalFx.push({ disc, ring, beam, halo, pair: pairIdx, end: S.portalFx.filter((q) => q.pair === pairIdx).length });
  }
  if (mode === 'dust' || mode === 'foundry') {              // gold-capped corner posts
    const pm = toon(mode === 'dust' ? '#b59a68' : '#4a4038'), cap = new THREE.MeshBasicMaterial({ color: mode === 'dust' ? '#ffc760' : '#ffad48' });
    for (const [px, pz] of [[0, 0], [R.W, 0], [0, R.H], [R.W, R.H]]) { const p = meshOf(new THREE.BoxGeometry(2.2, WALL_H + 0.8, 2.2), pm); p.position.set(px, (WALL_H + 0.8) / 2, pz); world.add(p); const c2 = meshOf(new THREE.BoxGeometry(2.4, 0.4, 2.4), cap); c2.position.set(px, WALL_H + 1.0, pz); world.add(c2); }
  }
  if (mode === 'arcade') {                                   // ammo alcoves (decor)
    const gm = new THREE.MeshBasicMaterial({ color: '#ffd85b' }), pm2 = toon('#8a6a3a');
    for (const [ci, cj] of [[2, 1], [9, 1], [2, 6], [9, 6]]) { const bx = (ci + 0.5) * C, bz = (cj + 0.5) * C - (cj < 4 ? 2.4 : -2.4) * 0; const pad = meshOf(new THREE.BoxGeometry(5, 0.18, 3), pm2); pad.position.set(bx, 0.1, bz); world.add(pad); for (let k = -1; k <= 1; k++) { const sh = meshOf(new THREE.CylinderGeometry(0.28, 0.28, 1.3, 8), gm); sh.position.set(bx + k * 1.2, 0.8, bz); world.add(sh); const tip = meshOf(new THREE.ConeGeometry(0.28, 0.5, 8), toon('#ff9a3d')); tip.position.set(bx + k * 1.2, 1.7, bz); world.add(tip); } }
  }
  if (mode === 'dust') {                                    // amber beacons along the safe edge
    S.mx.beacons = []; const bm = new THREE.MeshBasicMaterial({ color: '#ffc760' });
    for (let k = 0; k < 5; k++) { const z = (k + 0.5) * (R.H / 5), post = meshOf(new THREE.CylinderGeometry(0.14, 0.18, 3.4, 8), toon('#4a3f30')); post.position.set(-2.6, 1.7, z); world.add(post); const lamp = meshOf(new THREE.SphereGeometry(0.5, 10, 8), bm.clone()); lamp.position.set(-2.6, 3.7, z); world.add(lamp); S.mx.beacons.push(lamp); }
  }
  if (mode === 'blackout') {
    for (let i = 0; i < 6; i++) {
      const cx = (i % 3) * 4 * C + 2 * C, cz = Math.floor(i / 3) * 4 * C + 2 * C;
      const pl = meshOf(new THREE.PlaneGeometry(4 * C - 0.4, 4 * C - 0.4), new THREE.MeshBasicMaterial({ color: '#02040a', transparent: true, opacity: 0, depthWrite: false, fog: false }));
      pl.rotation.x = -Math.PI / 2; pl.position.set(cx, WALL_H + 0.7, cz); pl.renderOrder = 2; world.add(pl);
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffd98a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); lamp.scale.set(15, 15, 1); lamp.position.set(cx, WALL_H + 3, cz); world.add(lamp);
      const post = meshOf(new THREE.CylinderGeometry(0.22, 0.22, WALL_H + 3, 8), toon('#20242e')); post.position.set(cx, (WALL_H + 3) / 2, cz); world.add(post);
      S.dark.push({ pl, lamp, a: 0 });
    }
  } else if (mode === 'dust') {
    const tex = memo('stormtex', () => tile(256, 256, (x, w, h) => { x.fillStyle = '#c0803c'; x.fillRect(0, 0, w, h); for (let i = 0; i < 70; i++) { const cx = Math.random() * w, cy = Math.random() * h, r = 20 + Math.random() * 50, g = x.createRadialGradient(cx, cy, 2, cx, cy, r); g.addColorStop(0, 'rgba(255,210,140,.55)'); g.addColorStop(1, 'rgba(255,210,140,0)'); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2); } }));
    const st = meshOf(new THREE.BoxGeometry(1, 12, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.62, depthWrite: false, fog: false })); st.renderOrder = 4; st.visible = false; world.add(st);
    const hz = memo('hazline', () => tile(128, 32, (x, w, h) => { x.fillStyle = '#ffcf2a'; x.fillRect(0, 0, w, h); x.fillStyle = '#1d1d1a'; for (let k = -2; k < 10; k++) { x.beginPath(); x.moveTo(k * 24, h); x.lineTo(k * 24 + 12, h); x.lineTo(k * 24 + 24, 0); x.lineTo(k * 24 + 12, 0); x.fill(); } }));
    const ln = meshOf(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: hz, transparent: true, opacity: 0.8, depthWrite: false })); ln.rotation.x = -Math.PI / 2; ln.position.y = 0.12; ln.visible = false; world.add(ln);
    S.mx.storm = st; S.mx.line = ln; S.mx.tex = tex;
  } else if (mode === 'ice') {
    R.cps.forEach((c, i) => {
      const g = new THREE.Group(), x = (c[0] + 0.5) * C, z = (c[1] + 0.5) * C, last = i === R.cps.length - 1;
      const ring = meshOf(new THREE.TorusGeometry(3.4, 0.28, 8, 32), new THREE.MeshBasicMaterial({ color: last ? '#ffd23e' : '#5fe3ff' })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.4;
      const beam = meshOf(new THREE.CylinderGeometry(0.35, 0.35, 14, 8, 1, true), new THREE.MeshBasicMaterial({ color: last ? '#ffd23e' : '#5fe3ff', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })); beam.position.y = 7;
      const pad = meshOf(new THREE.CircleGeometry(3.4, 28), new THREE.MeshBasicMaterial({ color: last ? '#ffd23e' : '#5fe3ff', transparent: true, opacity: 0.22, depthWrite: false })); pad.rotation.x = -Math.PI / 2; pad.position.y = 0.1;
      const lab = labelSprite(last ? '★' : String(i + 1), last ? '#ffd23e' : '#ffffff', 5.5); lab.position.y = 8;
      g.add(ring, beam, pad, lab); g.position.set(x, 0, z); world.add(g); S.cpObjs.push({ g, ring, beam, pad, lab, last });
    });
  } else if (mode === 'foundry') {
    R.plates.forEach((c, i) => {
      const g = new THREE.Group(), x = (c[0] + 0.5) * C, z = (c[1] + 0.5) * C;
      const base = meshOf(new THREE.CylinderGeometry(4.5, 4.7, 0.4, 6), toon('#2c2622')); base.position.y = 0.2;
      const rim = meshOf(new THREE.TorusGeometry(4.0, 0.16, 6, 6), new THREE.MeshBasicMaterial({ color: '#ff9a2e' })); rim.rotation.x = Math.PI / 2; rim.rotation.z = Math.PI / 6; rim.position.y = 0.5;
      const lab = labelSprite('0%', '#ffd23e', 6, 64); lab.position.y = 3.2;
      g.add(base, rim, lab); g.position.set(x, 0, z); world.add(g); S.plateObjs.push({ g, rim, lab, pct: -1, prog: null });
    });
    R.vents.forEach((c, i) => {
      const x = (c[0] + 0.5) * C, z = (c[1] + 0.5) * C, g = new THREE.Group();
      const pipe = meshOf(new THREE.CylinderGeometry(0.7, 0.9, 1.6, 10), toon('#6a5a4c')); pipe.position.y = 0.8; const cap = meshOf(new THREE.CylinderGeometry(0.95, 0.95, 0.25, 10), toon('#3a302a')); cap.position.y = 1.7;
      g.add(pipe, cap); g.position.set(x, 0, z); world.add(g); S.vents.push({ x, z, off: i * 1.7 });
    });
  } else if (mode === 'relic') {
    const ex = new THREE.Group(), pad = meshOf(new THREE.BoxGeometry(6.4, 0.3, 6.4), new THREE.MeshBasicMaterial({ color: '#ffd23e', transparent: true, opacity: 0.55 })); pad.position.y = 0.2;
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(6.4, 0.3, 6.4)), new THREE.LineBasicMaterial({ color: '#fff3a0' })); edge.position.y = 0.2;
    const beam = meshOf(new THREE.CylinderGeometry(0.5, 2.6, 16, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd23e', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false })); beam.position.y = 8;
    const lab = labelSprite('▲', '#fff3a0', 5, 100); lab.position.y = 3;
    ex.add(pad, edge, beam, lab); world.add(ex); S.mx.extract = ex; ex.position.set(R.extract[0], 0, R.extract[1]);
    const rl = new THREE.Group(), gold = toon('#ffc926'), gold2 = toon('#ffe27a');
    const body = meshOf(new THREE.CylinderGeometry(0.7, 1.0, 1.7, 10), gold); body.position.y = 0.85; const head = meshOf(new THREE.SphereGeometry(0.85, 14, 10), gold2); head.position.y = 2.3;
    const eye1 = meshOf(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: '#1a8a4a' })); eye1.position.set(0.3, 2.45, 0.7); const eye2 = eye1.clone(); eye2.position.z = -0.7;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffd23e', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); halo.scale.set(7, 7, 1); halo.position.y = 1.6;
    rl.add(body, head, eye1, eye2, halo); world.add(rl); S.mx.relic = rl; S.mx.relicHalo = halo; rl.visible = false;
  }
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
  if (S.portalFx) { const t = performance.now() / 1000; for (const f of S.portalFx) { const left = S.pc ? S.pc[f.pair] || 0 : 0, k = left > 0 ? 0.18 + 0.5 * (1 - left / 3) : 1; const dw = (S.pw || []).find((q) => q[1] === f.pair && q[2] === f.end), fr = dw ? dw[3] / 3 : 0; f.disc.rotation.z += dt * ((left > 0 ? 0.6 + 1.2 * (1 - left / 3) : 1.8) + fr * 9); f.halo.scale.setScalar(5 + 5 * fr); if (fr > 0) f.ring.scale.setScalar(1 + 0.35 * fr); f.ring.scale.setScalar(left > 0 ? 0.85 + 0.15 * (1 - left / 3) : 1 + Math.sin(t * 4) * 0.05); f.beam.scale.y = k; f.beam.position.y = 3.5 * k; f.beam.material.opacity = (left > 0 ? 0.06 : 0.14 + Math.sin(t * 3) * 0.04); f.halo.material.opacity = (left > 0 ? 0.12 + 0.2 * (1 - left / 3) : 0.45 + Math.sin(t * 5) * 0.12); f.disc.material.opacity = left > 0 ? 0.45 : 1; } }
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i]; f.life -= dt;
    if (f.life <= 0) { scene.remove(f.s); f.s.material.dispose(); fx.splice(i, 1); continue; }
    const k = 1 - f.life / f.max, dm = Math.max(0, 1 - f.drag * dt);
    f.vx *= dm; f.vy *= dm; f.vz *= dm;
    f.s.position.x += f.vx * dt; f.s.position.y += f.vy * dt; f.s.position.z += f.vz * dt;
    const sz = Math.max(0.05, f.size + f.grow * k); f.s.scale.set(sz, sz, 1); f.s.material.opacity = f.op * (1 - k) * (1 - k * 0.3);
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]; r.life -= dt; if (r.life <= 0) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); rings.splice(i, 1); continue; }
    const k = 1 - r.life / r.max, sc = 1 + r.size * (1 - (1 - k) * (1 - k)); r.m.scale.set(sc, sc, 1); r.m.material.opacity = 0.7 * (1 - k);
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
const marks = [], MARKN = 140; let markI = 0, markGeo = null, markMat = null;
function treadMark(x, z, h) {
  if (CFG.quality === 'low' || (CFG.quality === 'auto' && qLow)) return;
  if (!markGeo) { markGeo = new THREE.PlaneGeometry(0.7, 0.34); markMat = new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); }
  let m = marks[markI % MARKN];
  if (!m) { m = new THREE.Mesh(markGeo, markMat.clone()); m.rotation.order = 'YXZ'; m.rotation.x = -Math.PI / 2; marks[markI % MARKN] = m; scene.add(m); }
  markI++; m.position.set(x, 0.075, z); m.rotation.y = -h; m.userData.t = 9; m.material.opacity = 0.2; m.visible = true;
}
function fadeMarks(dt) { for (const m of marks) if (m.visible) { m.userData.t -= dt; m.material.opacity = Math.max(0, Math.min(0.2, m.userData.t * 0.03)); if (m.userData.t <= 0) m.visible = false; } }
let motes = null;
function ambientMotes(dt, W, H) {
  if (CFG.quality === 'low' || (CFG.quality === 'auto' && qLow)) { if (motes) motes.visible = false; return; }
  if (!motes) {
    const n = 140, pos = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pos[i * 3] = Math.random(); pos[i * 3 + 1] = 0.5 + Math.random() * 9; pos[i * 3 + 2] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    motes = new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff3d6', size: 0.28, transparent: true, opacity: 0.45, depthWrite: false, sizeAttenuation: true })); motes.frustumCulled = false; scene.add(motes); motes.userData.base = pos.slice();
  }
  motes.visible = true; const a = motes.geometry.attributes.position.array, b = motes.userData.base, t = performance.now() / 1000;
  for (let i = 0; i < a.length; i += 3) { a[i] = ((b[i] + t * 0.004 * (1 + (i % 5))) % 1) * W; a[i + 1] = b[i + 1] + Math.sin(t * 0.6 + i) * 0.5; a[i + 2] = ((b[i + 2] + t * 0.0025) % 1) * H; }
  motes.geometry.attributes.position.needsUpdate = true;
  const sty = STY[S.styleKey]; if (sty && sty.sun) motes.material.color.set(sty.sun);
}
const rings = [];
function shockwave(x, z, size, color) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color: color || '#ffe7b0', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.3, z); scene.add(m); rings.push({ m, life: 0.5, max: 0.5, size });
}
function flashScreen(color, a) { const e = document.getElementById('fxflash'); if (!e) return; e.style.transition = 'none'; e.style.background = color; e.style.opacity = a; requestAnimationFrame(() => { e.style.transition = 'opacity .35s ease-out'; e.style.opacity = 0; }); }
function explode(x, z, color) {
  shockwave(x, z, 9, '#ffe7b0'); shockwave(x, z, 5, color || '#ffffff'); flashScreen('#fff2cc', 0.12); S.fovPunch = 1;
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

/* ------------------- per-map live objects (storm, power cuts, gates, plates, relic ...) ------------------- */
const mineMeshes = new Map(), decoyMeshes = new Map();
const darkIdx = (x, z) => Math.min(2, Math.max(0, Math.floor(x / 36))) + 3 * Math.min(1, Math.max(0, Math.floor(z / 36)));
function ventOn(v, rt) { return ((rt + v.off) % 9) < 2.6; }
function steamAt(x, z, rt) { for (const v of S.vents) if (ventOn(v, rt) && Math.hypot(v.x - x, v.z - z) < 7) return true; return false; }
function concealed(pid, tk, now, sim) {          // hidden from minimap / outline: dark city blocks and steam clouds
  if ((S.reveal[pid] || 0) > now) return false;
  if (S.mode === 'blackout' && sim.bo) return sim.bo[0][darkIdx(tk.x, tk.z)] === '0';
  if (S.mode === 'foundry') return steamAt(tk.x, tk.z, sim.rt);
  return false;
}
function popText(x, z, text, color, size = 6) {
  const sp = labelSprite(text, color, size, 78); sp.position.set(x, 3, z); scene.add(sp); S.pops.push({ sp, t: 0 });
}
function updateModeWorld(sim, now, dt, locals) {
  const R = S.round, mode = R.mode, mx = S.mx;
  for (let i = S.pops.length - 1; i >= 0; i--) { const p = S.pops[i]; p.t += dt; p.sp.position.y = 3 + p.t * 3; p.sp.material.opacity = clamp(1.6 - p.t, 0, 1); if (p.t > 1.6) { scene.remove(p.sp); S.pops.splice(i, 1); } }
  if (mode === 'blackout' && sim.bo) {
    S.dark.forEach((d, i) => {
      let tgt = sim.bo[0][i] === '0' ? 0.66 : 0;
      if (sim.bo[1] === i && sim.bo[2] < 1.4) tgt = Math.sin(now / 55) > 0 ? 0.66 : 0.05;
      d.a = lerp(d.a, tgt, Math.min(1, dt * 9)); d.pl.material.opacity = d.a; d.lamp.material.opacity = clamp(1 - d.a / 0.6, 0, 1) * 0.5;
    });
  } else if (mode === 'dust' && sim.st && mx.storm) {
    const [edge, step, tn, max] = sim.st, tgt = step * R.C; mx.front = lerp(mx.front, tgt, Math.min(1, dt * 2.2)); const f = mx.front, st = mx.storm, ln = mx.line, { W, H, C } = R;
    st.visible = f > 0.3;
    ln.rotation.set(-Math.PI / 2, 0, 0);
    if (edge === 0) { st.scale.set(f + 40, 1, H + 80); st.position.set((f - 40) / 2, 6, H / 2); ln.scale.set(1.6, H, 1); ln.position.set(f + C, 0.12, H / 2); }
    else if (edge === 1) { st.scale.set(f + 40, 1, H + 80); st.position.set(W - (f - 40) / 2, 6, H / 2); ln.scale.set(1.6, H, 1); ln.position.set(W - f - C, 0.12, H / 2); }
    else if (edge === 2) { st.scale.set(W + 80, 1, f + 40); st.position.set(W / 2, 6, (f - 40) / 2); ln.scale.set(W, 1.6, 1); ln.position.set(W / 2, 0.12, f + C); }
    else { st.scale.set(W + 80, 1, f + 40); st.position.set(W / 2, 6, H - (f - 40) / 2); ln.scale.set(W, 1.6, 1); ln.position.set(W / 2, 0.12, H - f - C); }
    mx.tex.offset.x += dt * 0.05;
    if (mx.beacons) mx.beacons.forEach((b, i) => { b.material.color.set(Math.sin(now / 260 + i * 1.1) > -0.2 ? '#ffc760' : '#5a4a30'); });
    ln.visible = step < max; ln.material.opacity = tn < 3 ? 0.5 + 0.5 * Math.sin(now / 60) : 0.55 + 0.25 * Math.sin(now / 300);
    mx.warn = tn < 3 && step < max;
    if (f > 0.3 && Math.random() < 0.7) { const a = Math.random(), x = edge === 0 ? f : edge === 1 ? W - f : a * W, z = edge === 2 ? f : edge === 3 ? H - f : a * H; addFx({ x, y: 1 + Math.random() * 4, z, vx: edge === 0 ? 5 : edge === 1 ? -5 : 0, vz: edge === 2 ? 5 : edge === 3 ? -5 : 0, life: 1.6, size: 5, grow: 7, color: '#d6994f', op: 0.45, drag: 0.6 }); }
  } else if (mode === 'ice') {
    const me = locals[0], tk = me && sim.tanks.get(me.id), cp = tk ? tk.cp : 0;
    S.cpObjs.forEach((o, i) => {
      const done = i < cp, next = i === cp; o.ring.rotation.z = now / 700;
      const col = done ? '#7dff9a' : o.last ? '#ffd23e' : '#5fe3ff'; o.ring.material.color.set(col); o.beam.material.color.set(col); o.pad.material.color.set(col);
      o.beam.material.opacity = done ? 0.12 : next ? 0.5 + 0.2 * Math.sin(now / 200) : 0.28; o.g.scale.setScalar(next ? 1 + 0.06 * Math.sin(now / 200) : 1);
    });
  } else if (mode === 'foundry' && sim.fd) {
    const [act, owner, v, cont] = sim.fd, own = pById(owner);
    S.plateObjs.forEach((o, i) => {
      const on = i === act; o.rim.material.color.set(on ? (cont ? (Math.sin(now / 90) > 0 ? '#ff3b3b' : '#ffd23e') : own ? own.color : '#ffd23e') : '#6a4a2a'); o.lab.visible = on;
      if (on) {
        const pct = Math.round(v * 100);
        if (pct !== o.pct) {
          o.pct = pct; if (o.prog) { o.g.remove(o.prog); o.prog.geometry.dispose(); }
          if (v > 0.01) { o.prog = meshOf(new THREE.RingGeometry(2.2, 3.5, 40, 1, 0, Math.PI * 2 * v), new THREE.MeshBasicMaterial({ color: own ? own.color : '#ffd23e', side: THREE.DoubleSide, transparent: true, opacity: 0.85 })); o.prog.rotation.x = -Math.PI / 2; o.prog.position.y = 0.55; o.g.add(o.prog); } else o.prog = null;
          const c = o.lab.userData.c, x = c.getContext('2d'); x.clearRect(0, 0, 128, 128); x.font = "800 56px 'Bricolage Grotesque',system-ui,sans-serif"; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 10; x.strokeStyle = 'rgba(10,20,20,.85)'; x.strokeText(pct + '%', 64, 66); x.fillStyle = '#ffd23e'; x.fillText(pct + '%', 64, 66); o.lab.material.map.needsUpdate = true;
        }
      } else if (o.prog) { o.g.remove(o.prog); o.prog = null; o.pct = -1; }
    });
    for (const vt of S.vents) if (ventOn(vt, sim.rt) && Math.random() < 0.7) addFx({ x: vt.x + (Math.random() - 0.5) * 1.2, y: 1.8, z: vt.z + (Math.random() - 0.5) * 1.2, vy: 4 + Math.random() * 3, vx: (Math.random() - 0.5) * 3, vz: (Math.random() - 0.5) * 3, life: 1.5, size: 3.5, grow: 7, color: '#e6e6e6', op: 0.5, drag: 0.7 });
  } else if (mode === 'relic' && sim.rl) {
    const [rx, rz, car, ping, ex, ez] = sim.rl, rl = mx.relic, carT = car ? sim.tanks.get(car) : null;
    mx.extract.position.set(ex, 0, ez); mx.extract.children[2].material.opacity = 0.16 + 0.07 * Math.sin(now / 250);
    rl.visible = true; rl.rotation.y = now / 600;
    if (carT) rl.position.set(carT.x, 4.6 + Math.sin(now / 200) * 0.25, carT.z); else rl.position.set(rx, 1.0 + Math.sin(now / 300) * 0.35, rz);
    mx.relicHalo.material.opacity = 0.7 + 0.25 * Math.sin(now / 180);
  }
  if (mode === 'phase' && sim.gp) S.mx.gp = sim.gp;
  const ph = sim.gp; if (ph) for (const gt of S.gates) { const warn = ph[1] < 3, f = warn ? (Math.sin(now / 70) > 0 ? 1 : 0.35) : 1; gt.mesh.material.opacity = (gt.open ? 0.7 : 1) * f; gt.frame.visible = f > 0.5; }
  for (const [id, m] of mineMeshes) if (!(sim.mn || []).some((e) => e[0] === id)) { scene.remove(m); mineMeshes.delete(id); }
  for (const e of sim.mn || []) {
    let m = mineMeshes.get(e[0]); if (!m) { m = new THREE.Group(); const b = meshOf(new THREE.CylinderGeometry(1.0, 1.15, 0.45, 14), toon('#3a3a42')), l = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ff3030', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); l.scale.set(2.4, 2.4, 1); l.position.y = 0.5; m.add(b, l); m.userData.l = l; scene.add(m); mineMeshes.set(e[0], m); }
    m.position.set(e[1], 0.25, e[2]); m.userData.l.material.opacity = e[4] ? (Math.sin(now / 110) > 0 ? 1 : 0.25) : 0.15;
  }
  for (const [id, m] of decoyMeshes) if (!(sim.dc || []).some((e) => e[0] === id)) { scene.remove(m); decoyMeshes.delete(id); }
  for (const e of sim.dc || []) {
    let m = decoyMeshes.get(e[0]);
    if (!m) { const o = pById(e[4]); m = makeTank(o ? o.color : '#ffffff', ' ', o ? o.skin : 'std', S.mode); const holo = new THREE.MeshBasicMaterial({ color: o ? o.color : '#fff', wireframe: true, transparent: true, opacity: 0.7 }); m.traverse((c) => { if (c.isMesh) c.material = holo; }); m.userData.marker.visible = false; m.userData.ghosts.forEach((g) => (g.visible = false)); m.userData.sh.visible = false; decoyMeshes.set(e[0], m); }
    m.position.set(e[1], 0, e[2]); m.rotation.y = -e[3]; m.visible = true; m.userData.marker.visible = false;
  }
}

/* ------------------------------ desert scenery ------------------------------- */
function sceneryDesert(W, H) {
  const bk = makeBaker();
  const sand = toon('#e9bf74'), sand2 = toon('#d9a65c'), trunk = toon('#8a5a2b'), leaf = toon('#3f9a45'), leaf2 = toon('#2f7f3a'), stone = toon('#d9b88a'), stone2 = toon('#b8946a'), dark = toon('#3b2a1e'), wood = toon('#8c5a2c'), rust = toon('#b8452e'), metal = toon('#8e969f');
  const cx = W / 2, cz = H / 2;
  const sph = new THREE.SphereGeometry(1, 20, 12), box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 14), cone = new THREE.ConeGeometry(1, 1, 8);
  // dunes
  for (let i = 0; i < 26; i++) {                    // low, far dunes so nothing looms over the arena
    const a = (i / 26) * 6.283 + rnd(-0.1, 0.1), r = 210 + rnd(0, 120), s = rnd(40, 80);
    bk.add(sph, i % 3 ? sand : sand2, { p: [cx + Math.cos(a) * r * 1.2, -s * 0.1, cz + Math.sin(a) * r], s: [s * 1.7, s * 0.12, s], r: [0, rnd(0, 3), 0], o: false });
  }
  const mesa = toon('#b9855a'), mesa2 = toon('#a06f48');                 // distant mesas and rock spires ring the horizon
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 6.283 + rnd(-0.15, 0.15), r = 300 + rnd(0, 60), bx = cx + Math.cos(a) * r * 1.25, bz = cz + Math.sin(a) * r, h = rnd(28, 70), w = rnd(34, 70);
    bk.add(cyl, i % 2 ? mesa : mesa2, { p: [bx, h / 2, bz], s: [w, h, w * 0.8], r: [0, rnd(0, 3), 0], o: false });
    bk.add(cyl, mesa, { p: [bx, h + 2, bz], s: [w * 1.08, 4, w * 0.88], r: [0, 0, 0], o: false });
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
  const g = new THREE.Group(); bk.build(g, false); scene.add(g); return g;
}

/* ------------------------------------ tanks ---------------------------------- */
const BX = new THREE.BoxGeometry(1, 1, 1), CY = new THREE.CylinderGeometry(1, 1, 1, 16), SP = new THREE.SphereGeometry(1, 16, 10), HEMI = new THREE.SphereGeometry(1, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2);
const starMat = (() => {
  const [c, x] = cvs(128, 128); x.fillStyle = 'rgba(245,245,235,.92)'; x.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 24 : 58; x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } x.closePath(); x.fill();
  x.strokeStyle = 'rgba(30,30,25,.55)'; x.lineWidth = 3; x.stroke();
  return new THREE.MeshBasicMaterial({ map: srgb(new THREE.CanvasTexture(c)), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
})();
const skinTexs = {};
function skinTex(id) {
  if (id === 'camo' || !id) return camoTex;
  return skinTexs[id] || (skinTexs[id] = (() => {
    const [c, x] = cvs(128, 128); x.fillStyle = id === 'gold' ? '#ffffff' : '#e9e9e9'; x.fillRect(0, 0, 128, 128);
    if (id === 'stripe') { x.fillStyle = '#8c8c8c'; for (let k = -4; k < 10; k++) { x.beginPath(); x.moveTo(k * 24, 128); x.lineTo(k * 24 + 12, 128); x.lineTo(k * 24 + 140, 0); x.lineTo(k * 24 + 128, 0); x.fill(); } }
    else if (id === 'dots') { x.fillStyle = '#909090'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.beginPath(); x.arc(16 + i * 32 + (j % 2) * 16, 16 + j * 32, 9, 0, 6.28); x.fill(); } }
    else if (id === 'checker') { x.fillStyle = '#7a7a7a'; for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if ((i + j) % 2) x.fillRect(i * 16, j * 16, 16, 16); }
    else if (id === 'flame') { const g = x.createLinearGradient(0, 128, 0, 0); g.addColorStop(0, '#6a6a6a'); g.addColorStop(0.55, '#b6b6b6'); g.addColorStop(1, '#f0f0f0'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); x.fillStyle = '#e9e9e9'; for (let i = 0; i < 5; i++) { x.beginPath(); x.moveTo(i * 28 - 6, 128); x.quadraticCurveTo(i * 28 + 6, 70, i * 28 + 14, 46 + (i % 2) * 20); x.quadraticCurveTo(i * 28 + 22, 80, i * 28 + 34, 128); x.fill(); } }
    else if (id === 'stars') { x.fillStyle = '#7e7e7e'; for (const [px, py, r] of [[30, 34, 20], [92, 28, 14], [64, 90, 22], [108, 100, 12], [16, 104, 12]]) { x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.42 : r; x.lineTo(px + Math.cos(a) * rr, py + Math.sin(a) * rr); } x.closePath(); x.fill(); } }
    else if (id === 'gold') { const g = x.createLinearGradient(0, 0, 128, 128); g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#c8c8c8'); g.addColorStop(1, '#ffffff'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
    speck(x, 128, 128, 500, ['rgba(0,0,0,.05)', 'rgba(255,255,255,.12)']);
    const t = srgb(new THREE.CanvasTexture(c)); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  })());
}
const TANK_THEME = {
  dust:     { steel: '#b9ab8c', olive: '#6e6446', dark: '#3a352c' },
  blackout: { steel: '#5d6679', olive: '#3a3f78', dark: '#1a1c24', extra: (bk, m) => { const lamp = new THREE.MeshBasicMaterial({ color: '#fff3c4' }); for (const z of [-0.7, 0.7]) bk.add(BX, lamp, { p: [2.36, 1.0, z], s: [0.12, 0.26, 0.4], o: false }); } },
  toy:      { steel: '#f2f2f2', olive: '#f6c820', dark: '#3a4a7a', orange: '#f6c820', extra: (bk, m) => { const y = new THREE.MeshBasicMaterial({ color: '#f6c820' }); for (let i = -2; i <= 2; i++) for (const z of [-0.6, 0.6]) bk.add(CY, y, { p: [-0.4 + i * 0.5, 2.22, z], s: [0.16, 0.14, 0.16], o: false }); bk.add(CY, y, { p: [-0.1, 3.0, 0], s: [0.9, 0.12, 0.9], o: false }); } },
  arcade:   { steel: '#d2dae8', olive: '#4a9cff', dark: '#262b44', orange: '#ffd85b' },
  ice:      { steel: '#eef5fb', olive: '#dbe8f4', dark: '#2a3550', extra: (bk, m) => { const w = new THREE.MeshLambertMaterial({ color: '#ffffff' }); bk.add(HEMI, w, { p: [-0.1, 2.95, 0], s: [0.8, 0.28, 0.8], o: false }); bk.add(BX, w, { p: [0.2, 1.62, 0.9], s: [1.4, 0.12, 0.5], o: false }); bk.add(BX, w, { p: [0.2, 1.62, -0.9], s: [1.4, 0.12, 0.5], o: false }); } },
  phase:    { steel: '#e9eef5', olive: '#d4dbe6', dark: '#1f2638', extra: (bk, m) => { const c = new THREE.MeshBasicMaterial({ color: '#35e6ff' }); for (const z of [-1.04, 1.04]) bk.add(BX, c, { p: [0.2, 1.3, z], s: [2.8, 0.1, 0.05], o: false }); for (const z of [-0.6, 0.6]) bk.add(BX, c, { p: [2.38, 1.0, z], s: [0.1, 0.18, 0.34], o: false }); } },
  foundry:  { steel: '#b27a44', olive: '#3b302a', dark: '#241d19', orange: '#ffad48', extra: (bk, m) => { const br = toon('#b8742c'); bk.add(CY, br, { p: [-1.3, 2.4, 0.9], s: [0.2, 1.0, 0.2] }); bk.add(CY, br, { p: [-1.1, 2.95, 0.9], r: [0, 0, Math.PI / 2], s: [0.2, 0.5, 0.2], o: false }); bk.add(SP, toon('#d8d8d8'), { p: [-0.85, 3.2, 0.9], s: [0.28, 0.28, 0.28], o: false }); } },
  relic:    { steel: '#b4a57e', olive: '#76803f', dark: '#2c3322', extra: (bk, m) => { const mo = toon('#4f8a35'); for (const [x, z, s] of [[-0.5, 0.5, 0.42], [0.2, -0.6, 0.34], [-1.2, -0.3, 0.3], [0.9, 0.3, 0.26]]) bk.add(SP, mo, { p: [x, 2.45 + (x > 0 ? 0.25 : 0), z], s: [s, s * 0.6, s], o: false }); } },
};
function makeTank(color, name, skin, theme) {
  const g = new THREE.Group(), root = new THREE.Group(); root.scale.setScalar(0.86); g.add(root);
  const col = new THREE.Color(color);
  const body = skin === 'gold' ? new THREE.Color('#ffc42e') : col, sk = skinTex(skin);
  const paint = toonB(body.clone(), { map: sk }), paint2 = toonB(body.clone().lerp(new THREE.Color('#ffffff'), 0.2), { map: sk }), shade = toonB(col.clone().multiplyScalar(0.5)), olive = toonB((TANK_THEME[theme] || {}).olive || '#5d6148');
  const TH = TANK_THEME[theme] || {};
  const steel = toonB(TH.steel || '#a9b2bc'), dark = toonB(TH.dark || '#2b2b32'), orange = toonB(TH.orange || '#f08a24'), gold = new THREE.MeshBasicMaterial({ color: '#ffd45c' });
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
  // extra hull detail: hatch, fuel drums, tow cable, tail lights, mud flaps, smoke launchers
  bk.add(CY, shade, { p: [-0.45, 2.52, -0.35], s: [0.36, 0.08, 0.36], o: false }); bk.add(CY, steel, { p: [-0.45, 2.6, -0.35], s: [0.26, 0.05, 0.26], o: false });
  bk.add(BX, dark, { p: [-0.45, 2.68, -0.35], s: [0.3, 0.05, 0.05], o: false });
  for (const z of [-0.55, 0.0]) bk.add(CY, dark, { p: [-1.95, 1.55, z], s: [0.3, 0.72, 0.3] });
  for (const z of [-0.55, 0.0]) { bk.add(CY, steel, { p: [-1.95, 1.9, z], s: [0.32, 0.05, 0.32], o: false }); bk.add(CY, steel, { p: [-1.95, 1.2, z], s: [0.32, 0.05, 0.32], o: false }); }
  const tail = new THREE.MeshBasicMaterial({ color: '#ff3b2f' });
  for (const z of [-0.85, 0.85]) bk.add(BX, tail, { p: [-1.84, 1.35, z], s: [0.06, 0.16, 0.3], o: false });
  for (const z of [-1.9, 1.9]) { bk.add(BX, dark, { p: [-2.05, 0.35, z], s: [0.1, 0.5, 0.6], o: false }); bk.add(BX, dark, { p: [2.05, 0.35, z], s: [0.1, 0.5, 0.6], o: false }); }
  for (const z of [-0.35, -0.12, 0.12, 0.35]) bk.add(CY, steel, { p: [0.55, 2.9, z * 1.4], r: [0, 0, 0.7], s: [0.05, 0.28, 0.05], o: false });
  for (let i = -3; i <= 3; i++) for (const z of [-1.3, 1.3]) bk.add(BX, steel, { p: [i * 0.55, 1.28, z * 0.78], s: [0.12, 0.04, 0.12], o: false });
  bk.add(BX, olive, { p: [1.2, 1.66, 0.7], s: [0.9, 0.08, 0.5], o: false });
  bk.add(BX, dark, { p: [1.2, 1.72, 0.7], s: [0.7, 0.04, 0.3], o: false });
  if (TH.extra) TH.extra(bk, { paint, paint2, shade, steel, dark, gold });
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
  for (const k of [-1, 1]) bkBarrel.add(BX, steel, { p: [2.2, k * 0.2, 0], s: [0.36, 0.06, 0.36], o: false });
  bkBarrel.add(CY, steel, { p: [0.9, 0, 0], r: [0, 0, Math.PI / 2], s: [0.4, 0.12, 0.4], o: false });
  bkBarrel.add(CY, dark, { p: [2.48, 0, 0], r: [0, 0, Math.PI / 2], s: [0.36, 0.04, 0.36], o: false });
  const barrelMeshes = bkBarrel.build(barrel, true, outlineMat);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffd37a', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  { const gb = new THREE.Mesh(barrelMeshes[barrelMeshes.length - 1].geometry, ghostMat); gb.renderOrder = 6; barrel.add(gb); ghosts.push(gb); }
  flash.position.set(2.9, 0, 0); flash.scale.set(3.2, 3.2, 1); flash.visible = false; barrel.add(flash);
  const sh = new THREE.Mesh(new THREE.SphereGeometry(2.7, 24, 16), new THREE.MeshBasicMaterial({ color: '#5fe3ff', transparent: true, opacity: 0.26, depthWrite: false }));
  sh.position.y = 1.4; sh.visible = false; g.add(sh);
  const marker = markerSprite(color, name); g.add(marker);
  g.userData = { sh, marker, color, name, skin, theme, flash, barrel, treads, ghosts, mats: [paint, paint2, shade], orig: [paint.color.clone(), paint2.color.clone(), shade.color.clone()], wreck: false, recoil: 0, flashT: 0, px: 0, pz: 0, smokeT: 0, dustT: 0, exT: 0 };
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

const CRATE_COL = { homing: '#ff6a4d', mega: '#ffb020', shield: '#5fe3ff', mine: '#ff9a3d', radar: '#7dff8a', decoy: '#c58bff', repair: '#ff6b9a' };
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
  else if (type === 'mine') { x.beginPath(); x.arc(64, 70, 24, 0, 6.28); x.fill(); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; x.beginPath(); x.moveTo(64 + Math.cos(a) * 24, 70 + Math.sin(a) * 24); x.lineTo(64 + Math.cos(a) * 40, 70 + Math.sin(a) * 40); x.stroke(); } }
  else if (type === 'radar') { for (const r of [18, 34, 50]) { x.beginPath(); x.arc(64, 82, r, Math.PI * 1.1, Math.PI * 1.9); x.stroke(); } x.beginPath(); x.arc(64, 82, 6, 0, 6.28); x.fill(); }
  else if (type === 'decoy') { x.strokeRect(26, 62, 60, 34); x.setLineDash([8, 8]); x.strokeRect(44, 44, 60, 34); x.setLineDash([]); x.beginPath(); x.arc(56, 79, 6, 0, 6.28); x.fill(); }
  else if (type === 'repair') { x.beginPath(); x.moveTo(52, 26); x.lineTo(76, 26); x.lineTo(76, 52); x.lineTo(102, 52); x.lineTo(102, 76); x.lineTo(76, 76); x.lineTo(76, 102); x.lineTo(52, 102); x.lineTo(52, 76); x.lineTo(26, 76); x.lineTo(26, 52); x.lineTo(52, 52); x.closePath(); x.fill(); }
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
  { const old = S.pc; S.pc = m.pc || null; S.pw = m.pw || []; if (old && S.pc && S.portalFx) S.pc.forEach((v, i) => { if (old[i] > 0 && v <= 0) { SFX.power(true); const pr = S.round.portals[i]; for (const [px, pz] of [[pr[0], pr[1]], [pr[2], pr[3]]]) addFx({ x: px, y: 1, z: pz, life: 0.6, size: 2, grow: 8, color: pr[4], add: true, op: 0.7 }); } }); }
  { const lt = S.lastSnapT; S.lastSnapT = m.rt; if (lt) { const gap = m.rt - lt; S.gapAvg = S.gapAvg ? S.gapAvg * 0.92 + gap * 0.08 : gap; S.jit = (S.jit || 0) * 0.92 + Math.abs(gap - S.gapAvg) * 0.08; } }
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
  if (m.gp && S.gates && S.gates.length) syncGates(m.gp[0]);
  const nowT = performance.now();
  for (const e of m.ev) {
    const [k, pid, x, z, a1, a2] = e, p = pById(pid), [v, pan] = spat(x || 0, z || 0), mine = !!(p && p.owner === S.id && !p.bot);
    if (k === 'f') {
      S.pings[pid] = { x, z, t: nowT }; S.reveal[pid] = nowT + 1500; SFX.fire(v, pan);
      const tm = tankMeshes.get(pid);
      if (tm) { tm.userData.recoil = 1; tm.userData.flashT = 0.09; } addShake(0.35, v);
      const t = m.tm.get(pid);
      if (t) { const mx = x + Math.cos(t[3]) * 2.6, mz = z + Math.sin(t[3]) * 2.6; addFx({ x: mx, y: 1.95, z: mz, vx: Math.cos(t[3]) * 3, vz: Math.sin(t[3]) * 3, life: 0.7, size: 1.2, grow: 3, color: '#cfcfcf', op: 0.5, drag: 2 }); sparks(mx, 1.95, mz, 5, '#ffd37a'); if (S.mode === 'blackout') addFx({ x: mx, y: 2, z: mz, life: 0.25, size: 14, grow: 6, color: '#fff2c0', add: true, op: 0.8 }); }
    } else if (k === 'h') {
      SFX.lock(v, pan); sparks(x, 1.8, z, 12, '#ff6a4d'); addFx({ x, y: 1.8, z, life: 0.5, size: 1, grow: 6, color: '#ff4d3a', add: true, op: 0.8 });
    } else if (k === 'm' || k === 'g') {
      S.reveal[pid] = nowT + 1500; if (k === 'm') SFX.missile(v, pan); else SFX.mega(v, pan); addShake(0.6, v);
      const tm = tankMeshes.get(pid); if (tm) { tm.userData.recoil = 1; tm.userData.flashT = 0.12; }
      addFx({ x, y: 1.9, z, life: 0.8, size: 1.6, grow: 4, color: '#d8d8d8', op: 0.55, drag: 2 }); sparks(x, 1.9, z, 8, '#ffb347');
    } else if (k === 'x') {
      SFX.burst(Math.max(v, 0.5), pan); addShake(1.1, v);
      addFx({ x, y: 1.7, z, life: 0.45, size: 3, grow: 22, color: '#fff1c2', add: true });
      addFx({ x, y: 1.7, z, life: 0.7, size: 2, grow: 12, color: '#ff8a1f', add: true, op: 0.8 });
      sparks(x, 1.7, z, 36, '#ffd36a');
    } else if (k === 'w') { SFX.thunk(v, pan); sparks(x, 1.6, z, 6, '#ffe6a0'); addFx({ x, y: 1.2, z, life: 0.5, size: 1.2, grow: 2.4, color: '#e8c98c', op: 0.5 }); }
    else if (k === 'hit') { SFX.hit(v, pan); sparks(x, 1.8, z, 14, '#ff8a6a'); addFx({ x, y: 1.9, z, life: 0.3, size: 3, grow: 6, color: '#ffffff', add: true, op: 0.8 }); addShake(0.7, v); if (mine) S.hurtT[pid] = nowT; if (S.mode !== 'ice') popText(x, z, a1 > 0 ? '♥'.repeat(a1) : '', '#ff5a6a', 4.2); }
    else if (k === 'd') {
      explode(x, z, p ? p.color : '#ffffff'); SFX.explode(v, pan); addShake(1.6, v);
      const by = pById(a1); S.feed.push({ t: nowT, a: by && by.id !== pid ? by.name : '', ac: by ? by.color : '#fff', b: p ? p.name : '?', bc: p ? p.color : '#fff', bank: !!a2 }); if (S.feed.length > 6) S.feed.shift();
    }
    else if (k === 's') { SFX.shield(v, pan); sparks(x, 1.5, z, 14, '#8defff'); }
    else if (k === 'p') {
      const type = a1; SFX.pickup(mine ? 1 : v, mine ? 0 : pan); sparks(x, 1.6, z, 10, '#ffffff');
      if (type === 'repair') { SFX.repair(mine ? 1 : v); sparks(x, 2.2, z, 12, '#ff7aa8'); if (mine) popText(x, z, '+♥', '#ff7aa8', 6); }
      else if (type === 'radar') { SFX.radar(mine ? 1 : v); if (mine) popText(x, z, 'RADAR', '#7dff8a', 7); addFx({ x, y: 0.5, z, life: 1.2, size: 2, grow: 40, color: '#7dff8a', add: true, op: 0.5 }); }
      else if (mine && POWER_INFO[type]) popText(x, z, POWER_INFO[type][0].split(' ')[0], POWER_INFO[type][1], 6);
    }
    else if (k === 'mn') { SFX.mineSet(v, pan); }
    else if (k === 'mx') { SFX.explode(Math.max(v, 0.6), pan); addShake(1.2, v); explode(x, z, '#ff9a3d'); }
    else if (k === 'tp') {
      const col = (S.round.portals && S.round.portals[e[6]] || [])[4] || '#ffffff';
      SFX.portal(v, pan); sparks(x, 1.6, z, 14, col); sparks(e[4], 1.6, e[5], 14, col); addFx({ x, y: 1, z, life: 0.5, size: 2, grow: 8, color: col, add: true, op: 0.6 }); addFx({ x: e[4], y: 1, z: e[5], life: 0.6, size: 2, grow: 9, color: col, add: true, op: 0.7 });
      if (p && mine) { const vv = S.views[p.id]; if (vv) { vv.x = e[4]; vv.z = e[5]; vv.h = Math.atan2(S.round.H / 2 - e[5], S.round.W / 2 - e[4]); } flashScreen(col, 0.18); }
    }
    else if (k === 'dc') { SFX.decoy(v, pan); sparks(x, 2, z, 14, '#c58bff'); }
    else if (k === 'dd') { SFX.shield(v, pan); sparks(x, 2, z, 18, '#c58bff'); }
    else if (k === 'wc') { const me = S.soft && S.soft.get(pid); if (me) { me.material.map = stripeTex(1); me.material.needsUpdate = true; } SFX.crack(v, pan); sparks(x, 2.6, z, 8, '#ffd0c0'); addShake(0.3, v); }
    else if (k === 'wb') {
      const me = S.soft && S.soft.get(pid); if (me) { world.remove(me); S.soft.delete(pid); }
      S.round.rects[pid] = GONE; redrawMini(); SFX.wallbreak(v, pan); addShake(0.9, v); sparks(x, 2.4, z, 20, '#ffd0c0');
      for (let i = 0; i < 12; i++) { const mm = new THREE.Mesh(debrisGeo, new THREE.MeshLambertMaterial({ color: i % 2 ? '#ff5a4d' : '#fff4e6', transparent: true })); mm.position.set(x + (Math.random() - 0.5) * 3, 2.4, z + (Math.random() - 0.5) * 3); const a = Math.random() * 6.28, sp = 3 + Math.random() * 7; parts.push({ m: mm, vx: Math.cos(a) * sp, vy: 5 + Math.random() * 8, vz: Math.sin(a) * sp, rx: Math.random() * 10, rz: Math.random() * 10, life: 2 }); scene.add(mm); }
      addFx({ x, y: 1.6, z, life: 0.9, size: 3, grow: 9, color: '#e8d8c8', op: 0.55, drag: 1.5 });
    }
    else if (k === 'sir') { SFX.siren(); S.sirenT = nowT + 3200; }
    else if (k === 'stm') { SFX.rumble(); addShake(1.0, 1); }
    else if (k === 'pw') { SFX.power(!!x); if (S.sty) addShake(0.15, 1); }
    else if (k === 'gs') { SFX.gate(); }
    else if (k === 'cp') { SFX.checkpoint(mine ? 1 : v * 0.6, mine ? 0 : pan); sparks(x, 2, z, 18, '#5fe3ff'); addFx({ x, y: 0.5, z, life: 0.8, size: 3, grow: 22, color: '#8defff', add: true, op: 0.6 }); if (mine) popText(x, z, a1 + '/' + (S.round.cps ? S.round.cps.length : '?'), '#8defff', 6); }
    else if (k === 'rb') { SFX.rewind(mine ? 1 : v, mine ? 0 : pan); sparks(x, 2, z, 20, '#8defff'); addFx({ x, y: 1, z, life: 0.7, size: 3, grow: 14, color: '#8defff', add: true, op: 0.7 }); if (mine) popText(x, z, 'BACK!', '#ff8a9a', 6); }
    else if (k === 'cap') { SFX.capture(); sparks(x, 2, z, 30, '#ffd23e'); addFx({ x, y: 0.5, z, life: 1, size: 3, grow: 30, color: '#ffd23e', add: true, op: 0.6 }); popText(x, z, '+1', '#ffd23e', 8); }
    else if (k === 'rg') { SFX.relicGrab(); sparks(x, 3, z, 16, '#ffd23e'); }
    else if (k === 'rl') { SFX.relicDrop(); sparks(x, 3, z, 18, '#ffd23e'); popText(x, z, 'DROPPED!', '#ffd23e', 7); }
    else if (k === 'rp') { SFX.ping(v, pan); addFx({ x, y: 0.5, z, life: 1.4, size: 2, grow: 46, color: '#ffd23e', add: true, op: 0.55 }); S.pingAt = { x, z, t: nowT }; }
    else if (k === 'rv') { SFX.capture(); sparks(x, 3, z, 40, '#ffd23e'); popText(x, z, '+1', '#ffd23e', 9); }
    else if (k === 'pt') { SFX.jingle(a1 === 2); popText(x, z, a1 + '×', a1 === 2 ? '#ffd23e' : '#ffffff', a1 === 2 ? 10 : 6.5); sparks(x, 3, z, a1 === 2 ? 30 : 12, a1 === 2 ? '#ffd23e' : '#ffffff'); if (mine || true) S.bankPop = { t: nowT, n: a1, who: p ? p.name : '', color: p ? p.color : '#fff' }; }
    else if (k === 'rs') { SFX.spawn(v, pan); sparks(x, 1.6, z, 16, '#ffffff'); addFx({ x, y: 0.5, z, life: 0.7, size: 2, grow: 12, color: '#ffffff', add: true, op: 0.6 }); }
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
  const lg = S.inlog[pid] || [], o = { x: e[1], z: e[2] }; let h = e[3], idx = -1, vx = e[10] || 0, vz = e[11] || 0;
  const R = S.round, rects = R.rects, dt = 1 / 60, sv = R.sv || 1, carry = e[14] ? 0.85 : 1, ice = R.mode === 'ice' ? R.ice : null;
  t0 = Math.max(t0, t1 - 700);
  for (let i = 0; i < lg.length && lg[i][0] <= t0; i++) idx = i;
  for (let t = t0; t < t1; t += dt * 1000) {
    while (idx + 1 < lg.length && lg[idx + 1][0] <= t) idx++;
    const en = idx >= 0 ? lg[idx] : null, thr = en ? en[1] : 0, turn = en ? en[2] : 0;
    h += turn * 1.8 * dt;
    const spd = (thr >= 0 ? thr * 10 : thr * 10 * 0.6) * sv * carry;
    if (ice) {
      const ci = Math.min(11, Math.max(0, Math.floor(o.x / 9))), cj = Math.min(7, Math.max(0, Math.floor(o.z / 9))), onIce = ice[cj * 12 + ci], mul = onIce ? 1.35 : 0.95, grip = onIce ? 1.5 : 14, k = 1 - Math.exp(-grip * dt);
      vx += (Math.cos(h) * spd * mul - vx) * k; vz += (Math.sin(h) * spd * mul - vz) * k;
      const ox = o.x, oz = o.z; o.x += vx * dt; o.z += vz * dt; pushOutC(o, 1.5, rects); vx = (o.x - ox) / dt; vz = (o.z - oz) / dt;
    } else { o.x += Math.cos(h) * spd * dt; o.z += Math.sin(h) * spd * dt; pushOutC(o, 1.5, rects); }
  }
  return { x: o.x, z: o.z, h };
}
function sample(now) {
  const sn = S.snaps; if (!sn.length) return null;
  const T = now - clamp(55 + (S.gapAvg || 33) + (S.jit || 0) * 2.5, 85, 190);
  let a = sn[0], b = sn[0];
  for (let i = sn.length - 1; i >= 0; i--) if (sn[i].rt <= T) { a = sn[i]; b = sn[i + 1] || sn[i]; break; }
  const k = a === b ? 0 : clamp((T - a.rt) / (b.rt - a.rt), 0, 1);
  const tanks = new Map();
  for (const [pid, eb] of b.tm) {
    const ea = a.tm.get(pid) || eb;
    const jump = ea[4] !== eb[4] || Math.hypot(eb[1] - ea[1], eb[2] - ea[2]) > 8;
    tanks.set(pid, { x: jump ? eb[1] : lerp(ea[1], eb[1], k), z: jump ? eb[2] : lerp(ea[2], eb[2], k), h: jump ? eb[3] : angLerp(ea[3], eb[3], k), alive: !!eb[4], power: eb[5], ammo: eb[6], pt: eb[7], shield: !!eb[8], hp: eb[9], maxhp: eb[16] || 3, inv: !!eb[15], radar: eb[12] || 0, cp: eb[13] || 0, relic: !!eb[14], respT: eb[17] || 0 });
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
  return { tanks, bullets: last.bl.map((e) => ({ id: e[0], x: e[1] + e[3] * dt, z: e[2] + e[4] * dt, vx: e[3], vz: e[4], own: e[5], kind: e[6], tgt: e[7] })), crates: last.cr, ph: last.ph, pt: last.pt, rt: last.rt || 0, mn: last.mn, dc: last.dc, st: last.st, bo: last.bo, gp: last.gp, fd: last.fd, rl: last.rl };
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
const aimDash = (() => { const [c, x] = cvs(64, 8); x.fillStyle = '#fff'; x.fillRect(0, 0, 40, 8); const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.magFilter = THREE.NearestFilter; return t; })();
const AIM_LAYERS = [['out', 0.5, '#140c06', 0.2, false, 1.70], ['glow', 0.2, null, 0.9, true, 1.74]];
function aimLine(pid, color) {
  let l = aimLines.get(pid);
  if (!l) {
    l = new THREE.Group(); l.userData.layers = [];
    for (const [name, w, col, op, dashed, y] of AIM_LAYERS) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(32 * 3), 3)); geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(32 * 2), 2));
      const idx = []; for (let q = 0; q < 8; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 2, q * 4 + 1, q * 4 + 3); geo.setIndex(idx);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col || color, map: dashed ? aimDash : null, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      m.frustumCulled = false; m.renderOrder = 8; m.userData = { w, y, name }; l.add(m); l.userData.layers.push(m);
    }
    scene.add(l); aimLines.set(pid, l);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.5, 28), new THREE.MeshBasicMaterial({ color: '#ff3b3b', side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false })); ring.renderOrder = 9;
    ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring); l.userData.ring = ring;
  }
  l.userData.base = color;
  return l;
}
function updateAimLine(l, aim) {
  aimDash.offset.x = -(performance.now() / 1000) * 1.6;
  const glowCol = aim.blocked ? '#ff7a2a' : '#' + new THREE.Color(l.userData.base).lerp(new THREE.Color('#ffffff'), 0.2).getHexString();
  for (const m of l.userData.layers) {
    if (m.userData.name === 'glow') m.material.color.set(glowCol);
    const a = m.geometry.attributes.position.array, uv = m.geometry.attributes.uv.array, w = m.userData.w / 2, y = m.userData.y; let cum = 0, q = 0;
    for (let n = 0; n + 1 < aim.pts.length && q < 8; n++, q++) {
      const [x0, z0] = aim.pts[n], [x1, z1] = aim.pts[n + 1], dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz) || 1, nx = -dz / len * w, nz = dx / len * w, u0 = cum / 1.6, u1 = (cum + len) / 1.6; cum += len;
      const o = q * 12; a.set([x0 + nx, y, z0 + nz, x0 - nx, y, z0 - nz, x1 + nx, y, z1 + nz, x1 - nx, y, z1 - nz], o);
      uv.set([u0, 0, u0, 1, u1, 0, u1, 1], q * 8);
    }
    m.geometry.attributes.position.needsUpdate = true; m.geometry.attributes.uv.needsUpdate = true; m.geometry.setDrawRange(0, q * 6);
  }
  const r = l.userData.ring; r.visible = !!aim.hit; if (aim.hit) { r.position.set(aim.hit.x, 0.5, aim.hit.z); r.scale.setScalar(1 + Math.sin(performance.now() / 160) * 0.06); }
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
  const v = S.views[p.id] || (S.views[p.id] = { x: tk.x, z: tk.z, h: tk.h, d: 20 });
  const kp = 1 - Math.exp(-dt * 16), kh = 1 - Math.exp(-dt * 3.4);
  v.x = lerp(v.x, tk.x, kp); v.z = lerp(v.z, tk.z, kp);
  { const df = angDiff(tk.h, v.h), dh = df * kh, mx = (0.9 + Math.abs(df) * 3.4) * dt; v.h += clamp(dh, -mx, mx); }   // calm camera: slow, rate-capped turning   // calm camera: slow, rate-capped turning
  if (high) {
    const fx0 = Math.cos(v.h), fz0 = Math.sin(v.h);
    camera.fov = 60; camera.position.set(v.x - fx0 * 8, 23, v.z - fz0 * 8); camera.lookAt(v.x + fx0 * 14, 0, v.z + fz0 * 14);
    shakeCam(); return;
  }
  const target = camDistance(v.x, v.z, v.h, 20);
  v.d = target < v.d ? target : lerp(v.d, target, 1 - Math.exp(-dt * 3));
  const fx_ = Math.cos(v.h), fz_ = Math.sin(v.h);
  camera.fov = 70; camera.position.set(v.x - fx_ * v.d, 3.0 + 8.4 * (v.d / 20), v.z - fz_ * v.d);
  camera.lookAt(v.x + fx_ * 13, 0.8, v.z + fz_ * 13);
  shakeCam();
}
function shakeCam() { const k = S.shake || 0; if (k > 0.01) camera.position.set(camera.position.x + (Math.random() - 0.5) * k * 0.3, camera.position.y + (Math.random() - 0.5) * k * 0.2, camera.position.z + (Math.random() - 0.5) * k * 0.3); }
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
  ensureScenery('desert', 108, 72); setStyle(null, THEMES[0]);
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
  menuTank = makeTank(color, 'x', (localPlayers()[0] || {}).skin || PROF.skin); menuTank.userData.marker.visible = false; menuTank.userData.ghosts.forEach((g) => (g.visible = false)); menuTank.position.set(54, 0, 36); menuTank.rotation.y = -0.5; menuTankColor = color;
}
function renderMenu(now, dt) {
  if (!menuG.children.length) buildMenuScene();
  if (S.styleKey !== 'menu') { S.styleKey = 'menu'; S.mode = 'menu'; ensureScenery('desert', 108, 72); setStyle(null, THEMES[0]); applyQuality(); sun.target.position.set(54, 0, 36); sun.position.set(114, 110, 86); }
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
function miniOverlays(x, y, k, z, mw, mh, sim, now, p, tk) {
  const R = S.round, C = R.C, mode = R.mode;
  if (mode === 'dust' && sim.st && S.mx) {
    const [edge, step, tn, max] = sim.st, f = S.mx.front * k, nl = (S.mx.front + C) * k;
    hx.fillStyle = 'rgba(255,90,40,.42)';
    if (edge === 0) hx.fillRect(x, y, f, mh); else if (edge === 1) hx.fillRect(x + mw - f, y, f, mh); else if (edge === 2) hx.fillRect(x, y, mw, f); else hx.fillRect(x, y + mh - f, mw, f);
    if (step < max) { hx.strokeStyle = tn < 3 && Math.sin(now / 80) > 0 ? '#ffffff' : '#ffcf2a'; hx.lineWidth = 2 * z; hx.setLineDash([5, 3]); hx.beginPath();
      if (edge === 0) { hx.moveTo(x + nl, y); hx.lineTo(x + nl, y + mh); } else if (edge === 1) { hx.moveTo(x + mw - nl, y); hx.lineTo(x + mw - nl, y + mh); } else if (edge === 2) { hx.moveTo(x, y + nl); hx.lineTo(x + mw, y + nl); } else { hx.moveTo(x, y + mh - nl); hx.lineTo(x + mw, y + mh - nl); }
      hx.stroke(); hx.setLineDash([]); }
  } else if (mode === 'blackout' && sim.bo) {
    for (let i = 0; i < 6; i++) if (sim.bo[0][i] === '0') { hx.fillStyle = 'rgba(0,0,0,.6)'; hx.fillRect(x + (i % 3) * 4 * C * k, y + Math.floor(i / 3) * 4 * C * k, 4 * C * k, 4 * C * k); }
  } else if (mode === 'ice') {
    R.cps.forEach((c, i) => { const cx = x + (c[0] + 0.5) * C * k, cy = y + (c[1] + 0.5) * C * k, done = i < tk.cp, last = i === R.cps.length - 1; hx.fillStyle = done ? 'rgba(125,255,154,.9)' : last ? '#ffd23e' : '#5fe3ff'; hx.strokeStyle = '#fff'; hx.lineWidth = 1.5; hx.beginPath(); hx.arc(cx, cy, 5.5 * z, 0, 6.28); hx.fill(); hx.stroke(); txt(last ? '★' : String(i + 1), cx, cy + 3.5 * z, 9 * z, '#0b1c1a', 'center', 800); });
  } else if (mode === 'foundry' && sim.fd) {
    R.plates.forEach((c, i) => { const cx = x + (c[0] + 0.5) * C * k, cy = y + (c[1] + 0.5) * C * k, on = i === sim.fd[0]; hx.beginPath(); for (let a = 0; a < 6; a++) hx.lineTo(cx + Math.cos(a * 1.0472) * 6 * z, cy + Math.sin(a * 1.0472) * 6 * z); hx.closePath(); hx.fillStyle = on ? '#ffd23e' : 'rgba(255,154,46,.35)'; hx.fill(); if (on) { hx.strokeStyle = '#fff'; hx.lineWidth = 1.5; hx.stroke(); } });
    for (const vt of S.vents) if (ventOn(vt, sim.rt)) { hx.fillStyle = 'rgba(235,235,235,.55)'; hx.beginPath(); hx.arc(x + vt.x * k, y + vt.z * k, 7 * z, 0, 6.28); hx.fill(); }
  } else if (mode === 'relic' && sim.rl) {
    const [rx, rz, car, ping, ex, ez] = sim.rl;
    hx.fillStyle = 'rgba(255,210,62,.85)'; hx.fillRect(x + ex * k - 6 * z, y + ez * k - 6 * z, 12 * z, 12 * z); hx.strokeStyle = '#fff'; hx.lineWidth = 1.5; hx.strokeRect(x + ex * k - 6 * z, y + ez * k - 6 * z, 12 * z, 12 * z);
    const mine_ = car === p.id; if (!car || ping || mine_) { const pu = ping ? 1 + 0.4 * Math.sin(now / 70) : 1; txt('★', x + rx * k, y + rz * k + 5 * z, 15 * z * pu, '#ffd23e', 'center', 800); }
  }
  for (const m of sim.mn || []) if (m[3] === p.id) { hx.fillStyle = '#ff9a3d'; hx.beginPath(); hx.arc(x + m[1] * k, y + m[2] * k, 3 * z, 0, 6.28); hx.fill(); }
  for (const d of sim.dc || []) { hx.fillStyle = d[4] === p.id ? 'rgba(197,139,255,.5)' : (pById(d[4]) || {}).color || '#fff'; hx.strokeStyle = '#fff'; hx.lineWidth = 1.5; hx.beginPath(); hx.arc(x + d[1] * k, y + d[2] * k, 4 * z, 0, 6.28); hx.fill(); hx.stroke(); }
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
  miniOverlays(x, y, k, z, mw, mh, sim, now, p, tk);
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
    if (!(tk.radar > 0) && concealed(pid, t2, now, sim)) continue;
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
  for (let i = 0; i < 3; i++) { const on = i < tk.ammo, bx = x + 76 + i * 28; hx.fillStyle = on ? '#ffd23e' : 'rgba(255,255,255,.16)'; rr(bx, y + 14, 14, 18, 3); hx.fill(); hx.beginPath(); hx.moveTo(bx, y + 14); hx.quadraticCurveTo(bx + 7, y + 1, bx + 14, y + 14); hx.fill(); if (on) { hx.fillStyle = 'rgba(255,255,255,.55)'; hx.fillRect(bx + 3, y + 15, 3, 14); } }
  const pw = POWER_INFO[tk.power], live = S.megaLive && S.megaLive[p.id];
  if (live) { hx.fillStyle = 'rgba(255,176,32,' + (0.25 + 0.25 * Math.sin(performance.now() / 90)) + ')'; rr(x, y, w, h, 10); hx.fill(); txt('MEGA SHELL FLYING', x + 10, y + 46, 12, '#ffb020'); txt('FIRE NOW: detonate!', x + 10, y + 59, 11, '#fff', 'left', 700); }
  else if (pw) { txt(pw[0], x + 10, y + 46, 12, pw[1]); txt(pw[2], x + 10, y + 59, 10.5, '#e6f2ee', 'left', 500); }
  else txt('Standard shells', x + 10, y + 52, 12, '#9fb8b2', 'left', 500);
  if (tk.shield) txt('SHIELD READY', x + w - 10, y + 59, 11, '#5fe3ff', 'right', 800);
  if (tk.radar > 0) txt('RADAR ' + Math.ceil(tk.radar) + 's', x + w - 10, y + 46, 11, '#7dff8a', 'right', 800);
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
function heartPath(cx, cy, sz) { hx.beginPath(); hx.moveTo(cx, cy + sz * 0.9); hx.bezierCurveTo(cx - sz * 1.3, cy - sz * 0.1, cx - sz * 0.6, cy - sz * 1.1, cx, cy - sz * 0.4); hx.bezierCurveTo(cx + sz * 0.6, cy - sz * 1.1, cx + sz * 1.3, cy - sz * 0.1, cx, cy + sz * 0.9); hx.closePath(); }
function drawHearts(x, y, hp, max, sz, inv, now, ammo) {          // shell pips: 3 live shells max
  if (ammo === undefined) return;
  for (let i = 0; i < 3; i++) {
    const cx = x + sz + i * sz * 2.2, on = i < ammo;
    hx.globalAlpha = on ? 1 : 0.35; hx.fillStyle = on ? '#ffd23f' : 'rgba(20,24,24,.75)'; hx.strokeStyle = 'rgba(255,255,255,.7)'; hx.lineWidth = 1.5;
    hx.beginPath(); hx.arc(cx, y, sz * 0.8, 0, 6.28); hx.fill(); hx.stroke();
  }
  hx.globalAlpha = 1;
}
function objectiveFor(p, tk, sim) {
  const R = S.round, m = R.mode;
  if (m === 'ice') { const c = R.cps[Math.min(tk.cp, R.cps.length - 1)], last = tk.cp >= R.cps.length - 1; return { x: (c[0] + 0.5) * R.C, z: (c[1] + 0.5) * R.C, label: last ? 'FINISH' : 'CHECKPOINT ' + (tk.cp + 1), color: '#5fe3ff' }; }
  if (m === 'foundry' && sim.fd) { const c = R.plates[sim.fd[0]]; return { x: (c[0] + 0.5) * R.C, z: (c[1] + 0.5) * R.C, label: 'CONTROL PLATE', color: '#ffd23e' }; }
  if (m === 'relic' && sim.rl) { const [rx, rz, car, , ex, ez] = sim.rl; if (car === p.id) return { x: ex, z: ez, label: 'EXTRACT', color: '#ffd23e' }; if (!car) return { x: rx, z: rz, label: 'GRAB THE RELIC', color: '#ffd23e' }; return null; }
  return null;
}
function drawObjective(rect, p, tk, sim, now) {
  const o = objectiveFor(p, tk, sim); if (!o) return;
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h - 78, d = Math.hypot(o.x - tk.x, o.z - tk.z), ang = Math.atan2(o.z - tk.z, o.x - tk.x) - tk.h;
  hx.save(); hx.translate(cx, cy); hx.rotate(ang);
  hx.fillStyle = o.color; hx.strokeStyle = '#0b1c1a'; hx.lineWidth = 3; hx.beginPath(); hx.moveTo(0, -17); hx.lineTo(13, 10); hx.lineTo(0, 4); hx.lineTo(-13, 10); hx.closePath(); hx.stroke(); hx.fill(); hx.restore();
  txt(o.label + '  ' + Math.round(d) + ' m', cx, cy + 32, 12, o.color, 'center', 800);
}
function drawRain(W, H, now) {
  hx.save(); hx.strokeStyle = 'rgba(170,200,255,.28)'; hx.lineWidth = 1.2; hx.beginPath();
  for (let i = 0; i < 110; i++) { const sx = ((i * 97.13) % 1) * W + (now * 0.02 * ((i % 5) + 1)) % 40, sy = (((i * 61.7 + now * (0.5 + (i % 7) * 0.12)) % (H + 60)) - 30); const px = ((i * 211.3) % W + (now / 40 * (1 + i % 3))) % W; hx.moveTo(px, sy); hx.lineTo(px - 5, sy + 16); }
  hx.stroke(); hx.restore();
}
function mmss(t) { t = Math.max(0, Math.ceil(t)); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); }
function chip(text, x, y, color, icon) {
  hx.font = "700 14px 'Bricolage Grotesque',system-ui,sans-serif"; const w = hx.measureText(text).width + 44;
  hx.fillStyle = 'rgba(10,14,12,.8)'; rr(x - w / 2, y, w, 30, 15); hx.fill(); hx.strokeStyle = color; hx.lineWidth = 2; rr(x - w / 2, y, w, 30, 15); hx.stroke();
  hx.fillStyle = color; hx.beginPath(); hx.arc(x - w / 2 + 17, y + 15, 7, 0, 6.28); hx.fill(); txt(text, x - w / 2 + 31, y + 21, 14, '#fff');
}
function drawHud(views, sim, now, W0, H0) {
  const k = isTouch() && H0 < 560 ? Math.max(0.6, H0 / 560) : 1;          // phones: a smaller HUD so the arena stays visible
  const W = W0 / k, H = H0 / k;
  if (k !== 1) views = views.map((v) => ({ ...v, rect: { x: v.rect.x / k, y: v.rect.y / k, w: v.rect.w / k, h: v.rect.h / k } }));
  const dpr = qIsLow() ? 1 : Math.min(Math.max(devicePixelRatio || 1, 1.5), 2);
  const hw = Math.round(W0 * dpr), hh = Math.round(H0 * dpr);
  if (hud.width !== hw || hud.height !== hh) { hud.width = hw; hud.height = hh; }
  hx.setTransform(hud.width / W, 0, 0, hud.height / H, 0, 0);
  hx.clearRect(0, 0, W, H);
  for (const v of views) {
    if (v.p) {
      const tk = sim.tanks.get(v.p.id);
      if (tk) {
        drawCompass(v.rect, tk); drawMini(v.rect, v.p, tk, sim, now, S.overview[v.p.id] === 3); drawWeapon(v.rect, v.p, tk);
        if (S.lock && S.lock[v.p.id] !== undefined && tk.alive) drawHeart(v.rect, v.p, S.lock[v.p.id], now);
        if (tk.alive) { drawHearts(v.rect.x + 14, v.rect.y + v.rect.h - 90, 1, 1, 9, 0, now, tk.ammo); drawObjective(v.rect, v.p, tk, sim, now); }
        const ht = S.hurtT && S.hurtT[v.p.id]; if (ht && now - ht < 450) { const a = 0.5 * (1 - (now - ht) / 450), g = hx.createRadialGradient(v.rect.x + v.rect.w / 2, v.rect.y + v.rect.h / 2, Math.min(v.rect.w, v.rect.h) * 0.25, v.rect.x + v.rect.w / 2, v.rect.y + v.rect.h / 2, Math.max(v.rect.w, v.rect.h) * 0.7); g.addColorStop(0, 'rgba(255,0,0,0)'); g.addColorStop(1, `rgba(255,20,30,${a})`); hx.fillStyle = g; hx.fillRect(v.rect.x, v.rect.y, v.rect.w, v.rect.h); }
        if (S.mode === 'dust' && sim.st && tk.alive) { const [edge, step] = sim.st, lim = step * S.round.C, inside = edge === 0 ? tk.x < lim : edge === 1 ? tk.x > S.round.W - lim : edge === 2 ? tk.z < lim : tk.z > S.round.H - lim; if (inside && step > 0) { hx.fillStyle = `rgba(255,100,30,${0.18 + 0.1 * Math.sin(now / 120)})`; hx.fillRect(v.rect.x, v.rect.y, v.rect.w, v.rect.h); txt('IN THE STORM! RUN FOR THE CLEAR ZONE', v.rect.x + v.rect.w / 2, v.rect.y + v.rect.h * 0.3, clamp(v.rect.w / 28, 14, 26), '#fff', 'center', 800); } }
        
        { const key = v.p.ctl === 'kb2' ? '.' : 'E', md = S.overview[v.p.id] || 0; if (v.p.ctl !== 'pad' && !isTouch()) txt(['whole maze', 'low view', 'big map', 'high view'][md] ? `${key}  next: ` + ['whole maze', 'low view', 'big map', 'high view'][md] : '', v.rect.x + 14, v.rect.y + v.rect.h - 56, 13, 'rgba(255,255,255,.92)', 'left', 600); }
        hx.fillStyle = v.p.color; rr(v.rect.x + 12, v.rect.y + v.rect.h - 44, Math.min(220, 40 + v.p.name.length * 11), 30, 15); hx.fill();
        txt(v.p.name, v.rect.x + 26, v.rect.y + v.rect.h - 23, 16, '#fff');
        if (!tk.alive && sim.ph === 'play') {
          hx.fillStyle = 'rgba(0,0,0,.35)'; hx.fillRect(v.rect.x, v.rect.y, v.rect.w, v.rect.h);
          txt(tk.respT > 0 ? 'RESPAWN IN ' + Math.ceil(tk.respT) : 'DESTROYED', v.rect.x + v.rect.w / 2, v.rect.y + v.rect.h / 2, clamp(v.rect.w / 12, 22, 48), '#fff', 'center', 800);
        }
      }
    }
    hx.strokeStyle = v.p ? v.p.color : '#fff'; hx.lineWidth = views.length > 1 ? 4 : 0; hx.strokeRect(v.rect.x + 2, v.rect.y + 2, v.rect.w - 4, v.rect.h - 4);
  }
  if (S.code && S.rtt) { const ms = Math.round(S.rtt), col = ms < 60 ? '#7dff8a' : ms < 130 ? '#ffd23e' : '#ff5a4d'; hx.fillStyle = col; hx.beginPath(); hx.arc(W - 70, H - 18, 4, 0, 6.28); hx.fill(); txt(ms + ' ms', W - 62, H - 13, 12, 'rgba(255,255,255,.85)', 'left', 700); }
  for (const lp of localPlayers()) { const dw = (S.pw || []).find((q) => q[0] === lp.id); if (!dw) continue; const fr = Math.min(1, dw[3] / 3), bw = 240, bx = W / 2 - bw / 2, by = H - 130; hx.fillStyle = 'rgba(21,23,13,.88)'; hx.fillRect(bx - 4, by - 26, bw + 8, 46); hx.strokeStyle = '#6d6a4a'; hx.lineWidth = 2; hx.strokeRect(bx - 4, by - 26, bw + 8, 46); txt('PORTAL CHARGING  ' + Math.max(0, 3 - dw[3]).toFixed(1) + 's', W / 2, by - 8, 14, '#efe3bd', 'center', 700); hx.fillStyle = '#15170d'; hx.fillRect(bx, by, bw, 10); hx.fillStyle = '#e0a82e'; hx.fillRect(bx, by, bw * fr, 10); }
  const ps = S.players, pw = 136, total = ps.length * (pw + 8) - 8, sx = W / 2 - total / 2, sy = 46;
  ps.forEach((p, i) => {
    const x = sx + i * (pw + 8);
    hx.fillStyle = 'rgba(10,16,10,.82)'; rr(x, sy, pw, 38, 19); hx.fill();
    hx.strokeStyle = p.color; hx.lineWidth = 3; rr(x, sy, pw, 38, 19); hx.stroke();
    hx.fillStyle = p.color; hx.beginPath(); hx.arc(x + 20, sy + 19, 9, 0, 6.28); hx.fill();
    txt(p.name.slice(0, 8), x + 36, sy + 25, 14, '#fff', 'left', 700);
    txt(String(p.score), x + pw - 14, sy + 27, 21, '#ffd23e', 'right', 800);
  });
  const mi = MODE_INFO[S.mode] || MODE_INFO.classic;
  txt(`${mi.name.toUpperCase()}  ·  FIRST TO ${S.target || S.goal} ${mi.unit}`, W / 2, sy + 56, 12, 'rgba(255,255,255,.85)', 'center', 700);
  { let cy_ = sy + 66; const R = S.round, md = R.mod && R.mod.label;
    if (md) { chip(md, W / 2, cy_, '#ffb020'); cy_ += 36; }
    if (sim.ph === 'play') {
      if (S.mode === 'dust' && sim.st) chip(sim.st[1] < sim.st[3] ? `STORM IN ${mmss(sim.st[2])}` : 'FINAL ZONE', W / 2, cy_, sim.st[2] < 3 && sim.st[1] < sim.st[3] ? '#ff4d3a' : '#ffcf2a');
      else if (S.mode === 'blackout' && sim.bo) chip(`POWER SHIFT ${mmss(sim.bo[2])}`, W / 2, cy_, sim.bo[1] >= 0 ? '#ff4d3a' : '#8fb0ff');
      else if (S.mode === 'phase' && sim.gp) chip(`PHASE SHIFT ${mmss(sim.gp[1])}`, W / 2, cy_, sim.gp[1] < 3 ? '#ff3df0' : '#2cf0ff');
      else if (S.mode === 'foundry' && sim.fd) { const o = pById(sim.fd[1]); chip(sim.fd[3] ? 'CONTESTED!' : o ? `${o.name.slice(0, 10)} ${Math.round(sim.fd[2] * 100)}%` : 'HOLD THE PLATE ALONE', W / 2, cy_, sim.fd[3] ? '#ff3b3b' : o ? o.color : '#ffd23e'); }
      else if (S.mode === 'relic' && sim.rl) { const o = pById(sim.rl[2]); chip(o ? `${o.name.slice(0, 10)} HAS THE RELIC` : 'RELIC IS FREE!', W / 2, cy_, '#ffd23e'); }
      else if (S.mode === 'ice') { const me = localPlayers()[0], t = me && sim.tanks.get(me.id); if (t) chip(`CHECKPOINT ${Math.min(t.cp, S.round.cps.length)}/${S.round.cps.length}`, W / 2, cy_, '#5fe3ff'); }
      else if (S.mode === 'arcade') chip('DIRECT HIT 1  ·  BANK SHOT 2', W / 2, cy_, '#ffd23e');
      else if (S.mode === 'toy') chip('STRIPED WALLS BREAK IN 2 HITS', W / 2, cy_, '#ff7a6a');
    }
  }
  if (S.mode === 'blackout') drawRain(W, H, now);
  if (now < (S.sirenT || 0) || (S.mx && S.mx.warn && S.mode === 'dust')) { const a = 0.12 + 0.12 * Math.sin(now / 90); hx.strokeStyle = `rgba(255,40,30,${a * 3})`; hx.lineWidth = 14; hx.strokeRect(7, 7, W - 14, H - 14); txt('STORM FRONT INCOMING', W / 2, H * 0.2, 24, '#ff6a4d', 'center', 800); }
  S.feed = (S.feed || []).filter((f) => now - f.t < 6000);
  S.feed.forEach((f, i) => { const y = 150 + i * 20, a = clamp(1 - (now - f.t - 4500) / 1500, 0, 1); hx.globalAlpha = a; const bt = f.a ? f.a + (f.bank ? '  ⟲  ' : '  ➜  ') + f.b : f.b + ' wrecked itself'; txt(bt, W - 14, y, 13, f.bank ? '#ffd23e' : '#ffffff', 'right', 700); hx.globalAlpha = 1; });
  if (S.bankPop && now - S.bankPop.t < 1500) { const b = S.bankPop, k = (now - b.t) / 1500, sc = 1 + 0.5 * Math.exp(-k * 9); hx.save(); hx.translate(W / 2, H * 0.3); hx.scale(sc, sc); hx.globalAlpha = clamp(2 - k * 2, 0, 1); txt(b.n + '×', 0, 0, 74, b.n === 2 ? '#ffd23e' : '#ffffff', 'center', 800); txt(b.n === 2 ? 'BANK SHOT!' : 'DIRECT HIT', 0, 34, 24, b.color, 'center', 800); hx.restore(); }
  let big = '', small = '';
  if (sim.ph === 'count') drawIntro(W, H, sim, now);
  else if (sim.ph === 'play' && now < S.goUntil) big = 'GO!';
  else if (sim.ph === 'between' || sim.ph === 'over') { big = S.msg; small = sim.ph === 'between' ? 'Next maze coming up…' : S.isHost ? '' : 'Waiting for the host…'; }
  if (big) {
    if (big.length > 3) { const sz = clamp(W / 18, 26, 52); hx.font = '800 ' + sz + 'px system-ui,sans-serif'; const bw = hx.measureText(big).width + 70; hx.fillStyle = 'rgba(10,16,10,.72)'; rr(W / 2 - bw / 2, H / 2 - 20 - sz * 0.95, bw, sz * 1.5 + (small ? 40 : 14), 16); hx.fill(); hx.strokeStyle = '#ffd23e'; hx.lineWidth = 3; hx.stroke(); }
    hx.save(); hx.shadowColor = 'rgba(0,0,0,.6)'; hx.shadowBlur = 12;
    txt(big, W / 2, H / 2 - 20, big.length > 3 ? clamp(W / 18, 26, 52) : clamp(W / 14, 36, 84), '#fff', 'center', 800); hx.restore();
    if (small) txt(small, W / 2, H / 2 + 20, 20, '#e6f2ee', 'center', 500);
  }
}


function wrapText(t, maxW) {
  const words = String(t).split(' '), lines = []; let cur = '';
  for (const w of words) { const test = cur ? cur + ' ' + w : w; if (hx.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; } else cur = test; }
  if (cur) lines.push(cur); return lines;
}
function drawIntro(W, H, sim, now) {           // 4-second briefing card before every round
  const mi = MODE_INFO[S.mode] || MODE_INFO.classic, touch = isTouch(), cw = Math.min(W - 24, 560), pad = 22;
  const small = H < 520, first = (mi.how.match(/^[^.]*\.[^.]*\./) || [mi.how])[0];
  const goal = S.mode === 'ice' ? 'Cross every checkpoint in order and reach the finish first.' : small ? first : mi.how;
  const win = S.mode === 'classic' || S.mode === 'dust' || S.mode === 'blackout' || S.mode === 'toy' || S.mode === 'phase' ? `Be the last tank alive. First to ${S.target} round wins takes the match.` : S.rand ? `Score once to win the round. First to ${S.target} round wins takes the match.` : `First to ${S.target} ${mi.unit.toLowerCase()} wins the match.`;
  const portalTip = !!(S.round && S.round.portals && S.round.portals.length);
  const ctl = touch ? 'Left stick: drive   ·   Fire button: shoot   ·   Tap ⚡ for your power-up' : 'W A S D: drive   ·   SPACE: fire   ·   Pick up crates for power-ups';
  hx.save(); hx.font = '500 15px system-ui,sans-serif';
  const gl = wrapText(goal, cw - pad * 2), wl = wrapText(win, cw - pad * 2), ch = pad * 2 + 54 + gl.length * 20 + 14 + wl.length * 22 + 14 + 24 + 70;
  const fit = Math.min(1, (H - 16) / ch), x = W / 2 - cw / 2, y = Math.max(small ? 8 : 70, H / 2 - ch / 2 - 10), k = clamp((4.5 - sim.pt) * 5, 0, 1), e = 1 - Math.pow(1 - k, 3);
  hx.globalAlpha = e; hx.translate(W / 2, y); hx.scale(fit, fit); hx.translate(-W / 2, -y + (1 - e) * 24);
  hx.fillStyle = 'rgba(8,14,12,.86)'; rr(x, y, cw, ch, 20); hx.fill(); hx.strokeStyle = '#ffd23e'; hx.lineWidth = 3; hx.stroke();
  hx.fillStyle = '#ffd23e'; hx.fillRect(x + pad, y + pad + 44, 64, 3);
  txt((S.rand ? 'RANDOM ROUND  ·  ' : '') + mi.icon + '  ' + mi.name.toUpperCase(), x + pad, y + pad + 34, clamp(cw / 15, 22, 36), '#fff', 'left', 800);
  let cy = y + pad + 74; hx.font = '500 15px system-ui,sans-serif'; hx.fillStyle = '#d6e6e0'; hx.textAlign = 'left';
  gl.forEach((l) => { hx.fillText(l, x + pad, cy); cy += 20; }); cy += 12;
  txt('HOW TO WIN', x + pad, cy, 12, '#ffd23e', 'left', 800); cy += 20; hx.font = '700 16px system-ui,sans-serif'; hx.fillStyle = '#fff'; hx.textAlign = 'left';
  wl.forEach((l) => { hx.fillText(l, x + pad, cy); cy += 22; }); cy += 10;
  hx.font = '500 13px system-ui,sans-serif'; hx.fillStyle = '#9ec2b8'; hx.fillText(ctl, x + pad, cy); cy += 22; if (portalTip && H >= 520) { hx.fillStyle = '#ffd23e'; hx.fillText('Portals: load for 3 s, stay on one for 3 s to teleport. Shells fly past them', x + pad, cy); cy += 22; }
  if (S.round && S.round.mod && S.round.mod.label) { hx.font = '800 13px system-ui,sans-serif'; hx.fillStyle = '#ffb347'; hx.fillText('THIS ROUND: ' + S.round.mod.label, x + pad, cy); }
  hx.textAlign = 'right'; hx.font = '800 56px system-ui,sans-serif'; hx.fillStyle = '#ffd23e'; hx.shadowColor = 'rgba(0,0,0,.6)'; hx.shadowBlur = 10;
  hx.fillText(String(Math.max(1, Math.ceil(sim.pt))), x + cw - pad, y + ch - 16);
  hx.restore();
}
/* =================================== frame =================================== */
let lastT = performance.now(), trailT = 0, lastCount = 0, lastPh = '';
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  updateFx(dt); fadeMarks(dt); if (S.round) ambientMotes(dt, S.round.W, S.round.H); S.fovPunch = (S.fovPunch || 0) * Math.exp(-dt * 7); S.shake = (S.shake || 0) * Math.exp(-dt * 6);
  if ($('ui').classList.contains('off') === false || !S.round) { renderMenu(now, dt); return; }
  if (S.styleKey === 'menu') { S.mode = S.round.mode; S.styleKey = S.round.mode; setStyle(S.round.mode, S.classicTheme); applyQuality(); const { W: rw, H: rh } = S.round; sun.target.position.set(rw / 2, 0, rh / 2); sun.position.set(rw / 2 + 70, 140, rh / 2 + 60); }   // a menu frame can slip in between the round message and the UI closing
  fpsAcc += dt; if (++fpsN >= 60) { if (fpsAcc / fpsN > 0.032 && CFG.quality === 'auto' && !qLow) { if (qScale > 0.7) qScale = Math.max(0.65, qScale - 0.15); else qLow = true; applyQuality(); } fpsAcc = fpsN = 0; }
  menuG.visible = false; world.visible = true; if (menuTank) menuTank.visible = false; for (const m of tankMeshes.values()) m.visible = true;
  const sim = sample(now); if (!sim) return;
  { let n = 0; for (const t of sim.tanks.values()) if (t.alive) n++; S.aliveN = n; }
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
    if (!m || m.userData.color !== meta.color || m.userData.name !== meta.name || m.userData.skin !== meta.skin || m.userData.theme !== S.mode) { if (m) scene.remove(m); m = makeTank(meta.color, meta.name, meta.skin, S.mode); tankMeshes.set(pid, m); m.userData.px = tk.x; m.userData.pz = tk.z; }
    const u = m.userData;
    const mvx = tk.x - u.px, mvz = tk.z - u.pz; u.px = tk.x; u.pz = tk.z;
    const fwd = Math.abs(mvx) + Math.abs(mvz) > 6 ? 0 : mvx * Math.cos(tk.h) + mvz * Math.sin(tk.h);
    if (tk.alive) for (const t of u.treads) t.offset.x -= fwd * 0.14;
    if (locals.some((p) => p.id === pid) && tk.alive) maxSpeed = Math.max(maxSpeed, Math.abs(fwd) / Math.max(dt, 0.001) / 10);
    setWreck(m, !tk.alive);
    if (tk.alive) {
      u.dustT -= dt;
      u.markT = (u.markT || 0) - dt;
      if (Math.abs(fwd) > 0.03 && u.markT <= 0) { u.markT = 0.12; for (const zz of [-1.3, 1.3]) treadMark(lx(m, -0.6, zz), lz(m, -0.6, zz), tk.h); }
      if (Math.abs(fwd) > 0.03 && u.dustT <= 0) { u.dustT = 0.045; for (const zz of [-1.3, 1.3]) addFx({ x: lx(m, -2.0, zz), y: 0.5, z: lz(m, -2.0, zz), vx: (Math.random() - 0.5) * 2, vy: 0.9, vz: (Math.random() - 0.5) * 2, life: 0.7, size: 0.9, grow: 2.6, color: '#e8c98c', op: 0.42, drag: 1.5 }); }
      u.exT -= dt;
      if (u.exT <= 0) { u.exT = 0.16 - Math.min(0.08, Math.abs(fwd) * 0.4); for (const zz of [-0.6, 0.6]) addFx({ x: lx(m, -1.9, zz), y: 3.1, z: lz(m, -1.9, zz), vx: -Math.cos(tk.h) * 1.2, vy: 1.8, vz: -Math.sin(tk.h) * 1.2, life: 0.9, size: 0.45, grow: 1.7, color: '#3a3a3a', op: 0.45, drag: 0.8 }); }
    }
    m.position.set(tk.x, 0, tk.z); m.rotation.y = -tk.h; u.sh.visible = tk.alive && !!tk.shield;
    if (S.mode === 'blackout' && !u.cone) { const cone = new THREE.Mesh(new THREE.ConeGeometry(2.8, 10, 14, 1, true), new THREE.MeshBasicMaterial({ color: '#fff0b8', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); cone.rotation.z = Math.PI / 2; cone.position.set(7.2, 1.2, 0); const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#fff0b8', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); gl.scale.set(5, 5, 1); gl.position.set(2.6, 1.2, 0); const lg = new THREE.Group(); lg.add(cone, gl); m.add(lg); u.cone = lg; }
    if (u.cone) u.cone.visible = S.mode === 'blackout' && tk.alive;
    m.visible = !(tk.alive && tk.inv && !tk.shield && Math.sin(now / 45) > 0.25);
    if (S.round.ice && tk.alive && Math.abs(fwd) > 0.05 && Math.random() < 0.5) { const ci = S.round.ice[Math.min(7, Math.floor(tk.z / 9)) * 12 + Math.min(11, Math.floor(tk.x / 9))]; addFx({ x: lx(m, -2, (Math.random() - 0.5) * 2.6), y: 0.4, z: lz(m, -2, (Math.random() - 0.5) * 2.6), vy: 1.2, life: 0.5, size: 0.6, grow: 1.4, color: ci ? '#bff4ff' : '#ffffff', op: 0.6, drag: 1.5, add: !!ci }); }
    u.recoil = Math.max(0, u.recoil - dt * 6); u.barrel.position.x = 0.8 - u.recoil * 0.45;
    u.flashT -= dt; u.flash.visible = u.flashT > 0;
    if (!tk.alive && Math.abs(tk.x) < 500) { u.smokeT -= dt; if (u.smokeT <= 0) { u.smokeT = 0.18; addFx({ x: tk.x, y: 1.8, z: tk.z, vy: 3, life: 1.6, size: 1.2, grow: 4, color: '#303030', op: 0.5, drag: 0.5 }); } }
  }
  for (const [pid, m] of tankMeshes) if (!sim.tanks.has(pid)) { scene.remove(m); tankMeshes.delete(pid); }
  engineUpdate(maxSpeed);
  updateModeWorld(sim, now, dt, locals);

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
    if (tk && tk.alive && sim.ph !== 'between' && sim.ph !== 'over') { const ls = S.snaps[S.snaps.length - 1], le = !tk.pred && ls && ls.tm.get(p.id), ax_ = le ? le[1] : tk.x, az_ = le ? le[2] : tk.z, ah_ = le ? le[3] : tk.h; S.aim[p.id] = predictPath(ax_, az_, ah_, p.id, sim); const ah2 = S.aim[p.id].hit, hT = ah2 && sim.tanks.get(ah2.pid); if (hT && !(tk.radar > 0) && concealed(ah2.pid, hT, now, sim)) S.aim[p.id].hit = null; updateAimLine(l, S.aim[p.id]); }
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
    if ((S.fovPunch || 0) > 0.01) camera.fov -= S.fovPunch * 1.2;
    camera.updateProjectionMatrix();
    const vtk = v.p && tk, radar = vtk && vtk.radar > 0; v.tags = [];
    camera.updateMatrixWorld(true); const pv_ = new THREE.Vector3();
    for (const [pid, m] of tankMeshes) {
      const mk = m.userData.marker, tkk = sim.tanks.get(pid), self = v.p && pid === v.p.id, hide = !!(tkk && !radar && !self && concealed(pid, tkk, now, sim));
      mk.visible = !m.userData.wreck && !hide && (ov || !self); mk.scale.set(ov ? 9 : high ? 7.5 : 5.6, ov ? 6.2 : high ? 5.2 : 3.85, 1); mk.position.y = ov ? 8.5 : high ? 8 : 7.2;
      for (const gm of m.userData.ghosts) gm.visible = !m.userData.wreck && !hide && !self;
      if (tkk && tkk.alive && !self && !hide && mk.visible) { pv_.set(tkk.x, 5.4, tkk.z).project(camera); if (pv_.z < 1 && Math.abs(pv_.x) < 1.05) v.tags.push({ x: r.x + (pv_.x * 0.5 + 0.5) * r.w, y: r.y + (-pv_.y * 0.5 + 0.5) * r.h - (ov ? 26 : high ? 40 : 30), hp: tkk.hp, max: tkk.maxhp, inv: tkk.inv }); }
    }
    for (const [pid, l] of aimLines) { const show = !!(v.p && pid === v.p.id && S.aim[pid]); l.visible = show; l.userData.ring.visible = show && !!S.aim[pid].hit; }
    renderer.setViewport(r.x, H - r.y - r.h, r.w, r.h); renderer.setScissor(r.x, H - r.y - r.h, r.w, r.h);
    renderer.render(scene, camera);
  }
  renderer.setScissorTest(false);
  drawHud(views, sim, now, W, H);
}
requestAnimationFrame(frame);
