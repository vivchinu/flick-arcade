import test from 'node:test';
import assert from 'node:assert/strict';
import { Pose, eulerToQuat, heading, rotate } from '../public/js/pose.js';

const near = (a, b, eps = 0.02) => assert.ok(Math.abs(a - b) < eps, `${a} is not close to ${b}`);
const DEG = Math.PI / 180;
let seq = 0;
const feed = (pose, a, b, g, presses = 0) => {
  pose.accept(['i', ++seq, ...eulerToQuat(a, b, g), presses, 0]);
  for (let i = 0; i < 60; i++) pose.update(1 / 60);
};

test('sensor angles follow the W3C axes', () => {
  // Flat, turned 90 degrees left: the top edge points west.
  const [x, y, z] = rotate(eulerToQuat(90, 0, 0), [0, 1, 0]);
  near(x, -1); near(y, 0); near(z, 0);
  // Upright: the top edge points at the sky.
  near(rotate(eulerToQuat(0, 90, 0), [0, 1, 0])[2], 1);
});

test('heading holds steady while the phone tips from flat to upright', () => {
  for (const alpha of [0, 77, 200, 340]) {
    const flat = heading(eulerToQuat(alpha, 0, 0));
    for (const beta of [-40, 20, 45, 70, 89]) {
      const d = heading(eulerToQuat(alpha, beta, 0)) - flat;
      near(Math.atan2(Math.sin(d), Math.cos(d)), 0);
    }
  }
});

test('recentering makes any starting direction the middle of the screen', () => {
  for (const alpha of [0, 45, 190, 300]) {
    const pose = new Pose();
    feed(pose, alpha, 20, 0);
    pose.recenter();
    near(pose.yaw, 0); near(pose.pitch, 0); near(pose.roll, 0);
    near(pose.tilt, 20 * DEG);
    feed(pose, alpha - 15, 20, 0); // turn right
    near(pose.yaw, 15 * DEG);
    feed(pose, alpha, 32, 0); // tip up
    near(pose.pitch, 12 * DEG);
    feed(pose, alpha, 20, 25); // right side down
    assert.ok(pose.roll > 15 * DEG, `roll was ${pose.roll / DEG}`);
  }
});

test('pointing up aims the blade up', () => {
  const pose = new Pose();
  feed(pose, 120, 0, 0);
  pose.recenter();
  near(pose.dir[2], -1);
  feed(pose, 120, 89, 0);
  near(pose.dir[1], 1);
});

test('aiming past the edge drags the centre along', () => {
  const pose = new Pose();
  feed(pose, 0, 0, 0);
  pose.recenter();
  pose.accept(['i', ++seq, ...eulerToQuat(-60, 0, 0), 0, 0]);
  for (let i = 0; i < 200; i++) { pose.update(1 / 60); pose.keepWithin(0.38, 0.24); }
  near(pose.yaw, 0.38);
  pose.accept(['i', ++seq, ...eulerToQuat(-60 + 0.38 / DEG, 0, 0), 0, 0]);
  for (let i = 0; i < 200; i++) { pose.update(1 / 60); pose.keepWithin(0.38, 0.24); }
  near(pose.yaw, 0);
});

test('late samples are dropped and every tap counts once', () => {
  const pose = new Pose();
  const q = [0, 0, 0, 1];
  assert.equal(pose.accept(['i', 5000, ...q, 0, 0]), true);
  assert.equal(pose.accept(['i', 5002, ...q, 2, 1]), true);
  assert.equal(pose.accept(['i', 5001, ...q, 1, 1]), false);
  assert.equal(pose.accept(['i', 5003, ...q, 2, 0]), true);
  assert.equal(pose.takePresses(), 2);
  assert.equal(pose.takePresses(), 0);
  assert.equal(pose.accept(['i', 5004, NaN, 0, 0, 1, 0, 0]), false);
  assert.equal(pose.accept(['i', 5004, 0, 0, 0, 0, 0, 0]), false);
});
