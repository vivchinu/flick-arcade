// Rings: tilt the phone to fly over the front line, through the rings, while
// the plane's guns fire by themselves at whatever is in front.
import * as THREE from 'three';
import { COLOR, Tally, Trail, clamp, ease, fuse, glow, rand } from '../kit.js';
import { make } from '../gear.js';
import { Front } from './front.js';
import { RINGS, ground, path, track } from './land.js';

const RADIUS = 13;
const RANGE = 250; // how far the guns reach
const UP = new THREE.Vector3(0, 1, 0);

let enemyPaint = null; // one red paint job, kept between games

export default class Rings {
  static seconds = 75;
  tally = new Tally();

  constructor({ sound, hud, buzz, gear }) {
    Object.assign(this, { sound, hud, buzz, gear });
    const scene = (this.scene = new THREE.Scene());
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.5, 1300); // the haze hides everything past 1250
    this.front = new Front(scene, { sound });
    this.#buildPlane();

    const stripes = (x, y) => (Math.floor((Math.atan2(y, x) / Math.PI + 1) * 9) % 2 ? 0xffffff : 0x8c8c8c);
    this.hoop = fuse([[new THREE.TorusGeometry(RADIUS, 1.15, 10, 54), stripes]]);
    this.rings = path.map((p, i) => {
      const m = new THREE.Mesh(this.hoop, new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: false }));
      m.position.copy(p);
      const next = path[(i + 1) % RINGS], prev = path[(i + RINGS - 1) % RINGS];
      m.lookAt(p.clone().add(next).sub(prev));
      m.forward = new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion);
      scene.add(m);
      return m;
    });
    this.halo = glow(COLOR.sun, RADIUS * 3.6, 0.2);
    scene.add(this.halo);
    this.trails = [-1, 1].map(() => new Trail(scene, 0xfff1d8, 26, 0.3));

    this.at = 0;
    // A level run-in to the first ring, long enough to last the countdown.
    this.pos = path[0].clone();
    const step = this.rings[0].forward.clone().setY(0).normalize().multiplyScalar(-20);
    for (let i = 0; i < 17; i++) {
      this.pos.add(step);
      this.pos.y = Math.max(this.pos.y, ground(this.pos.x, this.pos.z) + 24);
    }
    this.head = Math.atan2(this.rings[0].forward.x, this.rings[0].forward.z);
    this.climb = 0;
    this.bank = 0;
    this.speed = 58;
    this.fuel = 1;
    this.shake = 0;
    this.time = 0;
    this.eye = null;
    this.hinted = 0;
    this.nextShot = 0;
    this.enemies = [];
    this.#callEnemies();
    sound.loop('engine');
    hud.gauge('Hold to boost', 1);
  }

  #buildPlane() {
    this.plane = new THREE.Group(); // nose along +Z
    this.plane.add(this.gear.root);
    this.burner = glow(COLOR.sun, 3.6, 0);
    this.burner.position.z = -4.4;
    this.muzzles = [-1, 1].map((side) => {
      const m = glow(0xffd070, 2.6, 0);
      m.position.set(side * 1.1, 0.3, 3.4);
      this.plane.add(m);
      return m;
    });
    this.plane.add(this.burner);
    this.scene.add(this.plane);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(4, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x17123b, transparent: true, opacity: 0.3, depthWrite: false }));
    this.scene.add(this.shadow);
  }

  // Red raiders that weave along the course ahead of the player.
  async #callEnemies() {
    for (let k = 0; k < 3; k++) {
      const made = await make('rings', 'rustborn').catch(() => null);
      if (!made) return;
      made.root.traverse((o) => {
        if (!o.isMesh) return;
        if (!enemyPaint) { enemyPaint = o.material.clone(); enemyPaint.color.set(0xff6a55); }
        o.material = enemyPaint;
      });
      const e = { root: made.root, update: made.update, position: made.root.position, r: 6, full: 9, points: 75,
        kind: 'enemy', phase: k * 2.1, v: new THREE.Vector3(), down: 0, ring: 0 };
      e.root.scale.setScalar(1.15);
      this.#launch(e, 1.6 + k * 1.5);
      this.enemies.push(e);
      this.scene.add(e.root);
    }
  }

  #launch(e, ahead) {
    e.t = (this.at + ahead) / RINGS;
    e.hp = e.full;
    e.down = 0;
    e.root.visible = true;
  }

  #flyEnemies(dt, forward) {
    for (const e of this.enemies) {
      e.update(dt);
      if (e.down > 0) {
        // Shot: spin down trailing smoke until it hits something.
        e.down -= dt;
        e.v.y -= 26 * dt;
        e.position.addScaledVector(e.v, dt);
        e.root.rotateZ(dt * 5);
        if ((e.smoke = (e.smoke ?? 0) - dt) < 0) {
          e.smoke = 0.07;
          this.front.puffs.add(e.position, { v: [rand(-4, 4), rand(2, 8), rand(-4, 4)], life: rand(0.9, 1.5), from: 1, to: rand(2.2, 3.6), hot: 0xffa030, cold: 0x5c4664, cool: 0.3, drag: 1 });
        }
        const floor = Math.max(0, ground(e.position.x, e.position.z));
        if (e.position.y < floor + 2 || e.down <= 0) {
          this.front.blast(e.position, 1.5, floor > 4);
          this.sound.play('distant', 0.6);
          this.#launch(e, rand(2.6, 4.2));
        }
        continue;
      }
      const wrap = (t) => ((t % 1) + 1) % 1;
      const p = track.getPoint(wrap(e.t)), q = track.getPoint(wrap(e.t + 0.002));
      const dir = q.clone().sub(p);
      e.t += (0.002 / dir.length()) * 47 * dt;
      dir.normalize();
      const side = new THREE.Vector3().crossVectors(UP, dir).normalize();
      const sway = Math.sin(this.time * 0.8 + e.phase), was = e.position.clone();
      e.position.copy(p).addScaledVector(side, sway * 17);
      e.position.y = Math.max(p.y + 6 + Math.sin(this.time * 1.1 + e.phase * 2) * 7, ground(p.x, p.z) + 14);
      e.root.lookAt(e.position.clone().add(dir).addScaledVector(side, Math.cos(this.time * 0.8 + e.phase) * 0.28));
      e.root.rotateZ(-Math.cos(this.time * 0.8 + e.phase) * 0.55);
      e.v.copy(e.position).sub(was).divideScalar(Math.max(dt, 0.001)).clampLength(0, 80);
      const gap = e.position.clone().sub(this.pos);
      if (gap.dot(forward) < -40 || gap.length() > 1100) this.#launch(e, rand(2.4, 4));
    }
  }

  // The guns choose the closest thing near the line of flight.
  #shoot(dt, forward) {
    for (const m of this.muzzles) m.material.opacity *= Math.exp(-22 * dt);
    this.nextShot -= dt;
    let best = null, near = RANGE;
    for (const o of [...this.enemies, ...this.front.balloons]) {
      if (o.down > 0 || o.back > 0) continue;
      const gap = o.position.clone().sub(this.pos), d = gap.length();
      const wide = Math.atan2(o.r, d) + 0.17;
      if (d < near && d > 8 && gap.angleTo(forward) < wide) { best = o; near = d; }
    }
    if (!best || this.nextShot > 0) return;
    this.nextShot = 0.085;
    this.gunSide = !this.gunSide;
    const muzzle = this.muzzles[this.gunSide ? 1 : 0];
    muzzle.material.opacity = 1;
    const from = muzzle.getWorldPosition(new THREE.Vector3());
    const to = best.position.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(best.r * 0.4));
    this.front.shoot(from, to);
    this.front.sparks.burst(to, 0xffe08a, { count: 3, speed: 14, size: 0.7, gravity: 12, span: 0.4 });
    this.sound.play('gun');
    if (--best.hp > 0) return;

    const won = best.points * this.tally.times;
    this.tally.score += won;
    this.hud.pop(`+${won}`, best.position, this.camera, best.kind === 'enemy' ? 'gold' : 'good');
    this.sound.play('boom');
    this.buzz(best.kind === 'enemy' ? [40, 30, 90] : 50);
    this.front.blast(best.position, best.kind === 'enemy' ? 0.9 : 1.1, false);
    this.front.sparks.burst(best.position, COLOR.flag, { count: 30, speed: 24, size: 1.3, gravity: 18, span: 1.2 });
    if (best.kind === 'enemy') {
      best.down = 4;
    } else {
      best.back = 25; // floats up again for the next lap
      best.visible = best.cable.visible = false;
    }
  }

  // Parachuted crates: fly into one for points and boost.
  #collect() {
    for (const c of this.front.chutes) {
      if (c.position.distanceToSquared(this.pos) > 11 ** 2) continue;
      const won = 40 * this.tally.times;
      this.tally.score += won;
      this.fuel = 1;
      this.hud.pop(`+${won} Supplies`, c.position, this.camera, 'gold');
      this.sound.play('bonus', 6);
      this.buzz([30, 30, 60]);
      this.front.sparks.burst(c.position, 0x2bb3a6, { count: 26, speed: 22, size: 0.4, gravity: 14, span: 0.8 });
      c.position.y = -99; // the next update drops a new one
    }
  }

  // Where score pop-ups go, so they never cover the plane.
  above() { return this.pos.clone().add(new THREE.Vector3(0, 6.5, 0)); }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  #advance(through, centred) {
    const { tally, hud, sound, buzz } = this;
    const ring = this.rings[this.at];
    if (through) {
      const won = tally.hit(centred ? 75 : 50);
      hud.pop(centred ? `+${won} Dead centre` : `+${won}`, this.above(), this.camera, centred ? 'gold' : 'good');
      sound.play(centred ? 'bonus' : 'ring', tally.streak % 13);
      buzz(centred ? [25, 30, 50] : 40);
      this.front.sparks.burst(ring.position, COLOR.sun, { count: 50, speed: 26, size: 0.6, gravity: 10, span: 1 });
      this.fuel = Math.min(1, this.fuel + 0.3);
    } else {
      tally.miss();
      hud.pop('Missed', this.above(), this.camera, 'bad');
    }
    this.at = (this.at + 1) % RINGS;
  }

  frame(dt, pose, live) {
    this.time += dt;
    pose.takePresses();
    // Steering: tilt sideways to turn, tip up or down to climb or dive.
    const soft = (v, dead) => Math.sign(v) * Math.max(0, Math.abs(v) - dead);
    this.bank = ease(this.bank, clamp(soft(pose.roll, 0.05) * 1.15, -1.25, 1.25), 6, dt);
    this.climb = ease(this.climb, clamp(soft(pose.pitch, 0.04) * 1.2, -0.8, 0.8), 5, dt);
    const boost = live && pose.held && this.fuel > 0;
    this.fuel = clamp(this.fuel + (boost ? -dt / 3 : dt / 9), 0, 1);
    this.hud.gauge('Hold to boost', this.fuel);
    this.speed = ease(this.speed, boost ? 100 : live ? 60 : 40, 2.5, dt);
    const climb = live ? this.climb : 0; // before the start, tilting only moves the wings
    if (live) this.head -= Math.sin(this.bank) * dt;

    const before = this.pos.clone();
    const dir = new THREE.Vector3(Math.sin(this.head) * Math.cos(climb), Math.sin(climb),
      Math.cos(this.head) * Math.cos(climb));
    this.pos.addScaledVector(dir, this.speed * dt);
    this.pos.y = Math.min(this.pos.y, 210);
    const floor = Math.max(0, ground(this.pos.x, this.pos.z));
    if (this.pos.y < floor + 2.5) {
      this.pos.y = floor + 5;
      this.climb = 0.75;
      this.speed = 34;
      if (live && !(this.time < this.bumpUntil)) {
        this.bumpUntil = this.time + 1;
        this.tally.lose(25);
        this.hud.pop('-25', this.above(), this.camera, 'bad');
        this.hud.flash('bad');
        this.sound.play('boom');
        this.buzz([80, 40, 160]);
        this.shake = 1;
        this.front.blast(this.pos, 0.8, floor > 4);
      }
    }

    this.plane.position.copy(this.pos);
    this.plane.rotation.set(-this.climb, this.head, this.bank, 'YXZ');
    this.gear.update(dt);
    this.burner.material.opacity = ease(this.burner.material.opacity, boost ? 0.7 : 0, 10, dt);
    this.shadow.position.set(this.pos.x, floor + 0.6, this.pos.z);
    this.plane.updateMatrixWorld();
    this.trails.forEach((t, i) => {
      const side = i ? 1 : -1;
      t.push(this.plane.localToWorld(new THREE.Vector3(4.5 * side, 0.9, 0)),
        this.plane.localToWorld(new THREE.Vector3(4.32 * side, 0.9, 0)));
      t.draw();
    });
    this.sound.setLoop((this.speed - 30) / 90);

    // Did this frame's movement cross the next ring's plane?
    const ring = this.rings[this.at];
    const side0 = before.sub(ring.position).dot(ring.forward);
    const rel = this.pos.clone().sub(ring.position);
    const side1 = rel.dot(ring.forward);
    const off = rel.addScaledVector(ring.forward, -side1).length();
    if (live) {
      if (side0 < 0 && side1 >= 0 && off < RADIUS + 2) this.#advance(true, off < 4.5);
      else if (side1 > 25 && off < 400) this.#advance(false);
      if (this.hinted === 0) { this.hinted = this.time; this.hud.caption('Fly through the yellow rings'); }
      if (this.hinted > 0 && this.time - this.hinted > 6) { this.hinted = -1; this.hud.caption('Point at balloons and red planes to shoot'); }
    }
    this.#flyEnemies(dt, dir);
    if (live) {
      this.#shoot(dt, dir);
      this.#collect();
    }
    const target = this.rings[this.at];
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 7);
    this.rings.forEach((m, i) => {
      const ahead = (i - this.at + RINGS) % RINGS;
      m.visible = ahead < 5;
      m.scale.setScalar(ahead === 0 ? 1 + pulse * 0.05 : 1);
      m.material.color.set(ahead === 0 ? COLOR.sun : 0xffffff);
    });
    target.rotateZ(dt * 0.5);
    this.halo.position.copy(target.position);
    this.halo.material.opacity = 0.1 + pulse * 0.1;

    const back = new THREE.Vector3(Math.sin(this.head), 0, Math.cos(this.head));
    const eye = this.pos.clone().addScaledVector(back, -17).add(new THREE.Vector3(0, 5.2 - this.climb * 7, 0));
    eye.y = Math.max(eye.y, ground(eye.x, eye.z) + 3, 3);
    this.eye ??= eye.clone();
    this.eye.lerp(eye, 1 - Math.exp(-9 * dt));
    this.shake *= Math.exp(-4 * dt);
    this.camera.position.copy(this.eye).add(new THREE.Vector3().randomDirection().multiplyScalar(this.shake));
    this.camera.up.set(-Math.cos(this.head) * this.bank * 0.22, 1, Math.sin(this.head) * this.bank * 0.22).normalize();
    this.camera.lookAt(this.pos.clone().addScaledVector(back, 22).add(new THREE.Vector3(0, 1.5 + this.climb * 10, 0)));
    const fov = 62 + (this.speed - 60) * 0.35;
    if (Math.abs(fov - this.camera.fov) > 0.1) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.front.update(dt, this.pos, dir, live);

    // Point the way whenever the next ring is out of view.
    this.camera.updateMatrixWorld();
    const v = target.position.clone().applyMatrix4(this.camera.matrixWorldInverse);
    const seen = target.position.clone().project(this.camera);
    const hidden = v.z > 0 || Math.abs(seen.x) > 0.92 || Math.abs(seen.y) > 0.9;
    this.hud.arrow(live && hidden ? Math.atan2(v.y, v.x) : null);
  }
}
