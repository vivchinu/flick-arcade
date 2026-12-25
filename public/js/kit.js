// Small building blocks shared by the lobby and the games.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const COLOR = {
  court: 0x0b7a75, out: 0x44309b, line: 0xffffff, sun: 0xffc72c, flag: 0xff5d3b, ink: 0x17123b,
};
export const css = (hex) => `#${hex.toString(16).padStart(6, '0')}`;
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const clamp = THREE.MathUtils.clamp;
export const ease = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

export function canvasTexture(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let glowMap = null;
export function glow(color, size, opacity = 0.8) {
  glowMap ??= canvasTexture(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.25, 'rgba(255,255,255,.55)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowMap, color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  s.scale.setScalar(size);
  return s;
}

export function box(w, h, d, color, x = 0, y = 0, z = 0, basic = false) {
  const M = basic ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial;
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new M({ color }));
  m.position.set(x, y, z);
  return m;
}

// Free everything a finished scene put on the graphics card.
export function disposeScene(scene) {
  scene.traverse((o) => {
    if (o.userData.shared) return; // loaded models are reused by the next game
    o.geometry?.dispose();
    for (const m of [o.material].flat()) {
      if (!m) continue;
      if (m.map && m.map !== glowMap) m.map.dispose();
      for (const u of Object.values(m.uniforms ?? {})) if (u.value?.isTexture) u.value.dispose();
      m.dispose();
    }
    if (o.isInstancedMesh || o.isLight) o.dispose();
  });
  scene.clear();
}

// Keep a scene's shaders ready but free everything else it uses.
export function hollow(scene) {
  const kept = new Set();
  scene.traverse((o) => {
    if (o.userData.shared) return;
    o.geometry?.dispose();
    if (o.isInstancedMesh || o.isLight) o.dispose();
    for (const m of [o.material].flat()) {
      if (!m) continue;
      kept.add(m);
      if (m.map && m.map !== glowMap) { m.map.dispose(); m.map = null; }
    }
  });
  scene.clear();
  return [...kept];
}

// Glue simple shapes into one flat-shaded piece with painted-on colours.
// Each part: [geometry, colour, position, rotation, scale]. A colour may be a
// function of the part's own x, y, z, for stripes and patterns.
export function fuse(parts) {
  const at = new THREE.Object3D(), c = new THREE.Color();
  return mergeGeometries(parts.map(([shape, color, pos = [0, 0, 0], rot = [0, 0, 0], size = 1]) => {
    const g = shape.index ? shape.toNonIndexed() : shape.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    const p = g.attributes.position, colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i += 3) {
      const mid = (get) => (p[get](i) + p[get](i + 1) + p[get](i + 2)) / 3;
      c.set(typeof color === 'function' ? color(mid('getX'), mid('getY'), mid('getZ')) : color);
      for (let k = 0; k < 3; k++) c.toArray(colors, (i + k) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    at.position.set(...pos);
    at.rotation.set(...rot);
    if (Array.isArray(size)) at.scale.set(...size); else at.scale.setScalar(size);
    at.updateMatrix();
    return g.applyMatrix4(at.matrix);
  }));
}

const dummy = new THREE.Object3D();
const tint = new THREE.Color();

// Many copies of one shape, of which only the first `count` are drawn.
function swarm(scene, shape, material, max) {
  const m = new THREE.InstancedMesh(shape, material, max);
  m.frustumCulled = false;
  m.setColorAt(0, tint.set(0xffffff)); // makes room for the colours
  m.count = 0;
  scene.add(m);
  return m;
}
function sendFirst(mesh, n) {
  mesh.count = n;
  for (const [a, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) {
    a.clearUpdateRanges();
    a.addUpdateRange(0, n * size);
    a.needsUpdate = n > 0;
  }
}

export class Sparks {
  constructor(scene, max = 320) {
    this.max = max;
    this.next = 0;
    this.items = Array.from({ length: max }, () => ({
      p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color(), life: 0, span: 1, size: 1, g: 9,
    }));
    this.mesh = swarm(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), max);
  }

  burst(at, color, { count = 20, speed = 4, size = 0.06, gravity = 9, span = 0.7, push = null } = {}) {
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (this.next + 1) % this.max;
      const it = this.items[k];
      it.p.copy(at);
      it.v.randomDirection().multiplyScalar(rand(0.3, 1) * speed);
      if (push) it.v.add(push);
      it.span = it.life = rand(0.5, 1) * span;
      it.size = rand(0.5, 1.2) * size;
      it.g = gravity;
      it.c.set(color);
    }
  }

  update(dt) {
    let n = 0;
    for (const it of this.items) {
      if ((it.life -= dt) <= 0) continue;
      it.v.y -= it.g * dt;
      it.p.addScaledVector(it.v, dt);
      dummy.position.copy(it.p);
      dummy.rotation.set(it.life * 9, it.life * 7, 0);
      dummy.scale.setScalar((it.life / it.span) * it.size);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(n, dummy.matrix);
      this.mesh.setColorAt(n++, it.c);
    }
    sendFirst(this.mesh, n);
  }
}

// Chunky comic-book smoke: low-poly lumps that swell, drift, change colour
// and shrink away.
export class Puffs {
  constructor(scene, max = 700) {
    this.max = max;
    this.next = 0;
    this.items = Array.from({ length: max }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
    this.mesh = swarm(scene, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ flatShading: true }), max);
  }

  add(at, { v = [0, 0, 0], life = 1, from = 1, to = 3, hot = 0xffa030, cold = 0x3a2c4a, cool = 0.25, drag = 0 }) {
    const it = this.items[this.next];
    this.next = (this.next + 1) % this.max;
    it.p.copy(at);
    it.v.set(...v);
    it.turn = Math.random() * 6;
    it.hot ??= new THREE.Color();
    it.cold ??= new THREE.Color();
    it.hot.set(hot);
    it.cold.set(cold);
    Object.assign(it, { life, span: life, from, to, cool, drag });
  }

  update(dt) {
    let n = 0;
    for (const it of this.items) {
      if ((it.life -= dt) <= 0) continue;
      it.v.multiplyScalar(Math.exp(-it.drag * dt));
      it.p.addScaledVector(it.v, dt);
      const age = 1 - it.life / it.span;
      const size = it.from + (it.to - it.from) * Math.sqrt(age);
      dummy.position.copy(it.p);
      dummy.rotation.set(it.turn, it.turn * 2 + age, 0);
      dummy.scale.setScalar(size * Math.min(1, (1 - age) * 3.5));
      dummy.updateMatrix();
      this.mesh.setMatrixAt(n, dummy.matrix);
      this.mesh.setColorAt(n++, tint.lerpColors(it.hot, it.cold, Math.min(1, age / it.cool)));
    }
    sendFirst(this.mesh, n);
  }
}

// A fading ribbon swept out by a moving edge (blade, wing tip).
export class Trail {
  constructor(scene, color, length = 18, strength = 0.6) {
    this.n = length;
    this.points = [];
    this.pos = new Float32Array(length * 6);
    const col = new Float32Array(length * 6);
    const c = new THREE.Color(color);
    for (let i = 0; i < length; i++) {
      const k = strength * (1 - i / (length - 1)) ** 2;
      const faded = [c.r * k, c.g * k, c.b * k];
      col.set([...faded, ...faded], i * 6);
    }
    const index = [];
    for (let i = 0; i < length - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  push(a, b) {
    if (!this.points.length) while (this.points.length < this.n) this.points.push([a.clone(), b.clone()]);
    const last = this.points.pop();
    last[0].copy(a);
    last[1].copy(b);
    this.points.unshift(last);
  }

  draw() {
    this.points.forEach(([a, b], i) => { a.toArray(this.pos, i * 6); b.toArray(this.pos, i * 6 + 3); });
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
}

// Points, with a multiplier that grows by one for every five hits in a row.
export class Tally {
  score = 0;
  streak = 0;
  get times() { return 1 + Math.min(4, Math.floor(this.streak / 5)); }
  hit(points) {
    this.streak++;
    const won = points * this.times;
    this.score += won;
    return won;
  }
  miss() { this.streak = 0; }
  lose(points) {
    this.score = Math.max(0, this.score - points);
    this.streak = 0;
  }
}
