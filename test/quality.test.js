// When does the big screen draw less? Run with: node test/quality.test.js
import assert from 'node:assert/strict';
import { Quality, guess } from '../public/js/quality.js';

// Plays `seconds` of frames. `cost` is how long drawing takes in ms for a
// share of the pixels, `gap` the time between frames in seconds.
function run(q, seconds, cost, gap = (ms) => Math.max(1 / 60, ms / 1000)) {
  for (let t = 0; t < seconds;) {
    const ms = cost(q.share, q.lite), g = gap(ms);
    q.watch(g);
    if (q.asking) q.answer(ms);
    t += g;
  }
  return q;
}

const tests = {
  'a fast computer keeps everything'() {
    const q = run(new Quality(), 60, () => 5);
    assert.deepEqual([q.share, q.lite], [1, false]);
  },
  'a screen that only shows 30 or 40 frames keeps everything'() {
    for (const hz of [24, 30, 40]) {
      const q = run(new Quality(), 60, () => 5, () => 1 / hz);
      assert.deepEqual([q.share, q.lite], [1, false], `${hz} Hz`);
    }
  },
  'a slow graphics card gets fewer pixels until it is smooth'() {
    const q = run(new Quality(), 60, (share) => 4 + 30 * share);
    assert.ok(q.share < 0.5 && q.share >= 0.2, `share ${q.share}`);
    assert.ok(4 + 30 * q.share < 21.5);
  },
  'a slow processor gets its pixels back and fewer things to draw'() {
    const q = run(new Quality(), 60, (_, lite) => (lite ? 20 : 32));
    assert.deepEqual([q.share, q.lite], [1, true]);
  },
  'one long hitch changes nothing'() {
    const q = new Quality();
    for (let i = 0; i < 40; i++) { run(q, 1, () => 5); q.watch(0.9); }
    assert.equal(q.share, 1);
  },
  'a 4K screen is not drawn in full'() {
    const q = new Quality(), r = q.ratio(3840, 2160, 1);
    assert.ok(3840 * 2160 * r * r <= 2.1e6 + 1);
    assert.equal(q.ratio(1280, 720, 1), 1);
    assert.equal(q.ratio(1280, 720, 3), 1.5);
  },
  'televisions, phones and tiny computers start light'() {
    assert.ok(guess({ agent: 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K) AppleWebKit' }).lite);
    assert.ok(guess({ agent: 'Mozilla/5.0 (Web0S; Linux/SmartTV)' }).lite);
    assert.ok(guess({ touch: true, width: 390, height: 844 }).lite);
    assert.ok(guess({ cores: 2, memory: 4 }).lite);
    assert.ok(!guess({ agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', cores: 8, memory: 8 }).lite);
  },
};
for (const [name, test] of Object.entries(tests)) { test(); console.log('ok', name); }
console.log(`${Object.keys(tests).length} quality tests passed`);
