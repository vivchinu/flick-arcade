// The big screen: lobby, menus, HUD, and running whichever game was picked.
import * as THREE from 'three';
import { ScreenNet } from './link.js';
import { DirectLink } from './net.js';
import { Parallax } from './parallax.js';
import { Pose } from './pose.js';
import { Sound } from './sound.js';
import { Lobby } from './lobby.js';
import { disposeScene, hollow } from './kit.js';
import { quality, remember } from './quality.js';
import { load as loadGear, make as makeGear, studio } from './gear.js';
import { GEAR, pickGear } from './gear-list.js';
import Blade from './games/blade.js';
import Range from './games/range.js';
import Rings from './games/rings.js';
import { prepare as prepareFront } from './games/front.js';

const GAMES = {
  blade: { name: 'Blade', Game: Blade, aim: 'Hold it by the bottom, like a sword handle, with the top edge towards the screen. Then tap your phone.' },
  range: { name: 'Range', Game: Range, aim: 'Hold it like a TV remote, pointing at the middle of the screen. Then tap your phone.' },
  rings: { name: 'Rings', Game: Rings, aim: 'Hold it however feels comfortable. That becomes level flight. Then tap your phone.' },
};
const LOST_AFTER = 1800; // ms without motion before the game pauses itself

const $ = (id) => document.getElementById(id);
const pose = new Pose();
const sound = new Sound();

// --------------------------------------------------------------------- HUD

const point = new THREE.Vector3();
let captionTimer = 0;
const hud = {
  pop(text, at, camera, kind) {
    point.copy(at).project(camera);
    const s = document.createElement('span');
    s.className = kind;
    s.textContent = text;
    s.style.left = `${Math.max(8, Math.min(92, (point.x + 1) * 50))}%`;
    s.style.top = `${Math.max(14, Math.min(86, (1 - point.y) * 50))}%`;
    setTimeout(() => s.remove(), 850);
    $('pops').append(s);
  },
  caption(text) {
    $('caption').textContent = text;
    $('caption').classList.add('on');
    clearTimeout(captionTimer);
    captionTimer = setTimeout(() => $('caption').classList.remove('on'), 3200);
  },
  flash() {
    document.body.classList.remove('hurt');
    void document.body.offsetWidth; // restart the animation
    document.body.classList.add('hurt');
  },
  gauge(text, v, cuts = 0) {
    const now = `${text}|${v.toFixed(2)}|${cuts}`;
    if (now === this.gauged) return;
    this.gauged = now;
    $('gauge').hidden = false;
    if ($('gaugeText').textContent !== text) $('gaugeText').textContent = text;
    $('gaugeBar').style.setProperty('--v', v.toFixed(2));
    $('gaugeBar').style.setProperty('--n', cuts || 1);
    $('gaugeBar').classList.toggle('cut', cuts > 0);
  },
  cross(on, x = 0, y = 0) {
    $('cross').toggleAttribute('hidden', !on);
    $('cross').style.transform = `translate(${x * 50}vw, ${-y * 50}vh)`;
  },
  arrow(angle) {
    $('arrow').toggleAttribute('hidden', angle === null);
    if (angle !== null) $('arrow').style.transform = `rotate(${-angle}rad) translateX(32vh)`;
  },
  clear() {
    $('gauge').hidden = true;
    this.gauged = null;
    this.cross(false);
    this.arrow(null);
    $('caption').classList.remove('on');
    $('pops').replaceChildren();
  },
};

// ------------------------------------------------------------------ states

let state = 'loading', stateAt = 0;
let player = null, waiting = [], scores = { blade: [], range: [], rings: [] };
let gear = {}; // what this player chose, per game
let gameId = null, game = null, clock = 0, counting = 0, paused = null, lastPlace = -1;

const toPhone = (d) => net.send({ t: 'to', d });
const buzz = (v) => toPhone({ v });

function stageForPhone() {
  if (state === 'play') return { s: paused ? 'paused' : 'play', game: gameId };
  if (state === 'result') return { s: 'result', game: gameId, score: game.tally.score, place: lastPlace, waiting: waiting.length };
  if (state === 'aim') return { s: 'aim', game: gameId, gear: pickGear(gameId, gear[gameId]).id };
  return { s: 'menu', game: gameId };
}

function go(next) {
  state = next;
  stateAt = performance.now();
  document.body.dataset.state = next;
  if (next !== 'play') hud.clear();
  if (next !== 'play' && next !== 'result') closeGame();
  lobby.live = next !== 'lobby';
  parallax.on = next === 'lobby' || next === 'menu';
  parallax.up = null; // back to drifting until the phone in hand says otherwise
  quality.rest(next === 'play' ? 2.5 : 1.5);
  resize();
  if (next === 'aim') {
    $('aimText').textContent = GAMES[gameId].aim;
    showGear();
    warmUp(gameId).catch(() => {}); // usually done long ago
    fetchGear(gameId);
  } else {
    lobby.hold(null);
  }
  if (player) toPhone(stageForPhone());
}

function closeGame() {
  sound.loop(null);
  sound.music(null);
  setPaused(null);
  counting = 0;
  $('count').hidden = true;
  if (!game) return;
  disposeScene(game.scene);
  game = null;
}

async function showGear() {
  const id = gameId, chosen = gear[id];
  $('gearName').textContent = pickGear(id, chosen).name;
  const made = await makeGear(id, chosen).catch(() => null);
  if (state === 'aim' && gameId === id && gear[id] === chosen) lobby.hold(made, id);
}

async function startGame() {
  const { Game } = GAMES[gameId];
  let made;
  try {
    [made] = await Promise.all([makeGear(gameId, gear[gameId]), Game.prepare?.(), warmUp(gameId).catch(() => {})]);
  } catch {
    $('aimText').textContent = 'That one did not load. Check the connection, then tap your phone again.';
    return;
  }
  if (state !== 'aim') return; // they changed their mind while it loaded
  closeGame();
  pose.recenter();
  pose.takePresses();
  pose.steady = gameId === 'range' ? 9 : gameId === 'rings' ? 10 : 22;
  game = new Game({ sound, hud, buzz, gear: made });
  game.resize(innerWidth / innerHeight);
  clock = Game.seconds;
  counting = 3.6;
  shown.clear();
  sound.music(gameId);
  go('play');
}

function finishGame() {
  sound.play('end');
  sound.music(null);
  sound.loop(null);
  buzz([80, 60, 80, 60, 200]);
  lastPlace = -1;
  net.send({ t: 'score', game: gameId, score: game.tally.score });
  $('resultText').textContent = `${player.name}, you scored`;
  $('resultScore').textContent = game.tally.score.toLocaleString('en');
  go('result');
  drawResultBoard();
}

function setPaused(why) {
  if (paused === why) return;
  paused = why;
  $('stop').hidden = !why;
  if (!why) return;
  sound.setLoop(0);
  $('stopTitle').textContent = why === 'lost' ? 'Lost your phone' : 'Paused';
  $('stopText').textContent = why === 'lost'
    ? 'Wake it up and open the controller page to carry on.' : 'Keep playing or quit from your phone.';
}

function pause(why) {
  if (state !== 'play' || paused) return;
  sound.music(null);
  setPaused(why);
  toPhone(stageForPhone());
}

function resume() {
  if (state !== 'play' || !paused) return;
  setPaused(null);
  pose.recenter();
  pose.takePresses();
  counting = 3;
  sound.music(gameId);
  toPhone(stageForPhone());
}

// --------------------------------------------------------- drawing the text

function list(items, highlight = -1) {
  return items.map((s, i) => {
    const li = document.createElement('li');
    li.classList.toggle('you', i === highlight);
    for (const text of [s.name, s.score.toLocaleString('en')]) {
      const span = document.createElement('span');
      span.textContent = text;
      li.append(span);
    }
    return li;
  });
}

function drawBoards() {
  for (const id of Object.keys(GAMES)) {
    const top = scores[id].slice(0, 3);
    const empty = document.createElement('li');
    empty.textContent = 'No scores yet';
    document.querySelector(`#posters .${id} ol`).replaceChildren(...(top.length ? list(top) : [empty]));
  }
}

const drawResultBoard = () => $('resultBoard').replaceChildren(...list(scores[gameId] ?? [], lastPlace));

function drawCode({ url, qr, code }) {
  lobbyCode = { qr, code, address: url.split('?')[0].replace(/^https:\/\/(?!\d)/, '') };
  if (!player) lobby.showCode(lobbyCode);
  const c = $('queueCode'), g = c.getContext('2d');
  c.width = c.height = (qr.size + 8) * 8;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#3b2363';
  for (let i = 0; i < qr.bits.length; i++) {
    if (qr.bits[i] === '1') g.fillRect((4 + (i % qr.size)) * 8, (4 + Math.floor(i / qr.size)) * 8, 8, 8);
  }
}

function drawQueue() {
  $('queue').hidden = !player;
  $('queueText').textContent = waiting.length
    ? `Next: ${waiting.slice(0, 2).join(', ')}${waiting.length > 2 ? ` and ${waiting.length - 2} more` : ''}`
    : 'Scan to play next';
}

// ----------------------------------------------------------------- network

let session = JSON.parse(sessionStorage.getItem('flick-room') ?? 'null');
let lobbyCode;
let direct = null;

function motion(sample) {
  const first = pose.lastAt === -Infinity;
  // Compass angles are arbitrary, so assume a new player is facing the screen.
  if (pose.accept(sample) && first) pose.recenter();
}

function onAct(d) {
  stateAt = performance.now(); // someone is there
  switch (d.a) {
    case 'rtc': return direct?.receive(d);
    case 'pick':
      if (state !== 'menu' || !Object.hasOwn(GAMES, d.game)) return;
      gameId = d.game;
      sound.play('select');
      return go('aim');
    case 'gear':
      if (state !== 'aim' || !GEAR[gameId].items.some((g) => g.id === d.id)) return;
      gear[gameId] = d.id;
      sound.play('select');
      showGear();
      return toPhone(stageForPhone());
    case 'aimed': if (state === 'aim') startGame(); return;
    case 'again': if (state === 'result' && !waiting.length) { sound.play('select'); go('aim'); } return;
    case 'menu': if (['aim', 'play', 'result'].includes(state)) go('menu'); return;
    case 'recenter': pose.recenter(); return hud.caption('Recentred');
    case 'pause': return pause('asked');
    case 'resume': return resume();
  }
}

function showName() {
  lobby.showPlayer(player.name);
  $('menuText').textContent = `${player.name}, choose on your phone.`;
}

function onLine(m) {
  const before = player;
  player = m.player;
  waiting = m.waiting;
  drawQueue();
  if (!player) {
    direct?.close();
    lobby.showCode(lobbyCode);
    return go('lobby');
  }
  if (before?.tag !== player.tag) {
    // A new person has the controls.
    pose.reset();
    direct?.close();
    direct = new DirectLink({ signal: (rtc) => toPhone({ rtc }), onData: (s) => motion(JSON.parse(s)) });
    showName();
    sound.play('join');
    gameId = null;
    gear = {};
    return go('menu');
  }
  if (before.name !== player.name) showName(); // came back under another name
  if (!player.here) return pause('lost');
  if (!before.here) pose.reset(); // same phone, reloaded page
  toPhone(stageForPhone());
}

function onMessage(m) {
  if (Array.isArray(m)) return motion(m);
  switch (m.t) {
    case 'hosted':
      session = { code: m.code, token: m.token };
      sessionStorage.setItem('flick-room', JSON.stringify(session));
      scores = m.scores;
      drawBoards();
      drawCode({ ...m });
      if (state === 'loading') go('lobby');
      return;
    case 'link': return drawCode({ ...m, code: session.code });
    case 'line': return onLine(m);
    case 'act': return onAct(m.d);
    case 'scores': scores = m.scores; return drawBoards();
    case 'placed':
      if (state !== 'result' || m.game !== gameId) return;
      lastPlace = m.place;
      drawResultBoard();
      return toPhone(stageForPhone());
    case 'replaced':
      net.stop();
      $('offline').hidden = false;
      $('offline').querySelector('h1').textContent = 'Opened in another tab';
      $('offline').querySelector('p').textContent = 'This room moved to a newer tab. Reload this page to bring it back.';
  }
}

// ------------------------------------------------------------- frame by frame

function giveUp(title, text) {
  $('offline').hidden = false;
  $('offline').querySelector('h1').textContent = title;
  $('offline').querySelector('p').textContent = text;
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: !quality.lite, powerPreference: 'high-performance' });
} catch (e) {
  giveUp('No 3D graphics here', 'This browser could not start them. Try Chrome or Edge, or turn on hardware acceleration in its settings.');
  throw e;
}
renderer.shadowMap.enabled = !quality.lite;
const gl = renderer.getContext();
const card = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
if (!quality.lite && /NVIDIA|GeForce|RTX|GTX|Radeon (RX|Pro)|Apple M\d/i.test(card)) quality.pixels = 3.7e6;
let lobby;
const shown = new Map();

function setText(id, value) {
  if (shown.get(id) === value) return;
  shown.set(id, value);
  $(id).textContent = value;
}

let drawnAt = '';
function resize() {
  const [w, h] = [innerWidth || 1, innerHeight || 1];
  const ratio = quality.ratio(w, h, devicePixelRatio, state === 'play' ? 0 : 0.5);
  if (drawnAt !== `${w} ${h} ${ratio}`) { // a new size means new memory on the graphics card
    drawnAt = `${w} ${h} ${ratio}`;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
  }
  lobby.resize(w / h);
  game?.resize(w / h);
}

function countdown(dt) {
  const before = Math.ceil(counting);
  counting -= dt;
  const now = Math.ceil(counting);
  if (now !== before && now > 0 && now < 4) sound.play('count');
  if (counting <= 0) { sound.play('go'); buzz(120); }
  $('count').hidden = counting <= 0;
  setText('count', String(Math.min(3, Math.max(1, now))));
}

function takeTurns(now) {
  if (!player || !waiting.length) return $('resultNext').textContent = 'Play again or pick another game on your phone.';
  const idle = (now - stateAt) / 1000;
  const limit = state === 'result' ? 12 : paused ? 25 : state === 'play' ? Infinity : 30;
  const left = Math.ceil(limit - idle);
  $('resultNext').textContent = `${waiting[0]} is up in ${Math.max(0, left)}. You go to the back of the line.`;
  if (left <= 0) { stateAt = now; net.send({ t: 'next' }); }
}

// Straight up, as seen from the phone in the player's hand.
const up = ([x, y, z, w]) => [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)];

const onePixel = new Uint8Array(4);
let last = performance.now(), stumbles = 0;
function frame(now) {
  requestAnimationFrame(frame); // first, so one bad frame can't stop the show
  if (now - last < 9.5) return; // 120 Hz screens: every second frame is smooth enough
  const real = (now - last) / 1000;
  last = now;
  try {
    draw(now, real);
    stumbles = 0;
  } catch (e) {
    if (!stumbles++) console.error(e);
    if (stumbles > 30 && state === 'play') { stumbles = 0; go(player ? 'menu' : 'lobby'); }
  }
}

function draw(now, real) {
  const dt = Math.min(0.05, Math.max(0.001, real));
  const began = performance.now();
  if (!warming && document.visibilityState === 'visible') quality.watch(real);
  pose.update(dt);

  if (state === 'play') {
    if (!paused && counting <= 0 && performance.now() - pose.lastAt > LOST_AFTER) { stateAt = now; pause('lost'); }
    if (!paused) {
      if (counting > 0) countdown(dt);
      const live = counting <= 0;
      if (live) clock -= dt;
      game.frame(dt, pose, live);
      const seconds = Math.max(0, Math.ceil(clock));
      if (seconds <= 5 && seconds > 0 && String(seconds) !== shown.get('clock')) sound.play('count');
      setText('clock', String(seconds));
      $('clock').classList.toggle('low', seconds <= 10);
      setText('score', game.tally.score.toLocaleString('en'));
      setText('streak', game.tally.streak > 1 ? `${game.tally.streak} in a row${game.tally.times > 1 ? `, x${game.tally.times}` : ''}` : '');
    }
    renderer.render(game.scene, game.camera);
    if (clock <= 0) finishGame();
  } else {
    lobby.frame(dt, pose);
    if (state === 'menu' && pose.lastAt > -Infinity) parallax.tilt(up(pose.quat));
    renderer.render(lobby.scene, lobby.camera);
  }
  if (quality.asking && !warming) {
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, onePixel); // waits until the picture is done
    if (quality.answer(performance.now() - began)) { remember(); resize(); }
  }
  if (now - (takeTurns.at ?? 0) > 250) { takeTurns.at = now; takeTurns(now); }
}

// The graphics card ran out of memory or was reset. Start again with less to
// draw: the room keeps its code and the phones find their own way back.
$('view').addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  quality.lite = true;
  quality.lower();
  remember();
  const recent = JSON.parse(sessionStorage.getItem('flick-crashes') ?? '[]').filter((t) => Date.now() - t < 120_000);
  sessionStorage.setItem('flick-crashes', JSON.stringify([...recent, Date.now()]));
  if (recent.length < 3) return location.reload();
  giveUp('The graphics stopped', 'Close other tabs and programs, then reload this page.');
});

// ------------------------------------------------------------------- start

$('sound').addEventListener('click', () => {
  sound.start();
  document.documentElement.requestFullscreen?.().catch(() => {});
  $('sound').hidden = true;
});
addEventListener('keydown', (e) => {
  sound.start();
  if (e.key === 'f') document.documentElement.requestFullscreen?.().catch(() => {});
});
addEventListener('resize', () => resize());
navigator.wakeLock?.request('screen').catch(() => {});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {});
});

await Promise.all(['100px "Modak"', '600 20px "Baloo 2"', '800 20px "Baloo 2"'].map((f) => document.fonts.load(f))).catch(() => {});
studio(renderer);
lobby = new Lobby();
const parallax = new Parallax({ unit: () => parseFloat(getComputedStyle(document.documentElement).fontSize) / 12 });
resize();
const net = new ScreenNet({
  hello: () => ({ t: 'host', ...session }),
  onMessage,
  onStatus: (up) => { $('offline').hidden = up; },
});
requestAnimationFrame(frame);

// The other swords, guns or planes, once somebody is choosing one.
async function fetchGear(id) {
  for (const { id: item } of GEAR[id].items) {
    if (state !== 'aim' || gameId !== id) return;
    await loadGear(id, item).catch(() => {});
  }
}

// Getting a game's shaders ready can take seconds on a laptop, so it happens
// while people are in the lobby. Some drivers only finish the job when a shader
// is first drawn, so one tiny frame is drawn too; the lobby covers it at once.
// Its materials are kept, because a shader is forgotten once nothing uses it.
const warmed = {}, keptShaders = [];
let warming = 0;
function warmUp(id) {
  warmed[id] ??= rehearse(id).catch((e) => { warmed[id] = null; throw e; });
  return warmed[id];
}
async function rehearse(id) {
  const quietMoment = async () => { while (state === 'play') await new Promise((r) => setTimeout(r, 1000)); };
  await quietMoment();
  await GAMES[id].Game.prepare?.();
  const quiet = new Proxy({}, { get: () => () => {} });
  const gear = await makeGear(id, GEAR[id].items[0].id);
  const g = new GAMES[id].Game({ sound: quiet, hud: quiet, buzz: () => {}, gear });
  warming++;
  try {
    g.resize(16 / 9);
    g.rehearse?.();
    await renderer.compileAsync(g.scene, g.camera);
    await quietMoment();
    g.frame(0.016, new Pose(), false);
    renderer.setViewport(0, 0, 32, 18);
    renderer.render(g.scene, g.camera);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    keptShaders.push(...hollow(g.scene));
  } finally {
    warming--;
    quality.rest();
  }
  arcade.warm = (arcade.warm ?? 0) + 1;
}

// Get the games ready while people are still scanning. A small device only gets
// the one that's picked, when it's picked, because all three fill its memory.
(async () => {
  await prepareFront();
  if (quality.lite) return;
  for (const id of Object.keys(GAMES)) await warmUp(id).catch(() => {});
})();

// Handy in the browser console, and used by the automated play-through.
globalThis.arcade = { pose, hud, renderer, get state() { return state; }, get game() { return game; },
  get clock() { return clock; }, get direct() { return !!direct?.ready; }, get session() { return session; },
  get paused() { return paused; }, quality };
