import test from 'node:test';
import assert from 'node:assert/strict';
import { RINGS, craters, ground, path, track, zones } from '../public/js/games/land.js';

test('the ring course can be flown', () => {
  assert.equal(path.length, RINGS);
  path.forEach((a, i) => {
    const b = path[(i + 1) % RINGS], flat = Math.hypot(b.x - a.x, b.z - a.z);
    assert.ok(flat > 90 && flat < 230, `ring ${i} is ${flat.toFixed(0)} from the next`);
    assert.ok(Math.atan2(Math.abs(b.y - a.y), flat) < 0.45, `climb after ring ${i} is too steep`);
    assert.ok(a.y < 180, `ring ${i} is above the flying ceiling`);
    for (let k = 0; k <= 20; k++) {
      const p = a.clone().lerp(b, k / 20);
      assert.ok(p.y - ground(p.x, p.z) > 6, `the ground blocks the way after ring ${i}`);
    }
  });
});

test('there are battle zones on dry land, with craters', () => {
  assert.ok(zones.length >= 3, `only ${zones.length} zones`);
  assert.ok(craters.length > 60, `only ${craters.length} craters`);
  const c = craters[0];
  assert.ok(ground(c.x, c.z) < ground(c.x + c.r, c.z), 'craters dip in the middle');
  assert.equal(track.closed, true);
});
