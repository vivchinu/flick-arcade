// The war zone below the Rings course, drawn like a comic at sunset: trenches,
// tanks, villages, smoke, flak, warships and shark-faced airships.
import * as THREE from 'three';
import { COLOR, Puffs, Sparks, clamp, fuse, glow, rand } from '../kit.js';
import { quality } from '../quality.js';
import { WORLD, craters, dice, ground, hash, inZone, mud, track, zones } from './land.js';

const SUN = new THREE.Vector3(0.62, 0.2, -0.76).normalize();
const HAZE = 0xf0a37c;
const cube = new THREE.BoxGeometry(1, 1, 1);
const tube = (r1, r2, h, n = 8) => new THREE.CylinderGeometry(r1, r2, h, n);
const ball = (n = 1) => new THREE.IcosahedronGeometry(1, n);

const NOISE = /* glsl */`
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

function sky() {
  const c = (hex) => ({ value: new THREE.Color(hex) });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1500, 40, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: SUN }, top: c(0x2f3b8f), mid: c(0x9a5fb0), low: c(0xff8f66), haze: c(HAZE), hot: c(0xffe2a0), time: { value: 0 } },
    vertexShader: 'varying vec3 dir; void main() { dir = position; gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.)).xyww; gl_Position.z *= .99999; }',
    fragmentShader: `${NOISE}
      uniform vec3 sun, top, mid, low, haze, hot; uniform float time; varying vec3 dir;
      void main() {
        vec3 d = normalize(dir); float h = d.y, near = dot(d, sun);
        vec3 c = mix(haze, low, smoothstep(.0, .1, h));
        c = mix(c, mid, smoothstep(.07, .34, h));
        c = mix(c, top, smoothstep(.28, .8, h));
        c += hot * pow(max(near, 0.), 7.) * .42;
        // Brushed bands of cloud, lit from below near the sun.
        vec2 p = d.xz / (h + .16);
        float n = noise(p * vec2(1.3, 3.6) + time * .008) * .6 + noise(p * vec2(3.1, 9.) - time * .012) * .4;
        float band = smoothstep(.52, .6, n) * smoothstep(.015, .1, h) * (1. - smoothstep(.45, .8, h));
        c = mix(c, mix(vec3(.42, .2, .5), hot, smoothstep(-.1, .95, near)), band * .5);
        c = mix(c, hot * 1.15, smoothstep(.9925, .9935, near));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = 2; // last, so pixels hidden behind the land are skipped
  m.frustumCulled = false;
  return m;
}

// The land and its shoreline take a moment to work out, so they are kept, and
// worked out in small steps while people are still in the lobby.
let land = null, shoreMap = null;
const survey = (function* () { yield* shapeLand(); yield* mapShore(); })();
export async function prepare() {
  let since = performance.now();
  while (!survey.next().done) {
    if (performance.now() - since < 5) continue;
    await new Promise((ok) => setTimeout(ok, 12));
    since = performance.now();
  }
}
function finishSurvey() { while (!survey.next().done); }

function* mapShore() {
  const n = 512, data = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) {
    if (j % 8 === 0) yield;
    for (let i = 0; i < n; i++) {
      const h = ground(((i + 0.5) / n - 0.5) * WORLD, ((j + 0.5) / n - 0.5) * WORLD);
      data[j * n + i] = clamp((h + 14) / 16, 0, 1) * 255;
    }
  }
  const depth = new THREE.DataTexture(data, n, n, THREE.RedFormat);
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  depth.needsUpdate = true;
  shoreMap = depth;
}

function sea() {
  const c = (hex) => ({ value: new THREE.Color(hex) });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { depth: { value: shoreMap }, time: { value: 0 }, sun: { value: SUN }, deep: c(0x1c4f7c), shallow: c(0x36b3a6),
      foam: c(0xfff1d8), hot: c(0xffc27a), haze: c(HAZE) },
    vertexShader: `varying vec3 at; varying float away;
      void main() { vec4 w = modelMatrix * vec4(position, 1.); at = w.xyz; vec4 v = viewMatrix * w; away = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `${NOISE}
      uniform sampler2D depth; uniform float time; uniform vec3 sun, deep, shallow, foam, hot, haze; varying vec3 at; varying float away;
      void main() {
        vec2 uv = at.xz / ${WORLD}. + .5;
        float land = (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) ? 0. : texture2D(depth, uv).r;
        float swell = noise(at.xz * .045 + time * .22) * .6 + noise(at.xz * .11 - time * .3) * .4;
        vec3 c = mix(deep, shallow, smoothstep(.1, .8, land));
        c *= .9 + .22 * step(.55, swell);
        // Two foam lines that roll in towards the beach.
        float wave = fract(land * 3.2 - time * .16 + swell * .3);
        c = mix(c, foam, smoothstep(.45, .8, land) * step(.86, wave) * .75);
        c = mix(c, foam, step(.835 + swell * .03, land));
        // Broken-up glitter path under the sun.
        vec3 eye = normalize(at - cameraPosition);
        float line = pow(max(dot(normalize(vec3(eye.x, -eye.y * .6, eye.z)), sun), 0.), 26.);
        c = mix(c, hot, clamp(line * 1.6, 0., 1.) * step(.52, noise(at.xz * vec2(.09, .16) + time * .5)));
        c = mix(c, haze, smoothstep(420., 1250., away));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  m.renderOrder = 1; // after the land that covers it
  return m;
}

// The land comes in tiles, so the ones out of view cost nothing.
const TILES = 8;
function* shapeLand() {
  const n = quality.lite ? 200 : 300;
  let geo = new THREE.PlaneGeometry(WORLD, WORLD, n, n).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (i % 1500 === 0) yield;
    p.setY(i, ground(p.getX(i), p.getZ(i)));
  }
  geo = geo.toNonIndexed();
  yield;
  const tiles = Array.from({ length: TILES * TILES }, () => ({ at: [], tint: [] }));
  const tile = (v) => clamp(Math.floor((v / WORLD + 0.5) * TILES), 0, TILES - 1);
  const q = geo.attributes.position;
  const c = new THREE.Color(), dirt = new THREE.Color(0x6f4b3c), scorch = new THREE.Color(0x40304a);
  for (let i = 0; i < q.count; i += 3) {
    if (i % 3000 === 0) yield;
    if (Math.max(q.getY(i), q.getY(i + 1), q.getY(i + 2)) < -1) continue; // under the sea
    const x = (q.getX(i) + q.getX(i + 1) + q.getX(i + 2)) / 3, z = (q.getZ(i) + q.getZ(i + 1) + q.getZ(i + 2)) / 3;
    const y = (q.getY(i) + q.getY(i + 1) + q.getY(i + 2)) / 3;
    const steep = Math.max(q.getY(i), q.getY(i + 1), q.getY(i + 2)) - Math.min(q.getY(i), q.getY(i + 1), q.getY(i + 2));
    c.set(y < 4.5 ? 0xf2c888 : y < 26 ? 0xa3a548 : y < 48 ? 0x7f9148 : y < 72 ? 0x9a6a86 : 0xf6d3bd);
    if (steep > 8.5 && y > 8) c.set(0x8a5d7c);
    if (y > 4) c.lerp(dirt, mud(x, z));
    c.offsetHSL(0, 0, (hash(i, 3) - 0.5) * 0.05);
    for (const k of craters) {
      if (Math.abs(x - k.x) > k.r * 1.25) continue;
      const d = Math.hypot(x - k.x, z - k.z) / k.r;
      if (d < 1.25) c.lerp(scorch, 0.75 * clamp(1.5 - d, 0, 1));
    }
    const { at, tint } = tiles[tile(z) * TILES + tile(x)];
    for (let k = 0; k < 3; k++) {
      at.push(q.getX(i + k), q.getY(i + k), q.getZ(i + k));
      tint.push(c.r * 65535, c.g * 65535, c.b * 65535);
    }
  }
  const paint = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  land = tiles.filter((t) => t.at.length).map(({ at, tint }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('color', new THREE.Uint16BufferAttribute(tint, 3, true));
    const m = new THREE.Mesh(g, paint);
    m.receiveShadow = true;
    m.userData.shared = true; // the same land for every game
    return m;
  });
}

// ------------------------------------------------------- things on the ground

const SHAPES = {
  pine: () => fuse([[tube(0.5, 0.7, 4), 0x5a3a2c, [0, 1.5, 0]], [new THREE.ConeGeometry(4, 7, 7), 0x4f6d3a, [0, 6, 0]],
    [new THREE.ConeGeometry(3, 6, 7), 0x64853f, [0, 9.6, 0]], [new THREE.ConeGeometry(1.9, 5, 7), 0x7d9c49, [0, 13, 0]]]),
  stump: () => fuse([[tube(0.35, 0.8, 9, 6), 0x3b2a33, [0, 4, 0], [0, 0, 0.07]], [tube(0.12, 0.3, 4.5, 5), 0x3b2a33, [1.5, 6.6, 0], [0, 0, -0.9]],
    [tube(0.1, 0.25, 3.6, 5), 0x3b2a33, [-1.2, 5.2, 0.5], [0.4, 0, 0.95]]]),
  house: () => fuse([[cube, 0xf3e0c2, [0, 3, 0], [0, 0, 0], [9, 6, 7]], [new THREE.ConeGeometry(7.1, 4.6, 4), 0xc9492f, [0, 8.2, 0], [0, Math.PI / 4, 0], [1, 1, 0.82]],
    [cube, 0x8a4a3a, [2.6, 9, 1], [0, 0, 0], [1.2, 4, 1.2]], [cube, 0x4a3350, [0, 1.6, 3.55], [0, 0, 0], [1.7, 3.2, 0.2]],
    [cube, 0xffd27a, [-2.8, 3.5, 3.55], [0, 0, 0], [1.5, 1.6, 0.2]], [cube, 0xffd27a, [2.8, 3.5, 3.55], [0, 0, 0], [1.5, 1.6, 0.2]]]),
  ruin: () => fuse([[cube, 0xd9bfa6, [-4.2, 2.7, 0], [0, 0, 0], [0.9, 5.4, 7]], [cube, 0xd9bfa6, [0, 1.6, -3.2], [0, 0, 0], [9, 3.2, 0.9]],
    [cube, 0xd9bfa6, [2.9, 4.1, -3.2], [0, 0, 0.12], [3, 2.8, 0.9]], [cube, 0xc7a893, [4.2, 1.1, 1], [0, 0, 0], [0.9, 2.2, 5]],
    [cube, 0x4a3350, [0.6, 3.1, 0], [0.5, 0.3, 0.75], [0.6, 8, 0.6]], [cube, 0x4a3350, [-1.8, 2.6, 0.6], [-0.4, 0, -0.8], [0.6, 7, 0.6]],
    [ball(0), 0xb98f7e, [1.5, 0.4, 2.2], [0, 0, 0], [2.4, 1.1, 1.9]], [ball(0), 0xa97c70, [-1.6, 0.3, 1.2], [1, 0, 0], [1.8, 1, 1.5]]]),
  church: () => fuse([[cube, 0xf3e0c2, [0, 4, 3], [0, 0, 0], [9, 8, 15]], [new THREE.CylinderGeometry(5.4, 5.4, 15.4, 3), 0x7a4a7c, [0, 8.7, 3], [Math.PI / 2, 0, 0], [1.05, 1, 0.8]],
    [cube, 0xead2b0, [0, 9, -6.5], [0, 0, 0], [6.4, 18, 6.4]], [new THREE.ConeGeometry(5, 11, 4), 0x7a4a7c, [0, 23.4, -6.5], [0, Math.PI / 4, 0]],
    [cube, 0x4a3350, [0, 13.5, -9.75], [0, 0, 0], [2, 3.6, 0.2]], [cube, 0xffd27a, [0, 31, -6.5], [0, 0, 0], [0.4, 4, 0.4]], [cube, 0xffd27a, [0, 31.6, -6.5], [0, 0, 0], [2, 0.4, 0.4]]]),
  mill: () => fuse([[tube(3, 5, 15, 8), 0xf3e0c2, [0, 7.5, 0]], [new THREE.ConeGeometry(3.8, 4.5, 8), 0xc9492f, [0, 17, 0]], [cube, 0x4a3350, [0, 1.8, 4.6], [-0.13, 0, 0], [2, 3.6, 0.4]]]),
  sails: () => fuse([0, 1, 2, 3].flatMap((k) => {
    const a = (k * Math.PI) / 2, s = Math.sin(a), c = Math.cos(a);
    return [[cube, 0x5a3a2c, [-s * 5.5, c * 5.5, 0], [0, 0, a], [0.4, 11, 0.4]], [cube, 0xfff1d8, [-s * 6.6 + c * 1.1, c * 6.6 + s * 1.1, 0.1], [0, 0, a], [2, 7.6, 0.12]]];
  })),
  tank: () => fuse([[cube, 0x71803a, [0, 2.1, 0], [0, 0, 0], [4, 1.8, 8]], [cube, 0x5d6b30, [0, 2.6, 3.6], [0.55, 0, 0], [4, 1.6, 2]],
    ...[-1, 1].flatMap((k) => [[cube, 0x3b3242, [k * 2.6, 1.6, 0], [0, 0, 0], [1.5, 2.6, 8.6]], [tube(1.3, 1.3, 1.5, 8), 0x3b3242, [k * 2.6, 1.6, 4.3], [0, 0, Math.PI / 2]],
      [tube(1.3, 1.3, 1.5, 8), 0x3b3242, [k * 2.6, 1.6, -4.3], [0, 0, Math.PI / 2]], [cube, 0xffc72c, [k * 3.4, 1.7, 0], [0, 0, 0], [0.1, 0.9, 2.2]]]),
    [tube(1.7, 2.1, 1.7, 8), 0x82934a, [0, 3.8, -0.5]], [tube(0.3, 0.35, 6, 6), 0x4c5629, [0, 4, 3.2], [Math.PI / 2 - 0.12, 0, 0]], [tube(0.8, 0.8, 0.4, 8), 0x5d6b30, [0, 4.8, -0.8]]]),
  cannon: () => fuse([[tube(3.2, 3.8, 0.9, 10), 0xb99a6a, [0, 0.4, 0]], [cube, 0x4c5629, [0, 1.8, 0], [0, 0, 0], [2, 2.4, 2]],
    [tube(0.28, 0.4, 8, 7), 0x3b3242, [0.6, 5, 2.1], [0.62, 0, 0]], [tube(0.28, 0.4, 8, 7), 0x3b3242, [-0.6, 5, 2.1], [0.62, 0, 0]], [cube, 0x71803a, [0, 2.8, 1.5], [0.5, 0, 0], [3.4, 2.2, 0.3]]]),
  trap: () => fuse([[0.6, 0.6, 0], [-0.6, 0.6, 1.57], [0, 1.57, 0.8]].map(([x, y, z]) => [cube, 0x54424e, [0, 1.5, 0], [x, y, z], [0.5, 5, 0.5]])),
  wire: () => fuse([[cube, 0x5a3a2c, [-3, 1, 0], [0, 0, 0.1], [0.25, 2.6, 0.25]], [cube, 0x5a3a2c, [3, 1, 0], [0, 0, -0.1], [0.25, 2.6, 0.25]],
    ...[-2, -1, 0, 1, 2].map((k) => [new THREE.TorusGeometry(0.95, 0.07, 3, 6), 0x3b3242, [k * 1.25, 1.1, 0], [0, 1.1, 0]])]),
  bag: () => fuse([[ball(0), 0xd8b27c, [0, 0.5, 0], [0, 0, 0], [1.5, 0.7, 0.95]]]),
  flag: () => fuse([[tube(0.16, 0.2, 13, 5), 0x5a3a2c, [0, 6, 0]], [cube, (x) => (x > 0.16 ? 0xffffff : x < -0.16 ? COLOR.flag : COLOR.sun), [2.6, 11, 0], [0, 0.25, 0], [5, 3, 0.15]]]),
  ship: () => fuse([[cube, 0x5b6a86, [0, 2.5, 0], [0, 0, 0], [13, 7, 70]], [new THREE.CylinderGeometry(6.5, 6.5, 7, 3), 0x5b6a86, [0, 2.5, 38], [0, 0, 0], [1, 1, 2]],
    [cube, 0xc9492f, [0, -0.6, 0], [0, 0, 0], [13.3, 1.6, 70.3]], [cube, 0xb8a58e, [0, 6.3, 0], [0, 0, 0], [11, 0.6, 68]],
    [cube, 0x7988a3, [0, 10, 2], [0, 0, 0], [8, 7, 18]], [cube, 0x8d9bb3, [0, 15, 5], [0, 0, 0], [6, 4, 7]], [cube, 0xffd27a, [0, 15.4, 8.6], [0, 0, 0], [5, 1.2, 0.2]],
    [tube(1.9, 2.2, 11, 8), 0x3b3242, [0, 17, -5], [-0.12, 0, 0]], [tube(1.95, 1.95, 2.2, 8), COLOR.flag, [0, 20, -5.4], [-0.12, 0, 0]],
    ...[24, -18, -27].flatMap((z) => [[tube(3.4, 3.8, 3, 8), 0x7988a3, [0, 8, z]], ...[-1, 1].map((k) => [tube(0.45, 0.55, 11, 6), 0x3b3242, [k * 1.2 + 4, 10, z], [0, 0, -1.15]])])]),
  // Airship with a shark's grin. Doubles as the small balloons on cables.
  shark: () => fuse([
    [new THREE.SphereGeometry(1, 22, 14), (x, y, z) => (y < -0.42 ? 0xffe9d0 : Math.floor((z + 1) * 4.2) % 2 ? 0xd8452f : 0xb8342a), [0, 0, 0], [0, 0, 0], [10, 10, 28]],
    ...[[0, 1], [Math.PI / 2, 1], [Math.PI, 1], [-Math.PI / 2, 1]].map(([a]) => [cube, 0x44309b, [Math.sin(a) * 8.5, Math.cos(a) * 8.5, -22], [0, 0, -a], [0.7, 9, 9]]),
    [cube, 0x5a3a2c, [0, -11.5, 3], [0, 0, 0], [4, 3.4, 13]], [cube, 0xffd27a, [0, -11.2, 3], [0, 0, 0], [4.15, 1, 11]],
    ...[-1, 1].flatMap((k) => [[ball(1), 0xffffff, [k * 6.1, 3.6, 19.6], [0, 0, 0], [2.3, 2.7, 2.3]], [ball(1), 0x17123b, [k * 7, 3.7, 21.3], [0, 0, 0], [1.1, 1.4, 1.1]],
      [cube, 0x17123b, [k * 6.4, 6.7, 20.2], [0.2, 0, k * 0.5], [4.4, 1, 1.6]]]),
    [new THREE.SphereGeometry(1, 14, 8), 0x5a1230, [0, -3.7, 19.5], [0.35, 0, 0], [7.4, 2.6, 7.3]],
    ...[-3, -2, -1, 0, 1, 2, 3].map((k) => [new THREE.ConeGeometry(0.85, 2.3, 4), 0xffffff, [k * 1.75, -2.2, 26.2 - k * k * 0.62], [Math.PI + 0.25, 0, 0]]),
  ]),
  chute: () => fuse([[new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), (x, y, z) => (Math.floor((Math.atan2(z, x) / Math.PI + 1) * 5) % 2 ? 0xffffff : 0x2bb3a6), [0, 7, 0], [0, 0, 0], [5, 4, 5]],
    ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [cube, 0x3b3242, [x * 2.1, 4.2, z * 2.1], [z * 0.42, 0, -x * 0.42], [0.1, 6.4, 0.1]]), [cube, 0xc98d4a, [0, 0.4, 0], [0, 0, 0], [2.6, 2.4, 2.6]], [cube, 0xffffff, [0, 0.4, 0], [0, 0, 0], [2.7, 0.6, 2.7]]]),
};

const mover = new THREE.Object3D();

export class Front {
  constructor(scene, { sound }) {
    Object.assign(this, { scene, sound });
    finishSurvey();
    this.time = 0;
    this.paint = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.roll = dice(2024);
    scene.fog = new THREE.Fog(HAZE, 330, 1250);
    scene.background = new THREE.Color(HAZE);
    this.sky = sky();
    this.sea = sea();
    scene.add(this.sky, this.sea, ...land);

    scene.add(new THREE.HemisphereLight(0xc4b0ff, 0xb0705a, 3.3));
    this.sun = new THREE.DirectionalLight(0xffc68f, 3.7);
    this.sun.castShadow = !quality.lite;
    this.sun.shadow.autoUpdate = false; // every second frame is plenty
    this.tick = 0;
    Object.assign(this.sun.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, near: 10, far: 900 });
    this.sun.shadow.mapSize.set(1536, 1536);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 1.2;
    scene.add(this.sun, this.sun.target);

    this.puffs = new Puffs(scene, quality.lite ? 320 : 760);
    this.sparks = new Sparks(scene, quality.lite ? 200 : 420);
    this.fires = [];
    this.cannons = [];
    this.ships = [];
    this.#trenches();
    this.#villages();
    this.#nature();
    this.#navy();
    this.#air();
    this.#tracers();
    this.nextFlak = 0.5;
    this.nextBlast = 1;
    this.nextGun = 0.6;
  }

  // Copies of a shape, grouped by area so whole areas out of view are skipped.
  #scatter(shape, places) {
    const geo = SHAPES[shape](), areas = new Map();
    for (const p of places) {
      const key = `${Math.floor(p.x / 520)},${Math.floor(p.z / 520)}`;
      if (!areas.has(key)) areas.set(key, []);
      areas.get(key).push(p);
    }
    for (const list of areas.values()) {
      const m = new THREE.InstancedMesh(geo, this.paint, list.length);
      list.forEach(({ x, y, z, turn = 0, size = 1, tip = 0 }, i) => {
        mover.position.set(x, y ?? ground(x, z), z);
        mover.rotation.set(tip, turn, 0, 'YXZ');
        mover.scale.setScalar(size);
        mover.updateMatrix();
        m.setMatrixAt(i, mover.matrix);
      });
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  // Two facing trenches per battle zone, with no man's land between them.
  #trenches() {
    const { roll } = this;
    const bags = [], wires = [], stumps = [], traps = [], tanks = [], flags = [], guns = [];
    const strip = [], index = [];
    for (const zone of zones) {
      const facing = Math.atan2(zone.side.x, zone.side.z), along = Math.atan2(zone.dir.x, zone.dir.z);
      const dry = (u, v, low = 5) => { const [x, z] = inZone(zone, u, v); return ground(x, z) > low ? { x, z } : null; };
      for (const half of [-1, 1]) {
        let before = null;
        for (let u = -138; u <= 138; u += 6) {
          const v = half * 50 + ((Math.round(u / 12) % 2 + 2) % 2 ? 6 : -6) * (Math.abs(u % 12) < 1 ? 1 : 0);
          const spot = dry(u, v);
          if (!spot) { before = null; continue; }
          const row = strip.length / 3;
          for (const w of [-2.6, 2.6]) { const [x, z] = inZone(zone, u, v + w); strip.push(x, ground(x, z) + 0.7, z); }
          if (before !== null) index.push(before, before + 1, row, before + 1, row + 1, row);
          before = row;
          for (const w of [-4, 4]) {
            for (const [step, k] of [[0, 0], [3, 0], [1.5, 1]]) {
              const p = dry(u + step + roll(-0.3, 0.3), v + w);
              if (p) bags.push({ ...p, y: ground(p.x, p.z) + k * 0.95, turn: along + Math.PI / 2 + roll(-0.25, 0.25), size: roll(1.05, 1.25) });
            }
          }
        }
        for (let u = -130; u <= 130; u += 8.5) { const p = dry(u, half * 36 + roll(-2, 2)); if (p) wires.push({ ...p, turn: along + Math.PI / 2 + roll(-0.25, 0.25), size: 1.25 }); }
        for (const u of [-95, 5, 90]) { const p = dry(u + roll(-14, 14), half * 74); if (p) tanks.push({ ...p, turn: facing + (half > 0 ? Math.PI : 0) + roll(-0.35, 0.35), size: 1.5 }); }
        for (const u of [-60, 60]) { const p = dry(u, half * 62); if (p) flags.push({ ...p, turn: roll(0, 6), size: 1.3 }); }
        for (const u of [-120, 40]) { const p = dry(u, half * 90); if (p) guns.push({ ...p, turn: roll(0, 6), size: 1.6 }); }
      }
      for (let i = 0; i < 34; i++) { const p = dry(roll(-150, 150), roll(-88, 88)); if (p) stumps.push({ ...p, turn: roll(0, 6), size: roll(0.8, 1.5) }); }
      for (let i = 0; i < 16; i++) { const p = dry(roll(-140, 140), roll(-28, 28)); if (p) traps.push({ ...p, turn: roll(0, 6), size: roll(0.9, 1.3) }); }
      for (let i = 0; i < 2; i++) {
        const p = dry(roll(-110, 110), (i ? 1 : -1) * roll(27, 33));
        if (p) { tanks.push({ ...p, turn: roll(0, 6), size: 1.5, tip: 0.3 }); this.#burn(p.x, p.z, 1.2); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(strip, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const floor = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x3a2530, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.scene.add(floor);
    this.#scatter('bag', bags);
    this.#scatter('wire', wires);
    this.#scatter('stump', stumps);
    this.#scatter('trap', traps);
    this.#scatter('tank', tanks);
    this.#scatter('flag', flags);
    this.#scatter('cannon', guns);
    this.cannons.push(...guns);
    this.tanks = tanks;
  }

  #villages() {
    const { roll } = this;
    const houses = [], ruins = [], churches = [], mills = [];
    for (let tries = 0, made = 0; tries < 400 && made < 6; tries++) {
      const p = track.getPoint(roll()), a = roll(0, 6.28), d = roll(55, 130);
      const cx = p.x + Math.sin(a) * d, cz = p.z + Math.cos(a) * d;
      const flat = [0, 1, 2, 3, 4, 5].map((k) => ground(cx + Math.sin(k) * 42, cz + Math.cos(k) * 42));
      if (Math.min(...flat) < 7 || Math.max(...flat) - Math.min(...flat) > 24 || Math.max(...flat) > 50 || mud(cx, cz) > 0.1) continue;
      if (churches.some((o) => Math.hypot(o.x - cx, o.z - cz) < 190)) continue;
      made++;
      churches.push({ x: cx, z: cz, turn: roll(0, 6), size: 1.25 });
      for (let k = 0; k < 11; k++) {
        const b = (k / 11) * 6.28 + roll(-0.2, 0.2), r = 26 + (k % 3) * 13 + roll(-3, 3);
        const x = cx + Math.sin(b) * r, z = cz + Math.cos(b) * r;
        if (ground(x, z) < 5.5) continue;
        const broken = roll() < 0.45;
        (broken ? ruins : houses).push({ x, z, turn: b + roll(-0.4, 0.4), size: roll(1, 1.35), y: ground(x, z) - 0.6 });
        if (broken && roll() < 0.35) this.#burn(x, z, 1);
      }
      const m = { x: cx + 72 * Math.sin(a), z: cz + 72 * Math.cos(a), turn: roll(0, 6), size: 1.6 };
      if (ground(m.x, m.z) > 6) mills.push(m);
    }
    this.villages = churches;
    this.#scatter('house', houses);
    this.#scatter('ruin', ruins);
    this.#scatter('church', churches);
    this.#scatter('mill', mills);
    const sail = SHAPES.sails();
    this.sails = mills.map(({ x, z, turn, size }) => {
      const m = new THREE.Mesh(sail, this.paint);
      m.position.set(x + Math.sin(turn) * 3.8 * size, ground(x, z) + 14 * size, z + Math.cos(turn) * 3.8 * size);
      m.rotation.y = turn;
      m.scale.setScalar(size);
      m.castShadow = true;
      this.scene.add(m);
      return m;
    });
  }

  #nature() {
    const { roll } = this, pines = [];
    for (let i = 0; i < 9000 && pines.length < (quality.lite ? 380 : 850); i++) {
      const x = roll(-1150, 1150), z = roll(-1150, 1150), y = ground(x, z);
      if (y < 8 || y > 60 || mud(x, z) > 0.05 || hash(Math.floor(x / 70), Math.floor(z / 70)) < 0.42) continue;
      if (this.villages.some((v) => Math.hypot(v.x - x, v.z - z) < 62)) continue;
      pines.push({ x, y: y - 0.6, z, turn: roll(0, 6), size: roll(0.7, 1.45) });
    }
    this.#scatter('pine', pines);

    const lumps = [];
    for (let i = 0; i < 34; i++) {
      const cx = roll(-1250, 1250), cz = roll(-1250, 1250), cy = roll(175, 270);
      for (let k = 0; k < 6; k++) lumps.push([cx + roll(-42, 42), cy + roll(-4, 5), cz + roll(-24, 24), roll(16, 34), roll(6, 12), roll(14, 24)]);
    }
    const clouds = new THREE.InstancedMesh(ball(1), new THREE.MeshLambertMaterial({ color: 0xffe3d4, emissive: 0x6a3f66, flatShading: true }), lumps.length);
    lumps.forEach(([x, y, z, a, b, c], i) => {
      mover.position.set(x, y, z);
      mover.rotation.set(0, 0, 0);
      mover.scale.set(a, b, c);
      mover.updateMatrix();
      clouds.setMatrixAt(i, mover.matrix);
    });
    clouds.frustumCulled = false;
    this.scene.add(clouds);
  }

  #navy() {
    const { roll } = this;
    for (let i = 0; i < 4000 && this.ships.length < 7; i++) {
      const p = track.getPoint(roll()), a = roll(0, 6.28), d = roll(70, 260);
      const x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
      let open = this.ships.every((s) => Math.hypot(s.x - x, s.z - z) > 260);
      for (let k = 0; k < 10 && open; k++) for (const r of [28, 58]) open &&= ground(x + Math.sin(k * 0.63) * r, z + Math.cos(k * 0.63) * r) < -4;
      if (open) this.ships.push({ x, y: 0, z, turn: roll(0, 6.28), size: 1.1, next: roll(1, 5) });
    }
    this.#scatter('ship', this.ships);
    for (const s of this.ships) this.fires.push({ at: new THREE.Vector3(s.x - Math.sin(s.turn) * 6, 25, s.z - Math.cos(s.turn) * 6), size: 0.8, next: 0, calm: true });
  }

  #air() {
    const { roll } = this;
    const shark = SHAPES.shark();
    this.airships = [0, 1, 2].map((k) => {
      const m = new THREE.Mesh(shark, this.paint);
      m.scale.setScalar(2.1);
      m.castShadow = true;
      m.phase = k * 2.1;
      this.scene.add(m);
      return m;
    });
    // Barrage balloons beside the course: the easy things to shoot.
    this.balloons = [];
    const rope = new THREE.MeshLambertMaterial({ color: 0x3b3242 });
    for (let i = 0; i < 15; i++) {
      const t = (i * 2 + 0.55) / 30, p = track.getPoint(t), dir = track.getTangent(t);
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar((i % 2 ? 1 : -1) * roll(24, 36));
      const m = new THREE.Mesh(shark, this.paint);
      m.scale.setScalar(0.36);
      m.castShadow = true;
      m.home = p.add(side).add(new THREE.Vector3(0, roll(2, 14), 0));
      const drop = m.home.y - Math.max(0, ground(m.home.x, m.home.z));
      m.cable = new THREE.Mesh(cube, rope);
      m.cable.scale.set(0.25, drop, 0.25);
      m.cable.position.set(m.home.x, m.home.y - drop / 2 - 3, m.home.z);
      this.scene.add(m, m.cable);
      Object.assign(m, { r: 7, hp: 5, full: 5, points: 30, kind: 'balloon', turn: Math.atan2(-dir.x, -dir.z), phase: roll(0, 6), back: 0 });
      this.balloons.push(m);
    }
    this.chutes = Array.from({ length: 9 }, () => {
      const m = new THREE.Mesh(SHAPES.chute(), this.paint);
      m.castShadow = true;
      m.position.y = -99;
      m.phase = roll(0, 6);
      this.scene.add(m);
      return m;
    });
    // Searchlights sweep up out of the smoke.
    const beam = new THREE.CylinderGeometry(15, 1.2, 260, 14, 1, true).translate(0, 130, 0);
    const light = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 n, eye; varying float up;
        void main() { up = position.y / 260.; vec4 p = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; eye = -p.xyz; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec3 n, eye; varying float up;
        void main() { gl_FragColor = vec4(1., .86, .58, .4 * pow(1. - up, 1.4) * pow(abs(dot(normalize(n), normalize(eye))), 2.)); }`,
    });
    this.beams = this.cannons.filter((_, i) => i % 2 === 0).map((c) => {
      const m = new THREE.Mesh(beam, light);
      m.position.set(c.x + 9, ground(c.x + 9, c.z), c.z);
      m.phase = roll(0, 6);
      this.scene.add(m);
      return m;
    });
  }

  #burn(x, z, size) {
    const fire = { at: new THREE.Vector3(x, ground(x, z) + 1.5, z), size, next: 0 };
    fire.light = glow(0xff7a2a, 20 * size, 0.7);
    fire.light.position.copy(fire.at);
    this.scene.add(fire.light);
    fire.shy = track.getPoints(240).some((p) => Math.hypot(p.x - x, p.z - z) < 24);
    if (!fire.shy) this.fires.push(fire); // no smoke across the flight path
  }

  #tracers() {
    this.shots = Array.from({ length: 150 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
    this.shotAt = 0;
    this.shotMesh = new THREE.InstancedMesh(cube, new THREE.MeshBasicMaterial({ fog: false }), 150);
    this.shotMesh.frustumCulled = false;
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    this.shots.forEach((_, i) => { this.shotMesh.setColorAt(i, new THREE.Color(0xffffff)); this.shotMesh.setMatrixAt(i, none); });
    this.scene.add(this.shotMesh);
    this.flashes = Array.from({ length: 12 }, () => { const s = glow(0xffb050, 1, 0); this.scene.add(s); return s; });
    this.flashAt = 0;
  }

  // --------------------------------------------------- effects anyone can use

  shoot(from, to, { speed = 420, color = 0xffe08a, wide = 0.28, long = 9 } = {}) {
    const i = (this.shotAt = (this.shotAt + 1) % this.shots.length), s = this.shots[i];
    const gap = from.distanceTo(to);
    s.p.copy(from);
    s.v.copy(to).sub(from).normalize().multiplyScalar(speed);
    Object.assign(s, { life: gap / speed, wide, long: Math.min(long, gap) });
    this.shotMesh.setColorAt(i, new THREE.Color(color));
    this.shotMesh.instanceColor.needsUpdate = true;
  }

  flash(at, size, color = 0xffb050) {
    const s = this.flashes[(this.flashAt = (this.flashAt + 1) % this.flashes.length)];
    s.position.copy(at);
    s.scale.setScalar(size);
    s.material.color.set(color);
    s.material.opacity = 1;
  }

  blast(at, size = 1, dirt = true) {
    this.flash(at, 46 * size);
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * 6.28, out = rand(3, 13) * size;
      this.puffs.add(at, { v: [Math.sin(a) * out, rand(5, 22) * size, Math.cos(a) * out], life: rand(0.9, 2), from: 1.5 * size, to: rand(4, 8) * size, cool: 0.3, drag: 1.6 });
    }
    this.sparks.burst(at, dirt ? 0x5a3a2c : 0xffa030, { count: 22, speed: 26 * size, size: 1.1 * size, gravity: 26, span: 1.3, push: new THREE.Vector3(0, 16 * size, 0) });
  }

  // --------------------------------------------------------------- every frame

  update(dt, pos, ahead, live) {
    this.time += dt;
    const { time, sound } = this;
    this.sky.position.copy(pos);
    this.sky.material.uniforms.time.value = this.sea.material.uniforms.time.value = time;
    const look = pos.clone().addScaledVector(ahead, 95);
    this.sun.target.position.copy(look).setY(0);
    this.sun.position.set(SUN.x, 0.55, SUN.z).multiplyScalar(420).add(this.sun.target.position);
    const loud = (at) => clamp(1 - at.distanceTo(pos) / 420, 0, 1);

    for (const f of this.fires) {
      if (f.light) f.light.material.opacity = 0.5 + 0.3 * Math.sin(time * 13 + f.at.x) * Math.sin(time * 7.3);
      if ((f.next -= dt) > 0) continue;
      f.next = 0.34;
      if (f.at.distanceToSquared(pos) > 720 ** 2) continue;
      this.puffs.add(f.at, { v: [rand(1, 4), rand(9, 13), rand(-1, 2)], life: 5.5, from: 1.6 * f.size, to: rand(6, 9) * f.size,
        hot: f.calm ? 0x6a5a70 : 0xff8a2a, cold: f.calm ? 0x9a8096 : 0x5c4664, cool: 0.13 });
    }

    // Shells land around no man's land and the beaches as you pass.
    if ((this.nextBlast -= dt) < 0) {
      this.nextBlast = rand(0.35, 0.9);
      const at = look.clone().add(new THREE.Vector3(rand(-150, 150), 0, rand(-150, 150)));
      const h = ground(at.x, at.z);
      at.y = Math.max(0, h) + 1;
      if (h > 4) this.blast(at, rand(0.7, 1.15));
      else this.sparks.burst(at, 0xfff1d8, { count: 26, speed: 9, size: 1.5, gravity: 30, span: 1.6, push: new THREE.Vector3(0, 34, 0) });
      if (live) sound.play('distant', 0.55 * loud(at));
    }
    // Flak bursts beside the flight path, never on it.
    if ((this.nextFlak -= dt) < 0) {
      this.nextFlak = rand(0.25, 0.7);
      const a = Math.random() * 6.28, r = rand(26, 80);
      const side = new THREE.Vector3(-ahead.z, 0, ahead.x).normalize();
      const at = pos.clone().addScaledVector(ahead, rand(90, 230)).addScaledVector(side, Math.cos(a) * r);
      at.y = Math.max(at.y + Math.sin(a) * r * 0.6, Math.max(0, ground(at.x, at.z)) + 18);
      this.flash(at, 22, 0xffd070);
      for (let i = 0; i < 6; i++) this.puffs.add(at, { v: [rand(-9, 9), rand(-7, 9), rand(-9, 9)], life: rand(1.6, 2.8), from: 2, to: rand(4, 6.5), hot: 0xffd070, cold: 0x4c3a58, cool: 0.1, drag: 2.4 });
      if (live) sound.play('flak', 0.6 * loud(at));
    }
    // Anti-aircraft guns stitch tracers across the sky.
    if ((this.nextGun -= dt) < 0) {
      this.nextGun = 0.07;
      this.battery ??= { left: 0 };
      if (this.battery.left-- <= 0) {
        const near = this.cannons.filter((c) => Math.hypot(c.x - look.x, c.z - look.z) < 380);
        this.battery = { left: 14, gun: near[Math.floor(Math.random() * near.length)], off: new THREE.Vector3().randomDirection().multiplyScalar(60).setY(rand(20, 70)) };
      }
      const { gun, off } = this.battery;
      if (gun) {
        const from = new THREE.Vector3(gun.x, ground(gun.x, gun.z) + 9, gun.z);
        this.shoot(from, look.clone().add(off).lerp(from, -0.4), { speed: 260, color: 0xff7a5a, wide: 0.5, long: 10 });
        if (this.battery.left % 4 === 0) this.flash(from, 10);
      }
    }
    for (const s of this.ships) {
      if ((s.next -= dt) > 0) continue;
      s.next = rand(2.5, 6);
      const at = new THREE.Vector3(s.x + Math.cos(s.turn) * 14, 16, s.z - Math.sin(s.turn) * 14);
      if (at.distanceTo(pos) > 700) continue;
      this.flash(at, 44);
      for (let i = 0; i < 5; i++) this.puffs.add(at, { v: [Math.cos(s.turn) * rand(8, 20), rand(2, 7), -Math.sin(s.turn) * rand(8, 20)], life: rand(1, 1.8), from: 2, to: 6, cold: 0x8a7288, cool: 0.2, drag: 1.5 });
      if (live) sound.play('distant', 0.7 * loud(at));
    }

    this.airships.forEach((m) => {
      const a = m.phase + time * 0.016, r = 470 + 60 * Math.sin(m.phase * 3);
      m.position.set(Math.sin(a) * r, 168 + 9 * Math.sin(time * 0.3 + m.phase), Math.cos(a) * r);
      m.rotation.y = a + Math.PI / 2;
    });
    for (const b of this.balloons) {
      if (b.back > 0) { if ((b.back -= dt) <= 0) { b.hp = b.full; b.visible = b.cable.visible = true; } continue; }
      b.position.copy(b.home);
      b.position.y += Math.sin(time * 0.9 + b.phase) * 1.4;
      b.rotation.set(Math.sin(time * 0.7 + b.phase) * 0.07, b.turn + Math.sin(time * 0.4 + b.phase) * 0.35, 0);
    }
    for (const m of this.chutes) {
      m.position.y -= 7 * dt;
      m.rotation.set(Math.sin(time * 1.4 + m.phase) * 0.16, m.phase, Math.cos(time * 1.1 + m.phase) * 0.16);
      if (m.position.y < Math.max(0, ground(m.position.x, m.position.z)) || m.position.distanceTo(look) > 420) {
        m.position.copy(look).add(new THREE.Vector3(rand(-170, 170), 0, rand(-170, 170))).addScaledVector(ahead, rand(60, 220));
        m.position.y = rand(70, 170);
      }
    }
    for (const m of this.beams) m.rotation.set(Math.sin(time * 0.34 + m.phase) * 0.5, 0, Math.cos(time * 0.27 + m.phase * 2) * 0.5);
    for (const m of this.sails) m.rotation.z += dt * 0.7;

    if (this.tick++ % 2 === 0) this.sun.shadow.needsUpdate = true;
    this.shots.forEach((s, i) => {
      if (s.life <= 0) return;
      s.life -= dt;
      s.p.addScaledVector(s.v, dt);
      mover.position.copy(s.p);
      mover.scale.set(s.wide ?? 0, s.wide ?? 0, s.long ?? 0).multiplyScalar(s.life > 0 ? 1 : 0);
      mover.lookAt(look.copy(s.p).add(s.v));
      mover.updateMatrix();
      this.shotMesh.setMatrixAt(i, mover.matrix);
    });
    this.shotMesh.instanceMatrix.needsUpdate = true;
    for (const f of this.flashes) f.material.opacity *= Math.exp(-9 * dt);
    this.puffs.update(dt);
    this.sparks.update(dt);
  }
}
