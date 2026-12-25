// Turns a phone's orientation sensor into a pose the games can use.
//
// Device axes (W3C): +X right edge, +Y top edge, +Z out of the screen.
// Sensor world: X east, Y north, Z up. Game world (three.js): X right, Y up,
// -Z into the TV. Quaternions are [x, y, z, w].

const HALF_DEG = Math.PI / 360;

export function eulerToQuat(alpha, beta, gamma) {
  const cx = Math.cos(beta * HALF_DEG), sx = Math.sin(beta * HALF_DEG);
  const cy = Math.cos(gamma * HALF_DEG), sy = Math.sin(gamma * HALF_DEG);
  const cz = Math.cos(alpha * HALF_DEG), sz = Math.sin(alpha * HALF_DEG);
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

export function mul(a, b) {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function rotate([x, y, z, w], [vx, vy, vz]) {
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [
    vx + w * tx + y * tz - z * ty,
    vy + w * ty + z * tx - x * tz,
    vz + w * tz + x * ty - y * tx,
  ];
}

export function angleBetween(a, b) {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
}

export function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d *= s;
  let ka = 1 - t, kb = t;
  if (d < 0.9995) {
    const o = Math.acos(d), so = Math.sin(o);
    ka = Math.sin((1 - t) * o) / so;
    kb = Math.sin(t * o) / so;
  }
  const q = [0, 1, 2, 3].map((i) => ka * a[i] + kb * s * b[i]);
  const n = Math.hypot(...q);
  return q.map((v) => v / n);
}

// Compass direction the phone faces, clockwise from north. Works whether it is
// held flat like a remote (top edge leads) or upright (its back leads).
export function heading(q) {
  const top = rotate(q, [0, 1, 0]), face = rotate(q, [0, 0, 1]);
  return Math.atan2(top[0] - face[0] * top[2], top[1] - face[1] * top[2]);
}

const TO_GAME = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]; // sensor world -> game world
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Pose {
  constructor() {
    this.raw = [0, 0, 0, 1];
    this.quat = [0, 0, 0, 1];
    this.yaw0 = 0;
    this.pitch0 = 0;
    this.seq = -1;
    this.lastAt = -Infinity;
    this.presses = 0;
    this.newPresses = 0;
    this.held = false;
    this.speed = 0; // radians per second
    this.steady = 14; // lower = smoother when nearly still
    this.#read();
  }

  // Sample: ["i", seq, x, y, z, w, pressCount, held]
  accept(s, now = performance.now()) {
    const [, seq, x, y, z, w, presses, held] = s;
    if (![seq, x, y, z, w, presses].every(Number.isFinite)) return false;
    const behind = this.seq - seq;
    if (behind >= 0 && behind < 600) return false; // late or repeated
    const n = Math.hypot(x, y, z, w);
    if (n < 0.5) return false;
    if (this.seq >= 0 && presses > this.presses) this.newPresses += Math.min(3, presses - this.presses);
    this.presses = presses;
    this.seq = seq;
    this.held = !!held;
    this.raw = [x / n, y / n, z / n, w / n];
    this.lastAt = now;
    return true;
  }

  // A different phone took over: forget the old one's counters.
  reset() {
    this.seq = -1;
    this.presses = 0;
    this.newPresses = 0;
    this.held = false;
    this.lastAt = -Infinity;
  }

  // "Where I'm pointing now is the middle of the screen."
  recenter() {
    this.yaw0 = heading(this.raw);
    this.pitch0 = 0;
    this.quat = this.#target();
    this.#read();
    this.pitch0 = this.tilt;
    this.pitch = 0;
  }

  update(dt) {
    const target = this.#target();
    const gap = angleBetween(this.quat, target);
    const rate = this.steady + (70 - this.steady) * Math.min(1, gap / 0.12);
    const before = this.quat;
    this.quat = slerp(this.quat, target, 1 - Math.exp(-rate * dt));
    const speed = dt > 0 ? angleBetween(before, this.quat) / dt : 0;
    this.speed += (speed - this.speed) * Math.min(1, dt * 30);
    this.#read();
  }

  takePresses() {
    const n = this.newPresses;
    this.newPresses = 0;
    return n;
  }

  // Pointing past the edge drags the centre along, so aim never drifts away.
  keepWithin(yawLimit, pitchLimit) {
    const y = Math.max(-yawLimit, Math.min(yawLimit, this.yaw));
    const p = Math.max(-pitchLimit, Math.min(pitchLimit, this.pitch));
    const over = this.yaw - y;
    if (over && Math.abs(this.tilt) < 1.1) {
      // Turn the smoothed pose along with the centre, or it would overshoot.
      this.yaw0 = wrap(this.yaw0 + over);
      this.quat = mul([0, Math.sin(over / 2), 0, Math.cos(over / 2)], this.quat);
    }
    this.yaw = y;
    this.pitch = p;
  }

  #target() {
    const h = this.yaw0 / 2;
    return mul(TO_GAME, mul([0, 0, Math.sin(h), Math.cos(h)], this.raw));
  }

  #read() {
    const top = rotate(this.quat, [0, 1, 0]);
    const right = rotate(this.quat, [1, 0, 0]);
    const face = rotate(this.quat, [0, 0, 1]);
    this.dir = top;
    this.yaw = Math.atan2(top[0], -top[2]); // right is positive
    this.tilt = Math.asin(Math.max(-1, Math.min(1, top[1])));
    this.pitch = this.tilt - this.pitch0; // up is positive
    this.roll = Math.atan2(-right[1], face[1]); // right side down is positive
  }
}
