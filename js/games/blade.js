// Blade: ball machines fire at you. Slice the balls, block the bolts with the
// flat of the blade, and leave the bombs alone.
import * as THREE from 'three';
import { COLOR, Puffs, Sparks, Tally, Trail, canvasTexture, clamp, css, ease, fuse, glow, pick, rand } from '../kit.js';
import { BLADE } from '../gear.js';
import { CANDY, Fair, lawn } from '../fair.js';
import { Flashes, Motes } from '../fx.js';
import { Jester } from './jester.js';

const STRIKE_Z = -1.2; // where a ball is easiest to hit
const SWING = 2.6; // radians per second that count as a swing
const GRAVITY = 9;

const BALLS = [
  { base: '#ff8a2b', line: '#4a1d08', inside: 0xffc08a, juice: 0xff8a2b, r: 0.4 }, // basketball
  { base: '#d6f04a', line: '#ffffff', inside: 0xf4ffc0, juice: 0xc8f03a, r: 0.32 }, // tennis
  { base: '#ffffff', line: '#ff5d3b', inside: 0xffd9d0, juice: 0xff7a9a, r: 0.38 }, // volleyball
];
const GOLD = { base: css(COLOR.sun), line: '#ffffff', inside: 0xffffff, juice: COLOR.sun, r: 0.35 };

// What flies off each sword as it moves.
const SPIRIT = {
  ice: { shape: 'flake', colors: [0x9fefff, 0xffffff, 0x5cc8ff], gravity: 0.8, size: 0.13 },
  lava: { shape: 'flame', colors: [0xff7a1f, 0xffb02e, 0xff4a1f], gravity: -2.4, size: 0.13, spin: 0.3 },
  sun: { shape: 'twinkle', colors: [0xffe36b, 0xffffff, 0xffb52e], gravity: 0, size: 0.17 },
  meteor: { shape: 'flame', colors: [0xff5a2e, 0xff9a4a, 0xc05aff], gravity: -1.6, size: 0.12, spin: 0.5 },
  space: { shape: 'star', colors: [0xa07bff, 0x6ff0ff, 0xff8ae6], gravity: 0, size: 0.13 },
  blood: { shape: 'drop', colors: [0xff2347, 0xd1103a, 0xff6a7f], gravity: 5, size: 0.12, spin: 0.2 },
  thin: { shape: 'twinkle', colors: [0xffd45e, 0xfff3c4, 0xffb020], gravity: 0.6, size: 0.15 },
};

function skin({ base, line }) {
  return canvasTexture(512, 256, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = line;
    g.lineWidth = 11;
    g.beginPath();
    for (let x = 0; x <= 4; x++) { g.moveTo((x * w) / 4, 0); g.lineTo((x * w) / 4, h); }
    for (let x = 0; x <= w; x += 8) g.lineTo(x, h / 2 + Math.sin((x / w) * Math.PI * 4) * 46);
    g.stroke();
  });
}

const segmentDistance = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

const LIFT = 0.42; // radians

export default class Blade {
  static seconds = 60;
  tally = new Tally();

  constructor({ sound, hud, buzz, gear }) {
    Object.assign(this, { sound, hud, buzz, gear });
    const scene = (this.scene = new THREE.Scene());
    scene.fog = new THREE.Fog(0x5a2f9e, 26, 130);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 260);
    this.camera.position.set(0, 1.65, 1.4);
    this.camera.lookAt(0, 1.45, -8);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7a63ff, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(2, 6, 5);
    scene.add(key);
    this.#buildArena();

    this.skins = BALLS.map((b) => ({ ...b, map: skin(b) }));
    this.gold = { ...GOLD, map: skin(GOLD) };
    this.sphere = new THREE.SphereGeometry(1, 24, 16);
    this.half = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    this.cap = new THREE.CircleGeometry(1, 24).rotateX(Math.PI / 2);
    this.disc = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
    this.boltShape = new THREE.CapsuleGeometry(0.09, 0.95, 4, 10).rotateX(Math.PI / 2);

    this.sword = new THREE.Group();
    this.sword.add(gear.root);
    // A soft glow round the blade, brightest in the middle and gone at the edge.
    const aura = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, BLADE - 0.35, 8, 20), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { color: { value: new THREE.Color(gear.color) }, power: { value: 1 } },
      vertexShader: `varying vec3 n, eye;
        void main() { vec4 p = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; eye = -p.xyz; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform vec3 color; uniform float power; varying vec3 n, eye;
        void main() { gl_FragColor = vec4(color, .34 * power * pow(abs(dot(normalize(n), normalize(eye))), 3.)); }`,
    }));
    aura.position.y = 0.22 + (BLADE - 0.35) / 2;
    this.sword.add(aura);
    this.aura = aura.material.uniforms.power;
    const shine = new THREE.PointLight(gear.color, 7, 7, 1.6);
    shine.position.y = 0.9;
    this.sword.add(shine);
    scene.add(this.sword);
    this.trail = new Trail(scene, gear.color, 26, 0.5);
    this.edge = new Trail(scene, 0xffffff, 16, 0.75); // a thin bright line at the tip
    this.sparks = new Sparks(scene);
    this.puffs = new Puffs(scene, 160);
    this.spirit = SPIRIT[gear.id] ?? SPIRIT.sun;
    this.motes = new Motes(scene, this.spirit.shape, { max: 420, glow: this.spirit.shape === 'twinkle' });
    this.juice = new Motes(scene, 'drop', { max: 260, glow: false });
    this.paper = new Motes(scene, 'paper', { max: 260, glow: false });
    this.wake = new Motes(scene, 'dot', { max: 420 });
    this.flashes = new Flashes(scene, this.camera);

    this.things = [];
    this.pieces = [];
    this.time = 0;
    this.nextAt = 0.4;
    this.seen = new Set();
    this.recent = [];
    this.hand = new THREE.Vector3();
    this.lift = new THREE.Quaternion();
    this.across = new THREE.Vector3();
    this.tip = new THREE.Vector3();
    this.oldHand = null;
    this.oldTip = new THREE.Vector3();
    this.shake = 0;
    this.slow = 0; // seconds of slow motion left
    this.shed = 0;
    this.level = 1;
    this.swinging = false;
    sound.loop('hum');
  }

  #buildArena() {
    const { scene } = this;
    const f = (this.fair = new Fair(scene, { colors: { top: 0x140f52, mid: 0x4527a8, low: 0xe0509a, haze: 0xff9a6b } }));
    const cube = new THREE.BoxGeometry(1, 1, 1);

    // A floor of light-up tiles. Ripples run out across it from each hit.
    this.floor = { time: { value: 0 }, joy: { value: 0 }, ripple: { value: 9 }, tint: { value: new THREE.Color(this.gear.color) } };
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(13, 46).rotateX(-Math.PI / 2).translate(0, 0, -17), new THREE.ShaderMaterial({
      uniforms: this.floor,
      vertexShader: 'varying vec3 w; void main() { w = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float time, joy, ripple; uniform vec3 tint; varying vec3 w;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec2 p = w.xz / 1.3, cell = floor(p + .5), q = abs(p - cell);
          float h = hash(cell), away = length(w.xz - vec2(0., 1.));
          vec3 c = mod(cell.x + cell.y, 2.) > .5 ? vec3(.004, .13, .17) : vec3(.006, .24, .25);
          vec3 lamp = h < .33 ? vec3(1., .3, .1) : h < .66 ? vec3(1., .55, .05) : vec3(.9, .12, .4);
          c += lamp * smoothstep(.55, 1., sin(time * (1.2 + joy * 5.) + h * 50.)) * (.42 + joy * .8);
          c += tint * exp(-pow(away - ripple * 26., 2.) * .22) * max(0., 1. - ripple) * 1.1;
          float line = smoothstep(.45, .49, max(q.x, q.y));
          c = mix(c, vec3(.3, .85, .85), line * .4);
          c = mix(c, vec3(.1, .03, .32), smoothstep(8., 46., away) * .6);
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    }));
    floor.position.y = 0.01;
    scene.add(floor);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(170, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: lawn('#3a7f63', '#45906d', '#d58fa8') }));
    ground.position.y = -0.05;
    scene.add(ground);

    // Candy-striped rails, stands full of people, and arches of bulbs.
    const parts = [], seats = [];
    for (const k of [-1, 1]) {
      for (let i = 0; i < 24; i++) parts.push([cube, i % 2 ? 0xffffff : COLOR.flag, [k * 6.6, 0.45, 1 - i * 1.5], [0, 0, 0], [0.25, 0.9, 1.5]]);
      for (let r = 0; r < 5; r++) {
        parts.push([cube, r % 2 ? 0x5a3fd0 : 0x4a31b8, [k * (8 + r * 1.25), 0.2 + r * 0.42, -16], [0, 0, 0], [1.25, 0.6 + r * 0.84, 31]]);
        parts.push([cube, CANDY[r], [k * (7.42 + r * 1.25), 0.46 + r * 0.84, -16], [0, 0, 0], [0.12, 0.1, 31]]);
        for (let i = 0; i < 19; i++) if (Math.random() < 0.9) seats.push([k * (8 + r * 1.25), 0.5 + r * 0.84, -1.6 - i * 1.55 + rand(-0.25, 0.25), -k * rand(0.1, 0.6)]);
      }
      // Striped walls either side of the jester, with a zigzag top.
      for (let i = 0; i < 9; i++) {
        const c = i % 2 ? 0xffffff : 0xff5fa2;
        parts.push([cube, c, [k * (11 + i * 2), 3.6, -40], [0, 0, 0], [2, 7.2, 0.4]], [new THREE.CylinderGeometry(1.42, 1.42, 0.4, 3), c, [k * (11 + i * 2), 7.6, -40], [Math.PI / 2, 0, 0], [0.82, 1, 0.8]]);
      }
      f.lights(f.root, Array.from({ length: 34 }, (_, i) => [k * 6.6, 0.98, 1 - i]), { size: 0.075, colors: [COLOR.sun, 0xffffff], beat: 9 });
      f.lights(f.root, Array.from({ length: 18 }, (_, i) => [k * (10.5 + i), 7.1, -39.6]), { size: 0.2, colors: [COLOR.sun, 0x35e0ff], beat: 6 });
    }
    // One arch overhead, then striped posts, so nothing hides the jester.
    const R = 5.9, base = 3.4, z = -8;
    for (const k of [-1, 1]) for (let i = 0; i < 6; i++) parts.push([new THREE.CylinderGeometry(0.24, 0.24, base / 6, 10), i % 2 ? COLOR.sun : COLOR.flag, [k * R, (i + 0.5) * base / 6, z]]);
    parts.push([new THREE.TorusGeometry(R, 0.24, 8, 40, Math.PI), (x, y) => (Math.floor(Math.atan2(y, x) * 7) % 2 ? COLOR.sun : COLOR.flag), [0, base, z]]);
    f.lights(f.root, Array.from({ length: 27 }, (_, i) => { const t = (Math.PI * i) / 26; return [Math.cos(t) * R, base + Math.sin(t) * R, z + 0.3]; }), { size: 0.1, colors: [0xffffff, COLOR.sun], beat: 10 });
    const posts = [-14, -20, -26, -32];
    for (const k of [-1, 1]) {
      posts.forEach((at, n) => {
        const c = [0x2bd4c8, 0xff5fa2, COLOR.sun, 0x8f7bff][n];
        for (let i = 0; i < 7; i++) parts.push([new THREE.CylinderGeometry(0.17, 0.17, 0.75, 8), i % 2 ? 0xffffff : c, [k * 6.6, i * 0.75 + 0.37, at]]);
        parts.push([new THREE.IcosahedronGeometry(0.5, 1), c, [k * 6.6, 5.6, at]], [new THREE.TorusGeometry(0.52, 0.09, 6, 18), 0xffffff, [k * 6.6, 5.6, at], [Math.PI / 2, 0, 0]]);
        f.string([k * 6.6, 5.2, at], [k * 6.6, 5.2, at === -14 ? -8 : at + 6], 0.8, { n: 8 });
      });
    }
    f.mesh(fuse(parts));
    f.crowd(seats);
    f.wheel(34, -62, 17, -0.35);
    f.coaster([[-70, 10, -58], [-46, 26, -66], [-26, 9, -60], [-6, 30, -74], [22, 12, -72], [48, 24, -74], [70, 9, -70], [30, 6, -90], [-40, 14, -90]]);
    f.tent(-30, -36, 1.7, 0x2b9fd4);
    f.tent(-25, -14, 1.2, COLOR.sun, COLOR.flag);
    f.tent(27, -20, 1.35, 0x8f7bff);
    f.airBalloon(-21, 21, -44, 1.5, COLOR.sun, COLOR.flag);
    f.airBalloon(18, 26, -54, 1.4, 0x35e0ff, 0xffffff);
    f.airBalloon(-40, 32, -66, 1.5, 0xff5fa2, 0xffffff);

    this.jester = new Jester(scene, f.paint, -42.5);
    this.machines = [-4.2, 0, 4.2].map((x, n) => {
      const g = new THREE.Group(), color = [0x8f7bff, COLOR.flag, 0x2b9fd4][n];
      const wheel = (k) => [[new THREE.TorusGeometry(0.72, 0.13, 6, 18), COLOR.sun, [k * 0.82, -0.75, 0], [0, Math.PI / 2, 0]], ...[0, 1, 2].map((i) => [cube, 0xffffff, [k * 0.82, -0.75, 0], [(i * Math.PI) / 3, 0, 0], [0.12, 1.4, 0.14]])];
      f.mesh(fuse([
        ...Array.from({ length: 5 }, (_, i) => [new THREE.CylinderGeometry(0.72 - i * 0.03, 0.75 - i * 0.03, 0.5, 18), i % 2 ? 0xffffff : color, [0, 0, -0.8 + i * 0.5], [Math.PI / 2, 0, 0]]),
        [new THREE.IcosahedronGeometry(0.75, 1), color, [0, 0, -1.05]], [new THREE.TorusGeometry(0.64, 0.16, 8, 20), COLOR.sun, [0, 0, 1.45]],
        [new THREE.CircleGeometry(0.56, 18), COLOR.ink, [0, 0, 1.47]], ...wheel(-1), ...wheel(1),
      ]), 0, 0, 0, 0, 1, g);
      f.mesh(fuse([[new THREE.CylinderGeometry(1.35, 1.5, 0.65, 20), (a, _, b) => (Math.floor((Math.atan2(b, a) / Math.PI + 1) * 6) % 2 ? COLOR.flag : 0xffffff)], [new THREE.CylinderGeometry(1.42, 1.42, 0.1, 20), COLOR.sun, [0, 0.36, 0]]]), x, 0.32, -34);
      const flash = glow(0xfff0c0, 4, 0);
      flash.position.z = 1.8;
      g.add(flash);
      g.position.set(x, 2.1, -34);
      g.flash = flash;
      g.kick = 0;
      scene.add(g);
      return g;
    });
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  // --- launching

  #choose() {
    const t = this.time;
    const r = Math.random();
    // New ideas arrive one at a time so each can be explained.
    if (t > 11 && !this.seen.has('bomb')) return 'bomb';
    if (t > 21 && !this.seen.has('bolt')) return 'bolt';
    if (t > 11 && r < 0.17) return 'bomb';
    if (t > 21 && r < 0.4) return 'bolt';
    return r > 0.92 ? 'gold' : 'ball';
  }

  #aimPoint() {
    let best = null;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(rand(-1.25, 1.25), rand(0.85, 2.3), STRIKE_Z);
      const gap = Math.min(9, ...this.recent.map((q) => q.distanceTo(p)));
      if (!best || gap > best.gap) best = { p, gap };
      if (gap > 1.1) break;
    }
    this.recent.push(best.p);
    if (this.recent.length > 2) this.recent.shift();
    return best.p;
  }

  launch(kind = this.#choose()) {
    if (!this.seen.has(kind)) {
      this.seen.add(kind);
      const words = {
        ball: 'Swing through the balls',
        bomb: 'Leave the bombs alone',
        bolt: 'Hold the blade in the way of the bolts',
        gold: 'Gold ball! Worth 50',
      };
      this.hud.caption(words[kind]);
    }
    const machine = pick(this.machines);
    const from = machine.position.clone().add(new THREE.Vector3(0, 0, 1.6));
    const to = this.#aimPoint();
    const thing = { kind, from, to, age: 0, spin: new THREE.Vector3().randomDirection() };
    const pace = 1 - 0.3 * Math.min(1, this.time / 55);
    if (kind === 'bolt') {
      to.x *= 0.6;
      to.y = rand(1.2, 1.9);
      thing.r = 0.26;
      thing.flight = 1.5 * pace;
      thing.arc = 0;
      thing.mesh = new THREE.Mesh(this.boltShape, new THREE.MeshBasicMaterial({ color: 0xc9fbff, fog: false }));
      thing.mesh.add(glow(0x35e0ff, 1.8, 0.9));
      thing.mesh.lookAt(to.clone().sub(from));
    } else if (kind === 'bomb') {
      thing.r = 0.36;
      thing.flight = 1.9 * pace;
      thing.arc = 1.2;
      thing.mesh = new THREE.Mesh(this.sphere, new THREE.MeshLambertMaterial({ color: 0x120b2e }));
      thing.mesh.scale.setScalar(thing.r);
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.16, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xff1f3d, fog: false }));
      const band2 = band.clone();
      band2.rotation.y = Math.PI / 2;
      thing.halo = glow(0xff1f3d, 5.5, 0.85);
      thing.mesh.add(band, band2, thing.halo);
    } else {
      thing.skin = kind === 'gold' ? this.gold : pick(this.skins);
      thing.r = thing.skin.r;
      thing.flight = (kind === 'gold' ? 1.5 : 1.9) * pace;
      thing.arc = rand(0.8, 1.7);
      thing.mesh = new THREE.Mesh(this.sphere, new THREE.MeshLambertMaterial({ map: thing.skin.map }));
      thing.mesh.scale.setScalar(thing.r);
      if (kind === 'gold') thing.mesh.add(glow(COLOR.sun, 5, 0.7));
    }
    thing.mesh.position.copy(from);
    this.scene.add(thing.mesh);
    this.things.push(thing);
    thing.color = { bolt: 0x35e0ff, bomb: 0xff1f3d, gold: COLOR.sun }[kind] ?? thing.skin.juice;
    // A shadow on the floor shows how far away it is.
    if (kind !== 'bolt') {
      thing.spot = new THREE.Mesh(this.disc, new THREE.MeshBasicMaterial({ color: 0x07021c, transparent: true, opacity: 0.45, depthWrite: false }));
      this.scene.add(thing.spot);
    }
    machine.flash.material.opacity = 1;
    machine.kick = 1;
    this.jester.spit();
    this.sound.play('launch', 0.5);
    for (let i = 0; i < 7; i++) this.puffs.add(from, { v: [rand(-1.6, 1.6), rand(-0.6, 1.8), rand(2, 6)], life: rand(0.5, 0.9), from: 0.25, to: rand(0.6, 1.1), hot: 0xffffff, cold: 0xc9a8f0, drag: 3 });
  }

  // One of everything, so it can all be made ready before anyone plays.
  rehearse() {
    for (const kind of ['bolt', 'bomb', 'gold', 'ball']) this.launch(kind);
    for (const t of this.things) {
      t.mesh.position.set(0, 1.5, -2);
      if (t.kind === 'gold') this.#hit(t);
    }
  }

  // --- hitting

  // Compare on the flat screen: if it looks like a hit, it is a hit.
  #flat(v, out) {
    out.copy(v).project(this.camera);
    out.x *= this.camera.aspect;
    return out;
  }

  #touches(thing, steps) {
    const p = thing.mesh.position;
    if (p.z < -3.9 || p.z > 0.3) return false;
    const c = this.#flat(p, new THREE.Vector3());
    const reach = (thing.r / ((this.camera.position.z - p.z) * Math.tan(Math.PI / 6)))
      * (thing.kind === 'bomb' ? 0.8 : thing.kind === 'bolt' ? 1.9 : 1.3);
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 1; i <= steps; i++) {
      this.#flat(a.lerpVectors(this.oldHand, this.hand, i / steps), a);
      this.#flat(b.lerpVectors(this.oldTip, this.tip, i / steps), b);
      if (segmentDistance(c.x, c.y, a.x, a.y, b.x, b.y) < reach) return true;
    }
    return false;
  }

  #cut(thing) {
    const at = thing.mesh.position;
    const edge = this.tip.clone().sub(this.hand).normalize();
    const sweep = this.tip.clone().sub(this.oldTip);
    const normal = edge.clone().cross(sweep);
    if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
    normal.normalize();
    const drift = sweep.normalize().multiplyScalar(1.5);
    for (const side of [1, -1]) {
      const g = new THREE.Group();
      g.add(
        new THREE.Mesh(this.half, new THREE.MeshLambertMaterial({ map: thing.skin.map, side: THREE.DoubleSide })),
        new THREE.Mesh(this.cap, new THREE.MeshBasicMaterial({ color: thing.skin.inside, side: THREE.DoubleSide })),
      );
      g.scale.setScalar(thing.r);
      g.position.copy(at);
      const n = normal.clone().multiplyScalar(side);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      this.scene.add(g);
      this.pieces.push({
        mesh: g, life: 1.1, spin: new THREE.Vector3().randomDirection(),
        v: n.multiplyScalar(1.9).add(drift).add(new THREE.Vector3(0, 1.2, -1)),
      });
    }
  }

  #drop(thing) {
    this.scene.remove(thing.mesh);
    thing.mesh.traverse((o) => o.material?.dispose());
    if (thing.spot) { this.scene.remove(thing.spot); thing.spot.material.dispose(); }
    thing.gone = true;
  }

  // Which way the blade is moving across the screen, in radians.
  #slant() {
    const a = this.#flat(this.oldTip, new THREE.Vector3()), b = this.#flat(this.tip, new THREE.Vector3());
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  // The show put on for each new streak level.
  #levelUp() {
    this.sound.play('levelup');
    this.fair.cheer(1);
    this.jester.wow();
    this.floor.ripple.value = 0;
    this.flashes.show('ring', new THREE.Vector3(0, 2.4, -14), this.gear.color, 15, { life: 0.8 });
    for (const x of [-3, 3]) this.paper.burst(new THREE.Vector3(x, 0.4, -4), CANDY, 60, { v: new THREE.Vector3(-x * 0.5, 7.5, 0.6), speed: 3.4, life: 2.6, size: 0.24, gravity: 6, drag: 0.9, spin: 7 });
    for (let i = 0; i < 4; i++) this.fair.firework(rand(-34, 34), rand(24, 40), -80);
  }

  #hit(thing) {
    const { tally, sound, hud, buzz, flashes, gear } = this;
    const at = thing.mesh.position.clone();
    if (thing.kind === 'bomb') {
      tally.lose(30);
      hud.pop('-30', at, this.camera, 'bad');
      hud.flash('bad');
      sound.play('boom');
      buzz([60, 40, 160]);
      this.sparks.burst(at, 0xffb02e, { count: 60, speed: 8, size: 0.11 });
      flashes.show('star', at, 0xffa030, 3.6, { life: 0.3, turn: rand(0, 6) });
      flashes.show('ring', at, 0xff5d3b, 5, { life: 0.5 });
      for (let i = 0; i < 26; i++) {
        const d = new THREE.Vector3().randomDirection().multiplyScalar(rand(1.5, 4.5));
        this.puffs.add(at, { v: [d.x, d.y + 0.8, d.z - 2.5], life: rand(0.5, 1.1), from: 0.08, to: rand(0.25, 0.6), hot: 0xffc040, cold: 0x4a2f6a, drag: 3 });
      }
      this.jester.laugh();
      sound.play('laugh');
      this.shake = 1;
      return this.#drop(thing);
    }
    if (thing.kind === 'bolt') {
      const won = tally.hit(15);
      hud.pop(`+${won}`, at, this.camera, 'good');
      sound.play('block');
      buzz(35);
      this.sparks.burst(at, 0xc9fbff, { count: 26, speed: 7, size: 0.06 });
      flashes.show('star', at, 0x35e0ff, 2.6, { life: 0.22, turn: rand(0, 6) });
      flashes.show('ring', at, 0x9ff4ff, 3.4, { life: 0.35 });
      this.shake = Math.max(this.shake, 0.2);
      this.#cheer();
      thing.back = pick(this.machines).position.clone().sub(at).normalize().multiplyScalar(38);
      thing.mesh.lookAt(at.clone().add(thing.back));
      thing.age = 0;
      return;
    }
    const gold = thing.kind === 'gold';
    const won = tally.hit(gold ? 50 : 10);
    hud.pop(`+${won}`, at, this.camera, gold ? 'gold' : 'good');
    sound.play(gold ? 'bonus' : 'slice', tally.streak % 13);
    buzz(gold ? [25, 30, 50] : 25);
    const slant = this.#slant(), big = gold ? 1.2 : 1;
    flashes.show('slash', at, gold ? COLOR.sun : gear.color, 3.1 * big, { turn: slant, life: 0.26 });
    flashes.show('ring', at, thing.color, 2 * big, { life: 0.36 });
    if (gold) flashes.show('star', at, COLOR.sun, 2.4, { life: 0.3, turn: rand(0, 6) });
    const push = this.tip.clone().sub(this.oldTip).setLength(2.4);
    this.sparks.burst(at, thing.skin.inside, { count: gold ? 26 : 12, speed: 5, push });
    this.juice.burst(at, [thing.color, thing.skin.inside, thing.color], gold ? 30 : 18, { v: push.clone().add(new THREE.Vector3(0, 1.4, 0)), speed: 3.2, life: 0.8, size: 0.17, gravity: 9, spin: 1 });
    this.motes.burst(at, this.spirit.colors, gold ? 34 : 16, { ...this.spirit, v: push, speed: 3.4, life: 0.8, size: this.spirit.size * 1.5, drag: 2 });
    this.slow = Math.max(this.slow, gold ? 0.32 : 0.045);
    this.shake = Math.max(this.shake, gold ? 0.3 : 0.1);
    this.floor.ripple.value = 0;
    this.#cheer(gold ? 0.7 : 0.2);
    this.#cut(thing);
    this.#drop(thing);
  }

  #cheer(amount = 0.25) {
    this.fair.cheer(amount);
    if (this.tally.times > this.level) this.#levelUp();
    this.level = this.tally.times;
  }

  #passed(thing) {
    if (thing.kind === 'bolt') {
      this.tally.lose(10);
      this.hud.flash('bad');
      this.sound.play('hurt');
      this.buzz(180);
      this.shake = 0.6;
    } else if (thing.kind !== 'bomb') {
      this.tally.miss();
    }
    this.#drop(thing);
  }

  // --- every frame

  frame(dt, pose, live) {
    // The hand swings around a shoulder, so the hilt moves as well as turning.
    // The blade sits a little above the line of the phone, as in a fist;
    // otherwise pointing at the screen would show it end-on.
    const [x, y, z] = pose.dir;
    const level = Math.hypot(x, z);
    this.lift.setFromAxisAngle(this.across.set(-z, 0, x).divideScalar(level || 1), LIFT * level);
    this.hand.set(0.55 * x, 1.02 + 0.32 * y, -0.5 + 0.3 * z);
    this.sword.position.copy(this.hand);
    this.sword.quaternion.fromArray(pose.quat).premultiply(this.lift);
    this.tip.set(x, y, z).applyQuaternion(this.lift).multiplyScalar(BLADE).add(this.hand);
    if (!this.oldHand) { this.oldHand = this.hand.clone(); this.oldTip.copy(this.tip); }

    const steps = clamp(Math.ceil(this.tip.distanceTo(this.oldTip) / 0.12), 1, 10);
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 1; i <= Math.min(steps, 5); i++) {
      const k = i / Math.min(steps, 5);
      a.lerpVectors(this.oldHand, this.hand, k).lerp(b.lerpVectors(this.oldTip, this.tip, k), 0.35);
      this.trail.push(a, b);
    }
    for (let i = 1; i <= Math.min(steps, 3); i++) {
      const k = i / Math.min(steps, 3);
      a.lerpVectors(this.oldHand, this.hand, k).lerp(b.lerpVectors(this.oldTip, this.tip, k), 0.93);
      this.edge.push(a, b);
    }
    this.level = Math.min(this.level, this.tally.times);
    this.power = ease(this.power ?? 1, 1 + 0.45 * (this.tally.times - 1), 5, dt);
    this.aura.value = this.power + 0.15 * Math.sin(performance.now() / 90) * (this.power - 1);
    this.trail.mesh.material.color.setScalar(0.85 + 0.3 * this.power);
    this.trail.draw();
    this.edge.draw();
    // Bits of ice, flame, stars and so on come off the blade, more so in a swing.
    this.shed += dt * (12 + 130 * clamp((pose.speed - 2) / 9, 0, 1)) * this.power;
    const drift = this.tip.clone().sub(this.oldTip).multiplyScalar(0.12 / Math.max(dt, 0.004));
    if (drift.length() > 3) drift.setLength(3);
    while (this.shed > 1) {
      this.shed--;
      const k = rand(0.25, 1), w = Math.random();
      a.lerpVectors(this.oldHand, this.oldTip, k).lerp(b.lerpVectors(this.hand, this.tip, k), w);
      this.motes.add(a, pick(this.spirit.colors), { ...this.spirit, v: drift, speed: 0.4, life: 0.65, drag: 1.5 });
    }
    this.sound.setLoop(pose.speed / 16);
    const swinging = pose.speed > SWING;
    if (swinging && !this.swinging && pose.speed > 5) this.sound.play('swing');
    this.swinging = swinging;

    if (live) {
      this.time += dt;
      if (this.time > this.nextAt && this.time < Blade.seconds - 1.6) {
        this.launch();
        this.nextAt = this.time + rand(0.85, 1.15) * (1.15 - 0.6 * Math.min(1, this.time / 50));
      }
    }
    // Everything that flies slows down for a moment after a good hit.
    const real = dt;
    if (this.slow > 0) { this.slow -= dt; dt *= 0.3; }
    for (const t of this.things) {
      t.age += dt;
      const p = t.mesh.position;
      if (t.back) {
        p.addScaledVector(t.back, dt);
        this.wake.add(p, 0x35e0ff, { speed: 0.3, life: 0.4, size: 0.5 });
        if (p.z < -36) { // straight back into the jester's mouth
          this.sparks.burst(p, 0xc9fbff, { count: 30, speed: 12, size: 0.3 });
          this.flashes.show('star', p, 0x35e0ff, 11, { life: 0.35, turn: rand(0, 6) });
          this.jester.ouch();
          this.sound.play('distant', 0.5);
          this.#drop(t);
        }
        continue;
      }
      const u = t.age / t.flight;
      p.lerpVectors(t.from, t.to, u);
      p.y += t.arc * 4 * u * (1 - u);
      if (t.kind !== 'bolt') t.mesh.rotateOnAxis(t.spin, dt * 4);
      if ((t.puff = (t.puff ?? 0) + dt * 34) > 1) {
        t.puff = 0;
        if (p.z < -2.4) this.wake.add(p, t.color, { speed: 0.15, life: 0.45, size: t.r * 1.5, grow: -0.6 });
      }
      if (t.spot) { t.spot.position.set(p.x, 0.03, p.z); t.spot.scale.setScalar(t.r * (1.5 - 0.12 * p.y)); }
      if (t.halo) t.halo.material.opacity = 0.6 + 0.35 * Math.sin(t.age * 18);
      if (live && (swinging || t.kind === 'bolt') && this.#touches(t, steps)) this.#hit(t);
      else if (p.z > 0.6) { if (live) this.#passed(t); else this.#drop(t); }
    }
    this.things = this.things.filter((t) => !t.gone);

    for (const c of this.pieces) {
      c.life -= dt;
      c.v.y -= GRAVITY * dt;
      c.mesh.position.addScaledVector(c.v, dt);
      c.mesh.rotateOnAxis(c.spin, dt * 5);
      if (c.life <= 0) {
        this.scene.remove(c.mesh);
        c.mesh.traverse((o) => o.material?.dispose());
      }
    }
    this.pieces = this.pieces.filter((c) => c.life > 0);
    for (const m of this.machines) {
      m.flash.material.opacity *= Math.exp(-7 * dt);
      m.kick *= Math.exp(-6 * dt);
      m.position.z = -34 - m.kick * 0.9;
      m.scale.set(1 + m.kick * 0.12, 1 + m.kick * 0.12, 1 - m.kick * 0.15);
    }
    for (const e of [this.sparks, this.puffs, this.motes, this.juice, this.paper, this.wake]) e.update(dt);
    dt = real;
    this.flashes.update(dt);
    this.floor.time.value += dt;
    this.floor.joy.value = this.fair.joy;
    this.floor.ripple.value += dt * 1.3;
    this.fair.update(dt, this.camera);
    this.jester.update(dt, x * 1.4, y * 1.6);

    this.shake *= Math.exp(-6 * dt);
    this.camera.position.set(rand(-1, 1) * this.shake * 0.1, 1.65 + rand(-1, 1) * this.shake * 0.1, 1.4);
    this.oldHand.copy(this.hand);
    this.oldTip.copy(this.tip);
  }
}
