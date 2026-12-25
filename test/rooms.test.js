import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { Rooms, cleanName } from '../rooms.js';
import { Rooms as Core } from '../public/js/rooms.js';

const make = () => new Rooms({ phoneGrace: 30, screenGrace: 60, joinInfo: (code) => ({ url: `x/${code}` }) });
function client(rooms, first) {
  const got = [];
  const conn = rooms.connect({ host: 'x', closed: false, sendRaw: (s) => got.push(JSON.parse(s)), close() { conn.closed = true; } });
  const c = { conn, got, say: (m) => rooms.receive(conn, JSON.stringify(m)),
    last: (t) => got.findLast((m) => m.t === t), drop: () => rooms.disconnect(conn) };
  if (first) c.say(first);
  return c;
}
const id = (n) => `phone-${n}`.padEnd(20, '0');
const phone = (rooms, code, n) => client(rooms, { t: 'join', code, id: id(n), name: n });

test('a scanned phone gets the controls and the next one waits', () => {
  const rooms = make();
  const screen = client(rooms, { t: 'host' });
  const { code } = screen.last('hosted');
  const a = phone(rooms, code, 'Asha'), b = phone(rooms, code.toLowerCase(), 'Ben');
  assert.equal(a.last('place').place, 0);
  assert.equal(b.last('place').place, 1);
  assert.deepEqual(screen.last('line').waiting, ['Ben']);
  a.say({ t: 'act', d: { a: 'pick', game: 'blade' } });
  assert.equal(screen.last('act').d.game, 'blade');
});

test('only the phone in control can move or act', () => {
  const rooms = make();
  const screen = client(rooms, { t: 'host' });
  const { code } = screen.last('hosted');
  const a = phone(rooms, code, 'A'), b = phone(rooms, code, 'B');
  const before = screen.got.length;
  rooms.receive(b.conn, '["i",1,0,0,0,1,0,0]');
  b.say({ t: 'act', d: { a: 'menu' } });
  b.say({ t: 'score', game: 'blade', score: 999999 });
  assert.equal(screen.got.length, before);
  rooms.receive(a.conn, '["i",1,0,0,0,1,0,0]');
  assert.equal(screen.got.length, before + 1);
});

test('turns rotate, and leaving hands over at once', () => {
  const rooms = make();
  const screen = client(rooms, { t: 'host' });
  const { code } = screen.last('hosted');
  const a = phone(rooms, code, 'A'), b = phone(rooms, code, 'B');
  screen.say({ t: 'next' });
  assert.equal(screen.last('line').player.name, 'B');
  assert.equal(a.last('place').place, 1);
  b.say({ t: 'leave' });
  assert.equal(screen.last('line').player.name, 'A');
  screen.say({ t: 'next' }); // nobody else: keeps the controls
  assert.equal(screen.last('line').player.name, 'A');
});

test('a phone that drops keeps its place briefly, then loses it', async () => {
  const rooms = make();
  const screen = client(rooms, { t: 'host' });
  const { code } = screen.last('hosted');
  const a = phone(rooms, code, 'A');
  const { tag } = screen.last('line').player;
  a.drop();
  assert.equal(screen.last('line').player.here, false);
  const back = phone(rooms, code, 'A');
  assert.deepEqual(screen.last('line').player, { tag, name: 'A', here: true });
  await wait(60);
  assert.equal(screen.last('line').player.name, 'A');
  back.drop();
  await wait(60);
  assert.equal(screen.last('line').player, null);
});

test('a reloaded big screen keeps its room; a stranger cannot take it', async () => {
  const rooms = make();
  const screen = client(rooms, { t: 'host' });
  const { code, token } = screen.last('hosted');
  const a = phone(rooms, code, 'A');
  const thief = client(rooms, { t: 'host', code, token: 'guess' });
  assert.notEqual(thief.last('hosted').code, code);
  screen.drop();
  assert.equal(a.last('screen').on, false);
  const again = client(rooms, { t: 'host', code, token });
  assert.equal(again.last('hosted').code, code);
  assert.equal(again.last('line').player.name, 'A');
  await wait(90);
  assert.equal(phone(rooms, code, 'B').last('noroom'), undefined);
  again.drop();
  await wait(90);
  assert.ok(phone(rooms, code, 'C').last('noroom'));
});

test('scores are ranked, trimmed to five and reported back', () => {
  const rooms = make();
  const screen = client(rooms, { t: 'host' });
  phone(rooms, screen.last('hosted').code, 'A');
  for (const score of [50, 10, 90, 30, 70]) screen.say({ t: 'score', game: 'range', score });
  assert.deepEqual(screen.last('scores').scores.range.map((s) => s.score), [90, 70, 50, 30, 10]);
  screen.say({ t: 'score', game: 'range', score: 60 });
  assert.equal(screen.last('placed').place, 2);
  assert.equal(screen.last('scores').scores.range.length, 5);
  screen.say({ t: 'score', game: 'range', score: 5 });
  assert.equal(screen.last('placed').place, -1);
  screen.say({ t: 'score', game: '__proto__', score: 5 });
  screen.say({ t: 'score', game: 'blade', score: 'lots' });
  assert.deepEqual(screen.last('scores').scores.blade, []);
});

test('bad input is ignored and names are tidied', () => {
  const rooms = make();
  const c = client(rooms);
  for (const raw of ['', '{', 'null', '7', '"x"', '["i"', '{"t":"join"}']) rooms.receive(c.conn, raw);
  assert.equal(cleanName('  <b>Zoë  Smith</b> the great'), 'bZoë Smithb');
  assert.equal(cleanName('रवि'), 'रवि');
  assert.equal(cleanName(''), 'Player');
});

test('a big screen that runs its own room keeps its code and past scores', () => {
  let kept = null;
  const rooms = new Core({ keepCode: true, saved: { blade: [{ name: 'A', score: 9 }], rings: 'junk' }, onScores: (s) => { kept = s; } });
  const screen = client(rooms, { t: 'host', code: 'WJTZ', token: 'mine' });
  assert.equal(screen.last('hosted').code, 'WJTZ');
  assert.equal(screen.last('hosted').token, 'mine');
  assert.deepEqual(screen.last('hosted').scores, { blade: [{ name: 'A', score: 9 }], range: [], rings: [] });
  phone(rooms, 'WJTZ', 'B');
  screen.say({ t: 'score', game: 'blade', score: 12 });
  assert.deepEqual(kept.blade.map((s) => s.name), ['B', 'A']);
});
