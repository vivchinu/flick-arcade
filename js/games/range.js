// Range: a steampunk duck shoot. Ducks glide between rolling waves; point the
// phone and tap to shoot. Spare the teddy bears, pop the balloons.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { COLOR, Sparks, Tally, clamp, ease, glow, pick, rand } from '../kit.js';
import { Fair, Bulbs, CANDY, lawn } from '../fair.js';
import { Flashes, Motes } from '../fx.js';
import { quality } from '../quality.js';

const YAW = 0.38, PITCH = 0.24; // how far to turn the phone to reach the screen edge
const CLIP = 8;
const BIG = 5; // the stall model is enlarged this much
const FOV = 48;

// Everything below is measured in the stall model's own units: x runs to the
// player's left, y up, and the player stands at negative z.
const POND = { left: -0.08, right: -1.35, low: 0.72, high: 1.42, front: -0.42, middle: -0.715 };
const DUCK = 1.22; // ducks are drawn this much bigger than in the model
const ROWS = [
  { z: -0.125, y: 0.975 },
  { z: -0.205, y: 0.895 },
  { z: -0.28, y: 0.815 },
];

let stall = null; // the loaded model, kept between games
let loading = null;

// The stall has 40,000 triangles, too many to try one by one for every shot.
// Sorted into small boxes, a shot only has to look inside the few it crosses.
function boxUp(geo) {
  const at = geo.attributes.position, index = geo.index.array, boxes = new Map(), v = new THREE.Vector3();
  geo.computeBoundingBox();
  const { min } = geo.boundingBox, size = geo.boundingBox.getSize(new THREE.Vector3());
  const cell = Math.max(size.x, size.y, size.z) / 12;
  for (let i = 0; i < index.length; i += 3) {
    v.set(0, 0, 0);
    for (let k = 0; k < 3; k++) { v.x += at.getX(index[i + k]) / 3; v.y += at.getY(index[i + k]) / 3; v.z += at.getZ(index[i + k]) / 3; }
    const key = v.sub(min).divideScalar(cell).floor().toArray().join();
    if (!boxes.has(key)) boxes.set(key, []);
    boxes.get(key).push(index[i], index[i + 1], index[i + 2]);
  }
  return [...boxes.values()].map((list) => {
    const g = new THREE.BufferGeometry().setAttribute('position', at).setIndex(list);
    g.boundingBox = new THREE.Box3();
    for (const n of list) g.boundingBox.expandByPoint(v.fromBufferAttribute(at, n));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    return g;
  });
}
const probe = new THREE.Mesh();
function feelBoxes(caster, hits) {
  probe.material = this.material;
  probe.matrixWorld = this.matrixWorld;
  const from = hits.length;
  for (const box of this.geometry.userData.boxes) { probe.geometry = box; probe.raycast(caster, hits); }
  for (let i = from; i < hits.length; i++) hits[i].object = this;
}

function readStall(gltf) {
  const part = (name, x, y, z) => {
    const node = gltf.scene.getObjectByName(name);
    const mesh = node.isMesh ? node : node.children.find((c) => c.isMesh);
    mesh.updateWorldMatrix(true, false);
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).translate(x, y, z);
    node.removeFromParent();
    return { geo, paint: mesh.material };
  };
  // Simple shading suits the painted look, and is far quicker on a laptop.
  const plain = new Map();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (!plain.has(m)) {
      plain.set(m, new THREE.MeshLambertMaterial({
        map: m.map, color: m.color, emissive: m.emissive, emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity,
        alphaTest: m.alphaTest, side: m.side, vertexColors: m.vertexColors,
      }));
    }
    o.material = plain.get(m);
  });
  gltf.scene.updateMatrixWorld(true);
  const duck = part('duckk1', 0.519, -0.861, 0.1235); // centred on its bullseye
  part('duckk', 0, 0, 0);
  part('duckk2', 0, 0, 0);
  const bear = part('Bear', 0, 0, 0), balloon = part('Balloon', 0, 0, 0);
  bear.geo.rotateY(-Math.PI / 2); // face the player
  const clip = gltf.animations[0];
  clip.tracks = clip.tracks.filter((t) => !t.name.startsWith('duck'));
  gltf.scene.traverse((o) => {
    o.userData.shared = true; // outlives any one game
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    if (o.geometry.index.count > 6000) o.geometry.userData.boxes = boxUp(o.geometry);
  });
  // Ducks waiting their turn must not show past the posts beside the pond.
  const edge = (3.72).toFixed(2);
  duck.paint = duck.paint.clone();
  duck.paint.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying float wide;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\nwide = (modelMatrix * vec4(transformed, 1.)).x;');
    s.fragmentShader = s.fragmentShader.replace('void main() {', `varying float wide;\nvoid main() {\nif (abs(wide) > ${edge}) discard;`);
  };
  // The golden duck flies, so it has no stick.
  const flyer = duck.geo.clone(), at = flyer.attributes.position, keep = [], index = flyer.index.array;
  for (let i = 0; i < index.length; i += 3) {
    if ([0, 1, 2].every((k) => at.getY(index[i + k]) > -0.13)) keep.push(index[i], index[i + 1], index[i + 2]);
  }
  flyer.setIndex(keep);
  const gold = duck.paint.clone();
  gold.onBeforeCompile = () => {};
  gold.emissive.set(0xffb020);
  gold.emissiveIntensity = 0.75;
  return { scene: gltf.scene, clip, duck, flyer, gold, bear, balloon };
}

export default class Range {
  static seconds = 60;
  static prepare() {
    loading ??= new GLTFLoader().loadAsync('models/stall.glb').then((gltf) => { stall = readStall(gltf); });
    loading.catch(() => { loading = null; }); // so a later try can succeed
    return loading;
  }
  tally = new Tally();

  constructor({ sound, hud, buzz, gear }) {
    Object.assign(this, { sound, hud, buzz, gear });
    this.wet = gear.id === 'water';
    const scene = (this.scene = new THREE.Scene());
    scene.fog = new THREE.Fog(0x8a4aa0, 45, 150);
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 260);
    this.#buildStall();
    this.#buildFair();
    this.sparks = new Sparks(scene);
    this.feathers = new Motes(scene, 'feather', { max: 160, glow: false });
    this.drops = new Motes(scene, 'drop', { max: 260, glow: false });
    this.stars = new Motes(scene, 'twinkle', { max: 200 });
    this.flashes = new Flashes(scene, this.camera);
    this.#buildGun();

    this.targets = [];
    this.tracers = [];
    this.time = 0;
    this.flown = 0; // how far the opening camera move has got
    this.spin = 1; // how fast the machinery turns
    this.nextIn = 0;
    this.ammo = CLIP;
    this.reloading = 0;
    this.raised = false;
    this.kick = 0;
    this.aim = new THREE.Vector2();
    this.trace = []; // recent aim, to undo the jerk of tapping
    this.seen = new Set();
    this.#showAmmo();
    hud.cross(true);
  }

  #buildStall() {
    const { scene } = this;
    const g = (this.stall = new THREE.Group());
    g.scale.setScalar(BIG);
    g.rotation.y = Math.PI;
    g.position.x = POND.middle * BIG;
    this.model = stall.scene.clone(true);
    this.model.traverse((o) => { if (o.geometry?.userData.boxes) o.raycast = feelBoxes; });
    g.add(this.model);
    scene.add(g);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.mixer.clipAction(stall.clip).play();

    // Marquee bulbs round the pond.
    const { left, right, low, high } = POND;
    const row = (n, a, b) => Array.from({ length: n }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / (n - 1), a[1] + ((b[1] - a[1]) * i) / (n - 1), -0.5]);
    const sides = [
      row(19, [left, high + 0.075], [right, high + 0.075]), row(8, [right - 0.075, high - 0.03], [right - 0.075, low + 0.03]),
      row(19, [right, low - 0.045], [left, low - 0.045]), row(8, [left + 0.06, low + 0.03], [left + 0.06, high - 0.03]),
    ];
    // Feel for the timber behind each row, so the bulbs sit on its surface.
    stall.bulbDepths ??= sides.map((side) => {
      g.updateMatrixWorld(true);
      const feel = new THREE.Raycaster();
      feel.far = 0.45 * BIG;
      const depths = side.map((p) => {
        feel.set(g.localToWorld(new THREE.Vector3(p[0], p[1], -0.72)), new THREE.Vector3(0, 0, -1));
        return feel.intersectObject(this.model, true)[0]?.distance ?? 1.1;
      }).sort((a, b) => a - b);
      return -0.72 + depths[depths.length >> 1] / BIG - 0.012;
    });
    sides.forEach((side, i) => side.forEach((p) => { p[2] = stall.bulbDepths[i]; }));
    this.bulbs = new Bulbs(g, sides.flat(), { size: 0.016, colors: [COLOR.sun, 0xff5fa2, 0xffffff], beat: 6 });

    scene.add(new THREE.HemisphereLight(0xffe6f2, 0x7a5a8a, 1.9));
    const key = new THREE.DirectionalLight(0xffdcae, 2.6);
    key.position.set(9, 17, 20);
    key.castShadow = !quality.lite;
    Object.assign(key.shadow.camera, { left: -18, right: 18, top: 20, bottom: -8, near: 1, far: 60 });
    key.shadow.mapSize.set(1536, 1536);
    key.shadow.normalBias = 0.05;
    // Only the ducks move, so redrawing the shadows now and then is enough.
    key.shadow.autoUpdate = false;
    this.key = key;
    this.tick = 0;
    scene.add(key, key.target);
    const lamp = new THREE.PointLight(0xffc27a, 30, 14, 1.6); // lights the ducks up
    lamp.position.set(POND.middle, 1.36, -0.62);
    g.add(lamp);
  }

  #buildFair() {
    const f = (this.fair = new Fair(this.scene, { colors: { low: 0xff7a8a, haze: 0xffa977 } }));
    const grass = new THREE.Mesh(new THREE.CircleGeometry(170, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: lawn() }));
    grass.position.y = -0.12;
    grass.receiveShadow = true;
    this.scene.add(grass);
    f.wheel(24, -40, 15, -0.2);
    f.tent(-27, -34, 1.6, COLOR.flag);
    f.tent(-50, -24, 1.4, 0x2b9fd4);
    f.tent(52, -30, 1.7, 0x8f7bff);
    f.coaster([[-60, 9, -62], [-38, 22, -66], [-18, 7, -60], [2, 26, -68], [22, 8, -62], [46, 19, -66], [62, 7, -76], [20, 5, -84], [-30, 12, -84]]);
    f.airBalloon(-17, 27, -38, 1.5, COLOR.sun, COLOR.flag);
    f.airBalloon(9, 34, -52, 1.3, 0x35e0ff, 0xffffff);
    f.airBalloon(40, 25, -46, 1.2, 0xff5fa2, 0xffffff);
    [[-23, 2, 0.9, 0x2bd4c8], [-29, -8, 1.1, 0xff5fa2], [25, 2, -0.9, COLOR.sun], [31, -9, -1.1, 0x8f7bff]].forEach(([x, z, turn, c]) => f.booth(x, z, turn, c, 1.5));
    f.string([-24, 9, 6], [-7, 11.5, -4], 1.6);
    f.string([7, 11.5, -4], [26, 9, 6], 1.6);
    f.crowd(Array.from({ length: 26 }, (_, i) => { const side = i % 2 ? 1 : -1; return [side * rand(15, 24), 0, rand(3, 13), -side * rand(1.9, 2.5)]; }));
  }

  #buildGun() {
    const g = (this.gun = new THREE.Group());
    this.flash = glow(this.gear.color, 0.4, 0);
    this.flash.position.copy(this.gear.muzzle);
    g.add(this.gear.root, this.flash);
    this.camera.add(g);
    this.scene.add(this.camera);
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    // Close enough that the pond is big, far enough that all of it shows.
    const slope = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.back = Math.max(1.62, 1.42 / (slope * aspect));
    this.wide = (this.back * slope * aspect) / 2;
  }

  // Opens on the whole stall, then moves in to the pond.
  #moveCamera(dt) {
    this.flown = Math.min(1, this.flown + dt / 3.3);
    const k = THREE.MathUtils.smootherstep(this.flown, 0, 1);
    const local = (x, y, z) => this.stall.localToWorld(new THREE.Vector3(x, y, z));
    this.stall.updateMatrixWorld();
    this.camera.position.copy(local(0.5 + (POND.middle - 0.5) * k, 2.5 - 1.34 * k, POND.front - 9.6 + (9.6 - this.back) * k));
    this.camera.lookAt(local(-0.1 + (POND.middle + 0.1) * k, 1.75 - 0.65 * k, 0));
    this.camera.updateMatrixWorld();
  }

  #showAmmo() {
    this.hud.gauge(this.reloading > 0 ? 'Reloading' : this.ammo ? 'Shots' : 'Flick up to reload',
      this.ammo / CLIP, CLIP);
  }

  // --- targets

  #tell(kind) {
    if (this.seen.has(kind)) return;
    this.seen.add(kind);
    this.hud.caption({
      duck: 'Shoot the ducks. Bullseyes score double',
      gold: 'Golden duck! Worth 100',
      bear: "Don't shoot the teddy bears",
      balloon: 'Pop the balloons',
    }[kind]);
  }

  // One of everything, so it can all be made ready before anyone plays.
  rehearse() {
    for (const kind of ['duck', 'gold', 'bear', 'balloon', 'balloon']) this.popUp(kind);
    const at = new THREE.Vector3(0, 5, 0);
    for (const o of this.targets.slice(0, 4)) this.#score({ o, quality: 2 }, at);
    this.#tracer(at);
  }

  #choose() {
    const t = this.time, r = Math.random();
    // New ideas arrive one at a time so each can be explained.
    let kind = 'duck';
    if (t > 6 && (!this.seen.has('balloon') || r < 0.16)) kind = 'balloon';
    else if (t > 13 && (!this.seen.has('bear') || r < 0.3)) kind = 'bear';
    else if (t > 19 && (!this.seen.has('gold') || r < 0.38)) kind = 'gold';
    const rare = kind === 'bear' || kind === 'gold';
    return rare && this.targets.some((o) => o.kind === kind) ? 'duck' : kind;
  }

  popUp(kind = this.#choose()) {
    const t = this.time;
    this.#tell(kind);

    const root = new THREE.Group(), o = { kind, root, age: 0, phase: rand(0, 6) };
    const mesh = (geo, paint) => { const m = new THREE.Mesh(geo, paint); m.userData.shared = true; m.castShadow = true; root.add(m); return m; };
    if (kind === 'duck') {
      const pace = 1 + 0.75 * Math.min(1, t / 50);
      // Use the row whose last duck has got furthest away from the edge.
      const free = ROWS.map((row, i) => {
        const mine = this.targets.filter((a) => a.row === row && !a.hit);
        const way = mine.length ? mine[0].way : (i % 2 ? 1 : -1) * (Math.random() < 0.8 ? 1 : -1);
        const gone = Math.min(9, ...mine.map((a) => Math.abs(a.x - (way < 0 ? POND.left + 0.25 : POND.right - 0.25))));
        return { row, way, gone, speed: mine[0]?.speed };
      }).filter((a) => a.gone > 0.5);
      if (!free.length) return;
      const { row, way, speed } = pick(free);
      Object.assign(o, { row, way, speed: speed ?? rand(0.24, 0.36) * pace, x: way < 0 ? POND.left + 0.25 : POND.right - 0.25 });
      mesh(stall.duck.geo, stall.duck.paint).position.y = 0.09;
      root.scale.set(DUCK, DUCK, DUCK);
      if (way > 0) root.rotation.y = Math.PI;
    } else if (kind === 'gold') {
      const way = pick([-1, 1]);
      Object.assign(o, { way, speed: 1.05, x: POND.middle - way * (this.wide + 0.2) });
      mesh(stall.flyer, stall.gold);
      root.scale.setScalar(DUCK * 0.95);
      if (way > 0) root.rotation.y = Math.PI;
      root.add(Object.assign(glow(COLOR.sun, 0.62, 0.55), { renderOrder: -1 }));
    } else if (kind === 'bear') {
      const row = pick(ROWS.slice(0, 2));
      Object.assign(o, { x: rand(POND.right + 0.2, POND.left - 0.2), z: row.z - 0.035, base: row.y - 0.3, stay: 3 });
      mesh(stall.bear.geo, stall.bear.paint);
      root.scale.setScalar(0.56);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.05, 8, 20).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xff5fa2 }));
      ring.position.y = 0.42;
      root.add(ring);
    } else {
      const color = pick([0xff4d5a, 0xffc72c, 0x2bd4c8, 0xff5fa2, 0x8f7bff]);
      Object.assign(o, { color, x: POND.middle + rand(-0.86, 0.86) * Math.min(this.wide * 0.82, 1.3), z: -0.86, speed: rand(0.26, 0.4) });
      const m = mesh(stall.balloon.geo, new THREE.MeshPhongMaterial({ color, emissive: color, emissiveIntensity: 0.25, shininess: 90, flatShading: false }));
      m.userData.shared = false;
      m.userData.keepShape = true;
      const thread = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.42, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      thread.position.y = -0.4;
      root.add(thread);
      root.scale.setScalar(0.62);
    }
    this.stall.add(root);
    this.targets.push(o);
    this.#place(o, 0);
  }

  #place(o, dt) {
    const p = o.root.position;
    o.age += dt;
    if (o.kind === 'duck') {
      o.x += o.way * o.speed * dt;
      p.set(o.x, o.row.y - 0.09 * DUCK + Math.sin(o.age * 2.6 + o.phase) * 0.022, o.row.z);
      o.root.rotation.z = Math.sin(o.age * 2.6 + o.phase + 1) * 0.09;
      if (o.hit) { // knocked flat, then sinks
        o.fall += dt;
        o.root.rotation.x = Math.min(1.5, o.fall * 9) * (o.way > 0 ? -1 : 1);
        p.y -= Math.max(0, o.fall - 0.2) * 0.9;
        o.gone = o.fall > 0.6;
      } else o.gone = o.x < POND.right - 0.28 || o.x > POND.left + 0.28;
    } else if (o.kind === 'gold') {
      if (o.hit) { // spirals away
        o.fall += dt;
        o.root.rotation.z += dt * 16;
        o.root.scale.multiplyScalar(Math.exp(-3 * dt));
        p.y += dt * 0.8;
        o.gone = o.fall > 0.7;
        return;
      }
      o.x += o.way * o.speed * dt;
      p.set(o.x, 1.3 + Math.sin(o.age * 5) * 0.09, -0.62);
      o.root.rotation.z = Math.cos(o.age * 5) * 0.2 * -o.way;
      this.stars.add(this.stall.localToWorld(p.clone()), pick([COLOR.sun, 0xffffff]), { speed: 0.8, life: 0.7, size: 0.5, gravity: 1 });
      o.gone = Math.abs(o.x - POND.middle) > this.wide + 0.35;
    } else if (o.kind === 'bear') {
      const up = o.hit ? 0 : Math.min(1, o.age / 0.35, (o.stay - o.age) / 0.35);
      o.lift = ease(o.lift ?? 0, Math.max(0, up), 14, dt);
      p.set(o.x + Math.sin(o.age * 1.2) * 0.05, o.base - 0.34 * (1 - o.lift) + Math.sin(o.age * 3) * 0.012, o.z);
      o.root.rotation.z = Math.sin(o.age * 3.4) * 0.1;
      o.gone = o.age > o.stay + 0.3 || (o.hit && o.lift < 0.05);
    } else {
      if (o.hit) { o.gone = true; return; }
      p.set(o.x + Math.sin(o.age * 1.7 + o.phase) * 0.05, 0.42 + o.age * o.speed, o.z);
      o.root.rotation.z = Math.sin(o.age * 1.7 + o.phase) * 0.12;
      o.gone = p.y > 2.1;
    }
  }

  // How well a shot crossing the target's plane hit it: 0 missed, 1 hit, 2 bullseye.
  #judge(o, at) {
    const p = o.root.position, x = (at.x - p.x), y = at.y - p.y;
    if (o.kind === 'bear') return Math.abs(x) < 0.085 && y > 0.2 && y < 0.43 ? 1 : 0;
    if (o.kind === 'balloon') return Math.hypot(x / 0.13, y / 0.155) < 1 ? 1 : 0;
    const s = o.root.scale.y, up = y - (o.kind === 'duck' ? 0.09 * s : 0);
    if (Math.hypot(x, up) < 0.062 * s) return 2;
    const body = Math.hypot(x / (0.165 * s), up / (0.105 * s)) < 1;
    const head = Math.hypot(x - o.way * 0.085 * s, up - 0.15 * s) < 0.085 * s;
    return body || head ? 1 : 0;
  }

  // --- shooting

  #shoot() {
    if (this.reloading > 0) return;
    if (!this.ammo) return this.sound.play('empty');
    this.ammo--;
    this.sound.play(this.wet ? 'squirt' : 'shot');
    this.gear.fire();
    this.kick = 1;
    this.flash.material.opacity = this.wet ? 0.4 : 1;
    const now = performance.now();
    const aim = this.trace.find((s) => now - s.at >= 50)?.p ?? this.aim;
    const caster = new THREE.Raycaster();
    caster.setFromCamera(aim, this.camera);

    // Work in the stall's own space, where every target faces the player.
    const from = this.stall.worldToLocal(caster.ray.origin.clone());
    const dir = this.stall.worldToLocal(caster.ray.origin.clone().add(caster.ray.direction)).sub(from);
    const cross = (z) => from.clone().addScaledVector(dir, (z - from.z) / dir.z);
    const gap = cross(POND.front);
    const open = gap.x < POND.left && gap.x > POND.right && gap.y > POND.low && gap.y < POND.high;
    let best = null;
    for (const o of this.targets) {
      if (o.hit || (!open && (o.kind === 'duck' || o.kind === 'bear'))) continue;
      const z = o.root.position.z, at = cross(z), quality = this.#judge(o, at);
      if (quality && (!best || z < best.z)) best = { o, z, quality, at };
    }
    let end, struck = null;
    if (best) end = this.stall.localToWorld(best.at.clone());
    else {
      struck = caster.intersectObject(this.model, true)[0];
      end = struck?.point ?? caster.ray.at(60, new THREE.Vector3());
    }
    this.#tracer(end);
    if (best) this.#score(best, end);
    else {
      this.tally.miss();
      const name = struck?.object.parent?.name ?? '';
      if (open && /^polySurface2/.test(name)) { // into the water
        this.drops.burst(end, [0x7ff0e6, 0xffffff, 0x35a8c8], 16, { v: new THREE.Vector3(0, 3.4, 1), speed: 1.6, life: 0.7, size: 0.24, gravity: 11 });
        this.sound.play('splash');
      } else {
        this.sparks.burst(end, 0xffe0a0, { count: 10, speed: 3, size: 0.05 });
        this.sound.play('ting');
        if (/^pCylinder/.test(name)) this.spin = 7; // set the gears whirring
      }
    }
    if (!this.ammo) this.reloading = 1.3;
    this.#showAmmo();
  }

  #tracer(end) {
    const from = this.flash.getWorldPosition(new THREE.Vector3());
    const thick = this.wet ? 0.06 : 0.025;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(thick, thick * 0.6, 1, 6).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: this.gear.color, transparent: true, fog: false }));
    beam.position.lerpVectors(from, end, 0.5);
    beam.scale.z = from.distanceTo(end);
    beam.lookAt(end);
    this.scene.add(beam);
    this.tracers.push({ mesh: beam, life: 0.1 });
    if (this.wet) this.drops.burst(end, [0x9fe8ff, 0xffffff], 14, { speed: 2.6, life: 0.6, size: 0.2, gravity: 9 });
  }

  #score({ o, quality }, at) {
    const { tally, hud, sound, buzz } = this;
    o.hit = true;
    o.fall = 0;
    if (o.kind === 'bear') {
      tally.lose(50);
      hud.pop('-50', at, this.camera, 'bad');
      hud.flash('bad');
      sound.play('wrong');
      buzz([80, 50, 80]);
      this.feathers.burst(at, [0xffffff, 0xf3e0c2], 14, { speed: 1.8, life: 1, size: 0.3, gravity: 2, drag: 1.5 });
      return;
    }
    const bull = quality === 2 && o.kind === 'duck', gold = o.kind === 'gold';
    const won = tally.hit(gold ? 100 : o.kind === 'balloon' ? 15 : bull ? 50 : 25);
    hud.pop(bull ? `+${won} Bullseye` : `+${won}`, at, this.camera, bull || gold ? 'gold' : 'good');
    buzz(bull || gold ? [20, 30, 40] : 25);
    const color = gold || bull ? COLOR.sun : o.color ?? 0xfff0b0;
    this.flashes.show('star', at, color, bull || gold ? 3.6 : 2.4, { turn: rand(0, 6), life: 0.24 });
    this.flashes.show('ring', at, color, bull || gold ? 4 : 2.6, { life: 0.4 });
    if (o.kind === 'balloon') {
      sound.play('pop', tally.streak % 13);
      this.sparks.burst(at, o.color, { count: 26, speed: 5, size: 0.13, gravity: 8 });
      this.feathers.burst(at, CANDY, 18, { speed: 3, life: 1.2, size: 0.16, gravity: 3, drag: 2 });
    } else {
      sound.play('quack', tally.streak % 13);
      sound.play(bull || gold ? 'bonus' : 'target', tally.streak % 13);
      this.feathers.burst(at, [0xffe04a, 0xfff3b0, 0xffffff], bull || gold ? 26 : 15, { v: new THREE.Vector3(0, 1.6, 1), speed: 2.6, life: 1.4, size: 0.34, gravity: 2.4, drag: 1.8 });
      this.drops.burst(at, [0x7ff0e6, 0xffffff], 10, { v: new THREE.Vector3(0, 3, 1), speed: 1.6, life: 0.7, size: 0.2, gravity: 11 });
      if (bull || gold) this.stars.burst(at, [COLOR.sun, 0xffffff], 16, { speed: 5, life: 0.7, size: 0.5, drag: 2 });
    }
    this.spin = Math.max(this.spin, bull || gold ? 6 : 3);
    this.fair.cheer(bull || gold ? 0.6 : 0.25);
    if (gold) for (let i = 0; i < 3; i++) this.fair.firework();
  }

  // --- every frame

  frame(dt, pose, live) {
    if (this.flown < 1 || this.back !== this.held) { this.#moveCamera(live ? 9 : dt); this.held = this.back; }
    if (this.tick++ % 4 === 0) this.key.shadow.needsUpdate = true;
    const lifted = pose.pitch > 0.62;
    if (lifted && !this.raised && this.ammo < CLIP && live) {
      this.reloading = Math.min(this.reloading || 0.25, 0.25);
      this.#showAmmo();
    }
    this.raised = lifted;
    pose.keepWithin(YAW, PITCH);
    this.aim.set(pose.yaw / YAW, pose.pitch / PITCH);
    this.trace.unshift({ at: performance.now(), p: this.aim.clone() });
    this.trace.length = Math.min(this.trace.length, 20);
    this.hud.cross(true, this.aim.x, this.aim.y);

    const shots = pose.takePresses();
    if (live) for (let i = 0; i < shots; i++) this.#shoot();
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) {
        this.reloading = 0;
        this.ammo = CLIP;
        this.sound.play('reload');
        this.buzz([15, 60, 25]);
        this.#showAmmo();
      }
    }

    if (live) this.time += dt;
    if ((this.nextIn -= dt) < 0 && this.time < Range.seconds - 1.2) { // ducks already swim during the countdown
      this.popUp();
      this.nextIn = rand(0.8, 1.2) * (0.72 - 0.34 * Math.min(1, this.time / 50));
    }
    for (const o of this.targets) {
      this.#place(o, dt);
      if (!o.gone) continue;
      this.stall.remove(o.root);
      o.root.traverse((m) => {
        if (m.userData.shared || !m.material) return;
        if (m.isMesh && !m.userData.keepShape) m.geometry.dispose();
        m.material.dispose();
      });
    }
    this.targets = this.targets.filter((o) => !o.gone);

    for (const b of this.tracers) {
      b.life -= dt;
      b.mesh.material.opacity = Math.max(0, b.life / 0.1);
      if (b.life <= 0) { this.scene.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); }
    }
    this.tracers = this.tracers.filter((b) => b.life > 0);
    this.spin = ease(this.spin, 1 + 0.5 * (this.tally.times - 1), 2, dt);
    this.mixer.update(dt * this.spin);
    this.bulbs.update(dt * this.spin);
    for (const e of [this.sparks, this.feathers, this.drops, this.stars, this.flashes]) e.update(dt);
    this.fair.update(dt, this.camera);

    this.kick *= Math.exp(-14 * dt);
    this.flash.material.opacity *= Math.exp(-30 * dt);
    const point = new THREE.Vector3(this.aim.x, this.aim.y, 0.98).unproject(this.camera);
    this.camera.worldToLocal(point);
    this.gun.position.set(0.18 + this.aim.x * 0.1, -0.3 + this.aim.y * 0.04, -0.74 + this.kick * 0.07);
    this.gear.update(dt);
    const to = point.sub(this.gun.position);
    this.gun.rotation.set(Math.atan2(to.y, Math.hypot(to.x, to.z)) + this.kick * 0.25 + (this.reloading ? 0.6 : 0),
      Math.atan2(-to.x, -to.z), 0, 'YXZ');
  }
}
