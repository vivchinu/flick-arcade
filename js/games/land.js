// The islands the Rings game flies over: height of the ground, the course, the
// battle zones along it and their craters. Pure maths, so it can be tested.
import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';

export const RINGS = 30;
export const WORLD = 2600;
const { lerp, smootherstep, clamp } = MathUtils;

// Same "random" numbers every time, so the map never changes under a player.
export function dice(seed) {
  let s = seed >>> 0;
  return (a = 0, b = 1) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a);
  };
}

export const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x, y) => {
  const ix = Math.floor(x), iy = Math.floor(y);
  const u = smootherstep(x - ix, 0, 1), v = smootherstep(y - iy, 0, 1);
  return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), u), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v);
};

function hills(x, z) {
  const h = noise(x / 340 + 9, z / 340 + 4) * 0.62 + noise(x / 130, z / 130 + 30) * 0.28 + noise(x / 46, z / 46) * 0.1;
  const land = h - 0.43;
  if (land <= 0) return Math.max(-14, land * 260); // beaches slope into the sea
  return 8 * Math.min(1, land * 22) + land * land * 560;
}

function course() {
  const pts = [];
  for (let i = 0; i < RINGS; i++) {
    const a = (i / RINGS) * Math.PI * 2;
    const r = 640 + 130 * Math.sin(3 * a + 1) + 60 * Math.sin(5 * a);
    const x = Math.sin(a) * r, z = -Math.cos(a) * r;
    let floor = 0;
    for (let k = 0; k < 9; k++) {
      floor = Math.max(floor, hills(x + ((k % 3) - 1) * 45, z + (Math.floor(k / 3) - 1) * 45));
    }
    pts.push(new Vector3(x, Math.max(floor + 26, 46 + 20 * Math.sin(4 * a)), z));
  }
  // Iron out climbs that would be too steep to fly.
  for (let pass = 0; pass < 6; pass++) {
    pts.forEach((p, i) => {
      p.y = Math.max(p.y, Math.max(pts[(i + 1) % RINGS].y, pts[(i + RINGS - 1) % RINGS].y) - 42);
    });
  }
  return pts;
}
export const path = course();
export const track = new CatmullRomCurve3(path, true);

// Battle zones: the flattest stretches of land under the course, spread out.
// Each runs along the flight path so the player flies down no man's land.
function findZones() {
  const found = [];
  for (let i = 0; i < RINGS; i++) {
    const t = (i + 0.5) / RINGS, c = track.getPoint(t), dir = track.getTangent(t).setY(0).normalize();
    const side = new Vector3(-dir.z, 0, dir.x);
    let low = 1e9, high = -1e9, wet = 0;
    for (let u = -110; u <= 110; u += 22) {
      for (let v = -60; v <= 60; v += 20) {
        const h = hills(c.x + dir.x * u + side.x * v, c.z + dir.z * u + side.z * v);
        low = Math.min(low, h); high = Math.max(high, h); if (h < 4) wet++;
      }
    }
    found.push({ i, c, dir, side, cost: high - low + wet * 1.2 });
  }
  found.sort((a, b) => a.cost - b.cost);
  const zones = [];
  for (const z of found) {
    const apart = zones.every((o) => { const d = Math.abs(o.i - z.i); return Math.min(d, RINGS - d) >= 5; });
    if (apart && zones.length < 4) zones.push(z);
  }
  return zones;
}
export const zones = findZones();

// Position inside a zone: u along the flight path, v across it.
export const inZone = (z, u, v) => [z.c.x + z.dir.x * u + z.side.x * v, z.c.z + z.dir.z * u + z.side.z * v];

// 0 on untouched ground, 1 where the fighting has churned it to mud.
export function mud(x, z) {
  let most = 0;
  for (const o of zones) {
    const dx = x - o.c.x, dz = z - o.c.z;
    const u = Math.abs(dx * o.dir.x + dz * o.dir.z), v = Math.abs(dx * o.side.x + dz * o.side.z);
    most = Math.max(most, clamp((165 - u) / 45, 0, 1) * clamp((92 - v) / 34, 0, 1));
  }
  return clamp(most * 1.5 - noise(x / 21, z / 21) * 0.5, 0, 1);
}

export const craters = [];
const CELL = 64, grid = new Map();
{
  const roll = dice(77);
  const dig = (x, z, r) => {
    if (hills(x, z) < 5) return;
    const c = { x, z, r, depth: r * 0.42 };
    craters.push(c);
    const reach = r * 1.6;
    for (let gx = Math.floor((x - reach) / CELL); gx <= Math.floor((x + reach) / CELL); gx++) {
      for (let gz = Math.floor((z - reach) / CELL); gz <= Math.floor((z + reach) / CELL); gz++) {
        const key = `${gx},${gz}`;
        grid.set(key, [...(grid.get(key) ?? []), c]);
      }
    }
  };
  for (const z of zones) for (let i = 0; i < 26; i++) dig(...inZone(z, roll(-150, 150), roll(-34, 34)), roll(7, 15));
  for (let i = 0; i < 45; i++) {
    const p = track.getPoint(roll());
    dig(p.x + roll(-150, 150), p.z + roll(-150, 150), roll(8, 17));
  }
}

export function ground(x, z) {
  let h = hills(x, z);
  const near = grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
  if (near) {
    let push = 0;
    for (const c of near) {
      const d = Math.hypot(x - c.x, z - c.z) / c.r;
      const lip = c.depth * 0.34;
      if (d < 1) push = Math.min(push, -c.depth + (c.depth + lip) * d * d);
      else if (d < 1.6 && push >= 0) push = Math.max(push, lip * (1 - (d - 1) / 0.6));
    }
    h += push;
  }
  return h;
}
