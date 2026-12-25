// A fairground at dusk, used as the setting for Blade and Range: sky, ferris
// wheel, big top, coaster, stalls, a bouncing crowd, bulbs and fireworks.
import * as THREE from 'three';
import { COLOR, canvasTexture, fuse, pick, rand } from './kit.js';
import { Motes } from './fx.js';
import { quality } from './quality.js';

export const CANDY = [COLOR.flag, COLOR.sun, 0x2bd4c8, 0xff5fa2, 0x8f7bff, 0xffffff];
const cube = new THREE.BoxGeometry(1, 1, 1);
const tube = (a, b, h, n = 12, open = false) => new THREE.CylinderGeometry(a, b, h, n, 1, open);
const cone = (r, h, n = 16) => new THREE.ConeGeometry(r, h, n);
const at = new THREE.Object3D();
const tint = new THREE.Color();
const stripes = (n, a, b) => (x, y, z) => (Math.floor((Math.atan2(z, x) / Math.PI + 1) * n) % 2 ? a : b);

function sky({ top = 0x1d1466, mid = 0x6a2fa8, low = 0xff6f91, haze = 0xffb27a }) {
  const c = (hex) => ({ value: new THREE.Color(hex) });
  const m = new THREE.Mesh(new THREE.SphereGeometry(180, 40, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, defines: quality.lite ? { LITE: 1 } : {},
    uniforms: { top: c(top), mid: c(mid), low: c(low), haze: c(haze), time: { value: 0 }, moon: { value: new THREE.Vector3(0.34, 0.36, -0.87).normalize() } },
    vertexShader: 'varying vec3 dir; void main() { dir = position; gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.)).xyww; gl_Position.z *= .99999; }',
    fragmentShader: `uniform vec3 top, mid, low, haze, moon; uniform float time; varying vec3 dir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec3 d = normalize(dir); float h = d.y;
        vec3 c = mix(haze, low, smoothstep(0., .1, h)); c = mix(c, mid, smoothstep(.06, .34, h)); c = mix(c, top, smoothstep(.28, .75, h));
        #ifndef LITE
        // Flat painted cloud bands.
        vec2 p = d.xz / (max(h, 0.) + .2);
        float n = noise(p * vec2(1.6, 4.) + time * .02) * .65 + noise(p * vec2(3.6, 9.) - time * .03) * .35;
        c = mix(c, mix(low, mid, .35), smoothstep(.55, .57, n) * smoothstep(.04, .14, h) * (1. - smoothstep(.35, .6, h)) * .7);
        // Stars that twinkle.
        vec2 q = d.xz / (h + .5) * 26., cell = floor(q); float s = hash(cell);
        vec2 o = fract(q) - .5 - (vec2(hash(cell + 3.), hash(cell + 7.)) - .5) * .6;
        c += step(.86, s) * smoothstep(.13, .03, length(o)) * smoothstep(.12, .4, h) * (.6 + .4 * sin(time * 3. + s * 90.));
        #endif
        // A big cartoon moon.
        float m = acos(clamp(dot(d, moon), -1., 1.));
        c += vec3(1., .8, .55) * .28 * exp(-m * 7.);
        vec3 face = mix(vec3(1., .95, .8), vec3(.96, .82, .62), smoothstep(.45, .5, noise(d.xy * 34.)) * .6);
        c = mix(c, face, smoothstep(.118, .115, m));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = 2; // last, so pixels hidden behind the fair are skipped
  m.frustumCulled = false;
  return m;
}

// Mown grass with worn paths and dropped confetti, for a 340-wide circle.
export function lawn(a = '#6f9a3f', b = '#7fae48', path = '#d9a868') {
  return canvasTexture(1024, 1024, (g) => {
    g.fillStyle = a;
    g.fillRect(0, 0, 1024, 1024);
    g.fillStyle = b;
    for (let r = 760; r > 0; r -= 26) { g.beginPath(); g.arc(512, 512, r, 0, 7); g.arc(512, 512, Math.max(0, r - 13), 0, 7, true); g.fill(); }
    g.strokeStyle = path;
    g.lineCap = 'round';
    g.lineWidth = 15;
    for (const way of [[330, 440], [700, 430], [300, 545], [724, 545], [512, 900]]) { g.beginPath(); g.moveTo(512, 520); g.quadraticCurveTo((512 + way[0]) / 2, way[1] + 34, ...way); g.stroke(); }
    g.beginPath(); g.ellipse(512, 520, 36, 24, 0, 0, 7); g.fillStyle = path; g.fill();
    for (let i = 0; i < 700; i++) { g.fillStyle = `#${CANDY[i % 6].toString(16).padStart(6, '0')}`; g.fillRect(512 + rand(-110, 110), 512 + rand(-90, 60), 1.1, 1.1); }
  });
}

// Coloured bulbs that chase each other round a string, arch or wheel.
export class Bulbs {
  constructor(parent, spots, { size = 0.09, colors = [COLOR.sun, 0xffffff], beat = 7 } = {}) {
    Object.assign(this, { spots, beat, tick: -1, time: 0, colors: colors.map((c) => new THREE.Color(c)) });
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(size, size > 0.15 ? 1 : 0), new THREE.MeshBasicMaterial({ fog: false }), spots.length);
    spots.forEach((p, i) => { at.position.set(...p); at.rotation.set(0, 0, 0); at.scale.setScalar(1); at.updateMatrix(); this.mesh.setMatrixAt(i, at.matrix); this.mesh.setColorAt(i, tint.set(0xffffff)); });
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }
  update(dt) {
    this.time += dt * this.beat;
    if (Math.floor(this.time) === this.tick) return;
    this.tick = Math.floor(this.time);
    for (let i = 0; i < this.spots.length; i++) {
      const lit = (i + this.tick) % 3 !== 0;
      this.mesh.setColorAt(i, tint.copy(this.colors[i % this.colors.length]).multiplyScalar(lit ? 1 : 0.32));
    }
    this.mesh.instanceColor.needsUpdate = true;
  }
}

const sag = (a, b, drop, n) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - drop * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; });

export class Fair {
  constructor(scene, { colors = {}, far = 1 } = {}) {
    this.scene = scene;
    this.time = 0;
    this.joy = 0;
    this.moving = [];
    this.bulbs = [];
    this.paint = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    this.root = new THREE.Group();
    this.root.scale.setScalar(far);
    this.sky = sky(colors);
    scene.add(this.sky, this.root);
    this.fire = new Motes(scene, 'dot', { max: quality.lite ? 300 : 700 });
    this.nextRocket = 1;
    this.rockets = [];
  }

  mesh(geo, x = 0, y = 0, z = 0, turn = 0, size = 1, parent = this.root) {
    const m = new THREE.Mesh(geo, this.paint);
    m.position.set(x, y, z);
    m.rotation.y = turn;
    m.scale.setScalar(size);
    parent.add(m);
    return m;
  }
  lights(parent, spots, options) { const b = new Bulbs(parent, spots, options); this.bulbs.push(b); return b; }

  wheel(x, z, r = 13, turn = 0) {
    const y = r + 3, stand = new THREE.Group(), spin = new THREE.Group();
    stand.position.set(x, 0, z);
    stand.rotation.y = turn;
    spin.position.y = y;
    const ring = (k, d) => [new THREE.TorusGeometry(r * k, 0.16, 6, 48), k === 1 ? COLOR.flag : 0xffffff, [0, 0, d]];
    const spokes = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return [-0.9, 0.9].map((d) => [cube, i % 2 ? 0xffffff : COLOR.sun, [Math.cos(a) * r / 2, Math.sin(a) * r / 2, d], [0, 0, a], [r, 0.16, 0.16]]); }).flat();
    this.mesh(fuse([ring(1, -0.9), ring(1, 0.9), ring(0.62, -0.9), ring(0.62, 0.9), ...spokes, [tube(1.3, 1.3, 2.6, 16), COLOR.flag, [0, 0, 0], [Math.PI / 2, 0, 0]]]), 0, 0, 0, 0, 1, spin);
    const long = Math.hypot(y, r * 0.55);
    this.mesh(fuse([-1.6, 1.6].flatMap((d) => [-1, 1].map((k) => [cube, 0x44309b, [k * r * 0.275, y / 2, d], [0, 0, k * Math.atan2(r * 0.55, y)], [0.5, long, 0.5]]))), 0, 0, 0, 0, 1, stand);
    const spots = [];
    for (let i = 0; i < 60; i++) { const a = (i / 60) * Math.PI * 2; spots.push([Math.cos(a) * r, Math.sin(a) * r, 1.15]); }
    for (let i = 0; i < 12; i++) for (let k = 1; k < 6; k++) { const a = (i / 12) * Math.PI * 2; spots.push([Math.cos(a) * r * k / 6, Math.sin(a) * r * k / 6, 1.15]); }
    this.lights(spin, spots, { size: 0.2, colors: [COLOR.sun, 0xff5fa2, 0x35e0ff] });
    const car = fuse([[tube(1, 0.75, 1.1, 10), 0xffffff, [0, -1.5, 0]], [cone(1.35, 0.9, 10), 0xffffff, [0, 0.1, 0]], [cube, 0x44309b, [0, -0.6, 0], [0, 0, 0], [0.12, 1.4, 0.12]]]);
    const cars = new THREE.InstancedMesh(car, this.paint, 12);
    for (let i = 0; i < 12; i++) cars.setColorAt(i, tint.set(CANDY[i % 5]));
    cars.frustumCulled = false;
    stand.add(spin, cars);
    this.root.add(stand);
    this.moving.push((dt) => {
      spin.rotation.z += dt * (0.16 + this.joy * 0.5);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + spin.rotation.z;
        at.position.set(Math.cos(a) * r, y + Math.sin(a) * r, 0);
        at.rotation.set(0, 0, Math.sin(this.time * 2 + i) * 0.08);
        at.scale.setScalar(1.15);
        at.updateMatrix();
        cars.setMatrixAt(i, at.matrix);
      }
      cars.instanceMatrix.needsUpdate = true;
    });
  }

  tent(x, z, size = 1, a = COLOR.flag, b = 0xffffff, turn = 0) {
    this.mesh(fuse([
      [new THREE.CylinderGeometry(6, 6.4, 5, 32, 1, true), stripes(8, a, b), [0, 2.5, 0]],
      [new THREE.CylinderGeometry(1.1, 7.4, 4.6, 32, 1, true), stripes(8, a, b), [0, 7.1, 0]],
      [new THREE.CylinderGeometry(7.45, 7.45, 0.7, 32, 1, true), COLOR.sun, [0, 4.6, 0]],
      [cone(1.5, 2.2, 12), COLOR.sun, [0, 10.2, 0]], [tube(0.07, 0.07, 3, 6), 0xffffff, [0, 12, 0]], [cube, a, [0.8, 13, 0], [0, 0, 0.08], [1.6, 0.8, 0.05]],
    ]), x, 0, z, turn, size);
  }

  booth(x, z, turn, color, size = 1) {
    const awning = (px) => (Math.floor((px + 9) * 1.45) % 2 ? color : 0xffffff);
    const slats = Array.from({ length: 8 }, (_, i) => [cube, i % 2 ? color : 0xffffff, [-2.1 + i * 0.6, 3.05, 1.25], [0.5, 0, 0], [0.6, 0.1, 1.9]]);
    const drops = Array.from({ length: 8 }, (_, i) => [new THREE.CylinderGeometry(0.3, 0.3, 0.08, 10), i % 2 ? color : 0xffffff, [-2.1 + i * 0.6, 2.55, 2.06], [Math.PI / 2, 0, 0]]);
    const prizes = Array.from({ length: 14 }, (_, i) => [new THREE.IcosahedronGeometry(0.24, 1), CANDY[(i * 2 + 1) % 6], [-1.9 + (i % 7) * 0.62, 1.75 + Math.floor(i / 7) * 0.62, -0.55]]);
    this.mesh(fuse([
      [cube, 0x3a2590, [0, 1.6, -0.9], [0, 0, 0], [4.8, 3.2, 0.2]], [cube, 0x4c33b4, [-2.35, 1.6, 0.1], [0, 0, 0], [0.2, 3.2, 2]], [cube, 0x4c33b4, [2.35, 1.6, 0.1], [0, 0, 0], [0.2, 3.2, 2]],
      [cube, color, [0, 0.55, 1.1], [0, 0, 0], [4.8, 1.1, 0.25]], [cube, 0xffffff, [0, 1.15, 1.1], [0, 0, 0], [5, 0.14, 0.7]],
      [cube, COLOR.sun, [0, 3.75, 0.5], [0, 0, 0], [3.2, 0.9, 0.2]], [new THREE.IcosahedronGeometry(0.42, 1), awning(0), [0, 4.4, 0.5]], ...slats, ...drops, ...prizes,
    ]), x, 0, z, turn, size);
  }

  // People made of a body, a head and a party hat. They jump when `cheer` is called.
  crowd(spots) {
    if (quality.lite) spots = spots.filter((_, i) => i % 2);
    const layers = [
      [fuse([[new THREE.CapsuleGeometry(0.3, 0.55, 3, 8), 0xffffff, [0, 0.62, 0]]]), () => pick([COLOR.flag, 0x2bd4c8, 0xff5fa2, 0x8f7bff, 0xffa62b, 0x3f8cff])],
      [fuse([[new THREE.IcosahedronGeometry(0.27, 1), 0xffffff, [0, 1.42, 0]], ...[-0.1, 0.1].map((x) => [new THREE.IcosahedronGeometry(0.045, 0), 0x07021c, [x, 1.45, 0.25]])]), () => pick([0xffd9b8, 0xe0a878, 0xa86f48, 0x7a4b32, 0xf2c49a])],
      [fuse([[cone(0.2, 0.5, 8), 0xffffff, [0, 1.86, 0]]]), () => pick(CANDY)],
    ].map(([geo, color]) => {
      const m = new THREE.InstancedMesh(geo, this.paint, spots.length);
      spots.forEach((_, i) => m.setColorAt(i, tint.set(color())));
      m.frustumCulled = false;
      this.root.add(m);
      return m;
    });
    const people = spots.map(([x, y, z, turn]) => ({ x, y, z, turn, size: rand(0.85, 1.15), phase: rand(0, 6.3), pace: rand(5, 8) }));
    this.moving.push(() => {
      people.forEach((o, i) => {
        const hop = Math.abs(Math.sin(this.time * o.pace + o.phase)) * (0.07 + this.joy * 0.55);
        at.position.set(o.x, o.y + hop, o.z);
        at.rotation.set(0, o.turn, Math.sin(this.time * o.pace * 0.5 + o.phase) * (0.06 + this.joy * 0.14));
        at.scale.set(o.size, o.size * (1 + hop * 0.12), o.size);
        at.updateMatrix();
        for (const m of layers) m.setMatrixAt(i, at.matrix);
      });
      for (const m of layers) m.instanceMatrix.needsUpdate = true;
    });
  }

  coaster(points, cars = 5) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), true);
    const n = 150, parts = [];
    for (let i = 0; i < n; i += 5) { const p = curve.getPointAt(i / n); parts.push([cube, i % 2 ? 0xffffff : 0xffd9ef, [p.x, p.y / 2, p.z], [0, 0, 0], [0.22, p.y, 0.22]]); }
    parts.push([new THREE.TubeGeometry(curve, n, 0.28, 5, true), (x, y, z) => (Math.floor(x + z) % 2 ? COLOR.flag : 0xff5fa2)]);
    this.mesh(fuse(parts));
    const car = fuse([[cube, COLOR.sun, [0, 0.75, 0], [0, 0, 0], [1.3, 0.9, 1.9]], [cube, COLOR.flag, [0, 0.45, 0], [0, 0, 0], [1.4, 0.3, 2]], [new THREE.IcosahedronGeometry(0.34, 1), 0xffd9b8, [-0.3, 1.5, 0]], [new THREE.IcosahedronGeometry(0.34, 1), 0xa86f48, [0.35, 1.5, 0]]]);
    const train = Array.from({ length: cars }, () => this.mesh(car));
    let where = 0;
    this.moving.push((dt) => {
      where = (where + (dt * (9 + this.joy * 9)) / curve.getLength()) % 1;
      train.forEach((m, i) => {
        const t = (where - (i * 2.3) / curve.getLength() + 1) % 1;
        m.position.copy(curve.getPointAt(t));
        m.lookAt(at.position.copy(curve.getPointAt((t + 0.004) % 1)).applyMatrix4(this.root.matrixWorld));
      });
    });
  }

  airBalloon(x, y, z, size, a, b) {
    const m = this.mesh(fuse([
      [new THREE.SphereGeometry(3, 20, 14), stripes(6, a, b), [0, 3, 0], [0, 0, 0], [1, 1.12, 1]], [new THREE.CylinderGeometry(1.5, 0.7, 1.4, 20, 1, true), stripes(6, a, b), [0, -0.5, 0]],
      ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([k, l]) => [cube, 0xffffff, [k * 0.5, -1.7, l * 0.5], [0, 0, 0], [0.05, 1.6, 0.05]]), [cube, 0xb9783f, [0, -2.8, 0], [0, 0, 0], [1.2, 0.9, 1.2]],
    ]), x, y, z, rand(0, 6), size);
    const phase = rand(0, 6);
    this.moving.push((dt) => { m.position.y = y + Math.sin(this.time * 0.6 + phase) * 1.1; m.rotation.y += dt * 0.12; });
  }

  // Bunting and bulbs hung between two points.
  string(a, b, drop = 1.2, { flags = true, n = 16 } = {}) {
    const spots = sag(a, b, drop, n);
    this.lights(this.root, spots, { size: 0.11, colors: [COLOR.sun, 0xff5fa2, 0x35e0ff, 0xffffff], beat: 4 });
    const parts = [];
    for (let i = 0; i < n; i++) {
      const p = spots[i], q = spots[i + 1], mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      const wide = Math.hypot(q[0] - p[0], q[2] - p[2]), turn = Math.atan2(-(q[2] - p[2]), q[0] - p[0]), tip = Math.atan2(q[1] - p[1], wide);
      parts.push([cube, 0x2a1c74, mid, [0, turn, tip], [Math.hypot(wide, q[1] - p[1]), 0.04, 0.04]]);
      if (flags) parts.push([new THREE.CylinderGeometry(0.34, 0.34, 0.03, 3), CANDY[i % 6], [mid[0], mid[1] - 0.24, mid[2]], [Math.PI / 2, turn, 0, 'YXZ'], [1, 1, 1.15]]);
    }
    this.mesh(fuse(parts));
  }

  firework(x = rand(-45, 45), y = rand(24, 42), z = -75, color = pick([COLOR.sun, 0xff5fa2, 0x35e0ff, 0x9dff7a, 0xff7a3b]), size = 1) {
    this.rockets.push({ p: new THREE.Vector3(x + rand(-4, 4), 2, z), to: new THREE.Vector3(x, y, z), age: 0, color, size });
  }

  cheer(amount = 0.5) { this.joy = Math.min(1, this.joy + amount); }

  update(dt, camera) {
    this.time += dt;
    this.joy *= Math.exp(-1.1 * dt);
    this.sky.position.copy(camera.position);
    this.sky.material.uniforms.time.value = this.time;
    for (const f of this.moving) f(dt);
    for (const b of this.bulbs) b.update(dt * (1 + this.joy * 2));
    if ((this.nextRocket -= dt) < 0) { this.nextRocket = rand(1.4, 3.2); this.firework(); }
    for (const r of this.rockets) {
      r.age += dt / 0.8;
      const p = r.p.clone().lerp(r.to, 1 - (1 - Math.min(1, r.age)) ** 2);
      if (r.age < 1) { this.fire.add(p, 0xffe0a0, { speed: 0.6, life: 0.4, size: 0.7 }); continue; }
      const n = quality.lite ? 22 : 46;
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(13 * r.size * (i % 3 ? 1 : 0.55));
        this.fire.add(r.to, i % 3 ? r.color : 0xffffff, { v, speed: 0.5, life: 1.5, size: 1.25 * r.size, gravity: 4, drag: 1.1 });
      }
    }
    this.rockets = this.rockets.filter((r) => r.age < 1);
    this.fire.update(dt);
  }
}
