import { PhoneNet } from './link.js';
import { DirectLink, randomId } from './net.js';
import { Parallax } from './parallax.js';
import { eulerToQuat, mul } from './pose.js';
import { GEAR } from './gear-list.js';

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const store = (kind, k, v) => {
  try { return v === undefined ? kind.getItem(k) : kind.setItem(k, v); } catch { return null; }
};

const id = store(sessionStorage, 'flick-id') || randomId();
store(sessionStorage, 'flick-id', id);
let code = (query.get('r') ?? '').toUpperCase();
let net = null, place = -1, screenHere = true, stage = null;
let met = false; // has this phone reached the big screen yet?

// ------------------------------------------------------------------- views

const PLAY = {
  blade: { pad: 'Swing', text: 'Grip it like a sword. Swing through the balls, hold still to block bolts.' },
  range: { pad: 'Shoot', text: 'Tap anywhere to shoot. Flick the phone up to reload.' },
  rings: { pad: 'Boost', text: 'Tilt to steer, tip up to climb, hold anywhere to boost. Your guns fire by themselves.' },
};
const DRAG = {
  blade: 'Drag to swing the blade.',
  range: 'Drag to aim. Tap to shoot.',
  rings: 'Drag to steer. Hold to boost.',
};

const TOYS = { blade: 'jester', range: 'duck', rings: 'plane' };
const parallax = new Parallax();

function show(view, game = '') {
  document.body.dataset.view = view;
  document.body.dataset.game = game;
  const art = game ? `art/${game}-1.webp` : 'art/fair-tall.webp';
  if ($('backdrop').getAttribute('src') !== art) $('backdrop').src = art;
  parallax.on = view !== 'play'; // leave the phone free to send motion
}
function message(title, text, button = null, action = null) {
  $('messageTitle').textContent = title;
  $('messageText').textContent = text;
  $('messageButton').hidden = !button;
  $('messageButton').textContent = button ?? '';
  $('messageButton').onclick = action;
  show('message');
}

function render() {
  if (!net) return show('start');
  if (!net.open) {
    return message(met ? 'Reconnecting' : 'Joining', net.missing
      ? 'Looking for the game. Check that it is open on the big screen.'
      : net.tries > 2 ? 'Still trying. Check that the game is open on the big screen, and that this phone is on the same Wi-Fi.'
        : 'This usually takes a few seconds.');
  }
  if (!screenHere) return message('Big screen is offline', 'Reload the game on the big screen and you will be back in.');
  if (place > 0) { $('place').textContent = place; return show('line'); }
  if (place < 0 || !stage) return message('Getting ready', 'Look at the big screen.');
  const { s, game } = stage;
  if (s === 'menu') return show('menu');
  if (s === 'aim') {
    $('aimText').textContent = sensing
      ? 'Hold your phone like a TV remote, top edge towards the big screen. Then tap anywhere.'
      : 'Motion is off, so you will drag on this screen to aim. Tap anywhere to begin.';
    drawGear(game, stage.gear);
    return show('aim', game);
  }
  if (s === 'play') {
    $('padText').textContent = PLAY[game].pad;
    $('playText').textContent = sensing ? PLAY[game].text : DRAG[game];
    return show('play', game);
  }
  if (s === 'paused') return show('paused', game);
  if (s === 'result') {
    $('resultScore').textContent = stage.score.toLocaleString('en');
    $('resultText').textContent = stage.place === 0 ? 'New top score!'
      : stage.place > 0 ? `You are number ${stage.place + 1} on the board` : 'Your score';
    $('again').hidden = $('other').hidden = !!stage.waiting;
    $('resultToy').src = `art/toy-${TOYS[game]}.webp`;
    return show('result');
  }
}

function drawGear(game, chosen) {
  const { word, items } = GEAR[game];
  if (drawGear.game === game) {
    [...$('gearList').children].forEach((b, i) => b.setAttribute('aria-pressed', items[i].id === chosen));
    return;
  }
  drawGear.game = game;
  $('gearTitle').textContent = `Pick your ${word}`;
  $('gearList').replaceChildren(...items.map((g) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-pressed', g.id === chosen);
    const img = new Image(96, 96);
    img.src = `gear/${g.id}.webp`;
    img.alt = '';
    b.append(img, g.name);
    b.onclick = () => act({ a: 'gear', id: g.id });
    return b;
  }));
}

// ------------------------------------------------------------ motion sensor

let sensing = false;
let quat = [0, 0, 0, 1];
let fresh = false;

const RAD = Math.PI / 180;
function onOrientation(e) {
  if (e.alpha === null || e.beta === null || e.gamma === null) return;
  const b = e.beta * RAD, g = e.gamma * RAD;
  parallax.tilt([-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)]);
  if (!sensing) { sensing = true; render(); }
  quat = eulerToQuat(e.alpha, e.beta, e.gamma);
  fresh = true;
}

async function askForMotion() {
  if (typeof DeviceOrientationEvent === 'undefined') return 'missing';
  let answer = 'granted';
  if (DeviceOrientationEvent.requestPermission) {
    try { answer = await DeviceOrientationEvent.requestPermission(); } catch { answer = 'denied'; }
  }
  if (answer === 'granted') addEventListener('deviceorientation', onOrientation);
  return answer;
}

// Android shares motion without asking, so the start screen can tilt already.
if (typeof DeviceOrientationEvent !== 'undefined' && !DeviceOrientationEvent.requestPermission) {
  addEventListener('deviceorientation', onOrientation);
}

// Without a sensor, dragging moves a virtual phone instead.
const drag = { x: 0, y: 0, px: 0, py: 0 };
const about = (axis, a) => [0, 1, 2].map((i) => (i === axis ? Math.sin(a / 2) : 0)).concat(Math.cos(a / 2));
function dragTo(e) {
  if (sensing) return;
  const span = Math.min(innerWidth, innerHeight);
  drag.x = Math.max(-1.2, Math.min(1.2, drag.x + ((e.clientX - drag.px) / span) * 1.4));
  drag.y = Math.max(-1.2, Math.min(1.2, drag.y - ((e.clientY - drag.py) / span) * 1.4));
  drag.px = e.clientX; drag.py = e.clientY;
  quat = stage?.game === 'rings'
    ? mul(about(0, drag.y), about(1, drag.x))
    : mul(about(2, -drag.x), about(0, drag.y));
  fresh = true;
}

// ------------------------------------------------------------------ sending

// Counting from the clock keeps numbers rising even if this page is reloaded.
let seq = Math.floor(Date.now() / 10), presses = 0, held = false, lastSent = 0;
const direct = new DirectLink({ signal: (d) => act({ a: 'rtc', ...d }), onData: () => {} });

function act(d) { net?.send({ t: 'act', d }); }

function sendMotion() {
  if (!net?.open || place !== 0) return;
  const now = performance.now();
  if (!fresh && now - lastSent < 90) return; // keep a slow heartbeat when still
  fresh = false;
  lastSent = now;
  const s = `["i",${seq++},${quat.map((v) => v.toFixed(4)).join()},${presses},${held ? 1 : 0}]`;
  if (direct.ready) direct.send(s);
  else net.sendLatest(s);
}
setInterval(sendMotion, 15);

// ------------------------------------------------------------------ joining

let wake = null;
async function keepAwake() {
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* not allowed */ }
}
document.addEventListener('visibilitychange', () => {
  if (!net) return;
  if (document.visibilityState === 'visible') keepAwake();
  else if (stage?.s === 'play') act({ a: 'pause' });
});

function onMessage(m) {
  if (m.t === 'joined') {
    screenHere = m.screen;
    // Unpack the menu pictures now, so the menu doesn't stutter as it opens.
    for (const img of document.querySelectorAll('.menu img')) img.decode?.().catch(() => {});
  } else if (m.t === 'screen') {
    screenHere = m.on;
    if (!m.on) direct.close();
    else if (place === 0) direct.offer();
  } else if (m.t === 'place') {
    const was = place;
    place = m.place;
    if (place === 0 && was !== 0) {
      if (was > 0) navigator.vibrate?.([120, 80, 120]);
      direct.offer();
    }
    if (place !== 0) { direct.close(); stage = null; }
  } else if (m.t === 'from') {
    const d = m.d;
    if (d.v) return navigator.vibrate?.(d.v);
    if (d.rtc) return direct.receive(d.rtc);
    if (d.s) {
      if (d.s === 'play' && stage?.s === 'aim') drag.x = drag.y = 0;
      stage = d;
    }
  } else if (m.t === 'noroom') {
    leave();
    code = '';
    return message(met ? 'That game has closed' : 'Game not found', 'Scan the code on the big screen again, or type it in.',
      'Type the code', () => {
        $('codeField').hidden = false;
        $('code').value = '';
        show('start');
      });
  } else if (m.t === 'full') {
    leave();
    return message('The line is full', 'Wait a few minutes, then scan the code again.');
  }
  render();
}

function leave() {
  net?.stop();
  net = null;
  place = -1;
  stage = null;
  direct.close();
  wake?.release?.();
}

let toldBlocked = false;
$('codeField').hidden = !!code;
$('name').value = store(localStorage, 'flick-name') ?? '';

$('startForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!code) {
    const typed = $('code').value.trim().toUpperCase();
    if (typed.length !== 4) {
      $('startNote').textContent = 'Type the four characters shown on the big screen.';
      return $('code').focus();
    }
    code = typed;
  }
  $('startButton').disabled = true;
  document.activeElement?.blur();
  // Ask for motion first: iPhones only allow it directly from a tap.
  const answer = await askForMotion();
  $('startButton').disabled = false;
  if (answer === 'denied' && !toldBlocked) {
    toldBlocked = true;
    $('startNote').textContent = 'Motion is blocked. To swing your phone, close this tab, scan again and choose Allow. Or tap Start to play by dragging.';
    return;
  }
  store(localStorage, 'flick-name', $('name').value.trim());
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
    .then(() => screen.orientation?.lock?.('portrait')).catch(() => {});
  keepAwake();
  met = false;
  net = new PhoneNet({
    force: query.get('transport'),
    hello: () => ({ t: 'join', code, id, name: $('name').value }),
    onMessage,
    onStatus: (up) => {
      if (up) met = true;
      else { place = -1; direct.close(); }
      render();
    },
  });
  render();
});

// ----------------------------------------------------------------- controls

for (const b of document.querySelectorAll('.game')) {
  b.addEventListener('click', () => act({ a: 'pick', game: b.dataset.game }));
}
$('aim').addEventListener('click', (e) => { if (!e.target.closest('.gear')) act({ a: 'aimed' }); });
$('recenter').addEventListener('click', () => { drag.x = drag.y = 0; act({ a: 'recenter' }); });
$('pause').addEventListener('click', () => act({ a: 'pause' }));
$('resume').addEventListener('click', () => act({ a: 'resume' }));
$('quit').addEventListener('click', () => act({ a: 'menu' }));
$('again').addEventListener('click', () => act({ a: 'again' }));
$('other').addEventListener('click', () => act({ a: 'menu' }));
$('leave').addEventListener('click', () => {
  net.send({ t: 'leave' });
  leave();
  message('Thanks for playing', 'Hand over to the next person, or scan the code to play again.',
    'Join again', () => { show('start'); });
});

const pressed = new Set();
$('play').addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  e.preventDefault();
  pressed.add(e.pointerId);
  presses++;
  held = true;
  fresh = true;
  drag.px = e.clientX; drag.py = e.clientY;
  $('pad').classList.add('down');
  if (stage?.game === 'range') navigator.vibrate?.(12);
  sendMotion();
});
$('play').addEventListener('pointermove', (e) => { if (pressed.has(e.pointerId)) dragTo(e); });
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, (e) => {
    pressed.delete(e.pointerId);
    if (pressed.size) return;
    held = false;
    fresh = true;
    $('pad').classList.remove('down');
  });
}
addEventListener('contextmenu', (e) => e.preventDefault());

render();
