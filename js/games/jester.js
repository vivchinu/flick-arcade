// The giant funhouse jester at the end of Blade's arena. The balls fly out of
// its mouth; its eyes follow the sword, and it reacts to how the game goes.
import * as THREE from 'three';
import { COLOR, clamp, ease, fuse } from '../kit.js';
import { Bulbs } from '../fair.js';

const SKIN = 0x21b9ad, DEEP = 0x14857f;
const ball = new THREE.IcosahedronGeometry(1, 2);
const cube = new THREE.BoxGeometry(1, 1, 1);

// A striped, curling horn made from shrinking balls.
function horn(points, r0, r1, a, b) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const n = 13;
  const parts = Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1), p = curve.getPoint(t);
    return [ball, Math.floor(i / 2) % 2 ? a : b, p.toArray(), [0, 0, 0], r0 + (r1 - r0) * t];
  });
  const end = curve.getPoint(1);
  parts.push([ball, COLOR.sun, [end.x, end.y, end.z + 0.4], [0, 0, 0], r1 * 1.5]);
  return parts;
}

export class Jester {
  constructor(scene, paint, z) {
    const root = (this.root = new THREE.Group());
    root.position.z = z;
    scene.add(root);
    const head = (this.head = new THREE.Group());
    root.add(head);
    const add = (geo, mat = paint, to = head) => { const m = new THREE.Mesh(geo, mat); to.add(m); return m; };

    const lip = (x) => { const u = (x + 6.6) / 13.2; return 5 - 2 * u * (1 - u); };
    const mouth = new THREE.Shape();
    mouth.moveTo(-6.6, 5);
    mouth.quadraticCurveTo(0, 4, 6.6, 5);
    mouth.bezierCurveTo(6.5, -1.6, -6.5, -1.6, -6.6, 5);
    const rim = new THREE.CatmullRomCurve3(mouth.getPoints(20).map((p) => new THREE.Vector3(p.x, p.y, 4.8)), true);

    add(fuse([
      [new THREE.SphereGeometry(1, 30, 22), (x, y) => (y < -0.55 ? DEEP : SKIN), [0, 8.4, 0], [0, 0, 0], [11.6, 9.8, 4.5]],
      [new THREE.TubeGeometry(rim, 60, 0.42, 7, true), COLOR.flag],
      ...[-1, 1].flatMap((k) => [
        [ball, 0xff7fb0, [k * 7.6, 6.9, 3.2], [0, k * 0.4, 0], [1.7, 1.5, 0.5]],
        [ball, SKIN, [k * 11.6, 9.4, -0.4], [0, 0, k * -0.3], [1.9, 2.8, 1]],
        [ball, 0xff7fb0, [k * 11.8, 9.4, 0.4], [0, 0, k * -0.3], [1.1, 1.8, 0.6]],
      ]),
      [new THREE.CylinderGeometry(1, 1.04, 1, 28, 1, true), (x, _, w) => (Math.floor((Math.atan2(w, x) / Math.PI + 1) * 11) % 2 ? COLOR.sun : 0xffffff), [0, 15.7, 0], [0, 0, 0], [8.1, 2, 3.7]],
      ...horn([[0, 16.4, 0], [-0.6, 19.6, 0], [0.8, 22.6, 0], [2.6, 24.2, 0]], 3.6, 0.7, 0x8f7bff, COLOR.sun),
      ...horn([[-4.4, 16.6, 0], [-9, 19.8, 0], [-13.4, 18.8, 0.4], [-15, 14.8, 0.8]], 3, 0.7, COLOR.flag, 0xffffff),
      ...horn([[4.4, 16.6, 0], [9, 19.8, 0], [13.4, 18.8, 0.4], [15, 14.8, 0.8]], 3, 0.7, 0xff5fa2, 0xffffff),
    ]));
    // A dark mouth, so the balls stand out as they leave it.
    const hole = add(new THREE.ShapeGeometry(mouth, 20), new THREE.MeshBasicMaterial({ color: 0x1b0d45 }));
    hole.position.z = 4.7;
    this.teeth = add(fuse(Array.from({ length: 7 }, (_, i) => { const x = -4.8 + i * 1.6; return [cube, 0xffffff, [x, lip(x) - 0.55, 4.85], [0, 0, 0], [1.4, 1.3, 0.3]]; })));

    this.nose = add(ball, new THREE.MeshLambertMaterial({ color: COLOR.flag, emissive: COLOR.flag, emissiveIntensity: 0.45, flatShading: true }));
    this.nose.position.set(0, 8.1, 5);
    this.nose.scale.setScalar(1.35);

    const white = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8888aa, emissiveIntensity: 0.5 });
    const lidPaint = new THREE.MeshLambertMaterial({ color: DEEP, side: THREE.DoubleSide });
    const black = new THREE.MeshBasicMaterial({ color: COLOR.ink });
    this.eyes = [-1, 1].map((k) => {
      const eye = new THREE.Group();
      eye.position.set(k * 3.7, 11.4, 3.6);
      eye.scale.set(1, 1.1, 0.6);
      head.add(eye);
      add(new THREE.SphereGeometry(2.05, 22, 16), white, eye);
      const pupil = new THREE.Group();
      eye.add(pupil);
      add(new THREE.SphereGeometry(1, 18, 12), black, pupil);
      const glint = add(new THREE.SphereGeometry(0.32, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), pupil);
      glint.position.set(-0.32, 0.4, 0.9);
      const lid = add(new THREE.SphereGeometry(2.16, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), lidPaint, eye);
      const brow = add(new THREE.CapsuleGeometry(0.34, 2.6, 4, 8).rotateZ(Math.PI / 2), black);
      return { k, eye, pupil, lid, brow };
    });

    const spots = Array.from({ length: 22 }, (_, i) => { const a = Math.PI * (0.06 + (0.88 * i) / 21); return [Math.cos(a) * 8.2, 14.8 + Math.sin(a) * 0.2, Math.sin(a) * 3.9]; });
    this.bulbs = new Bulbs(head, spots, { size: 0.28, colors: [0xff5fa2, 0xffffff], beat: 5 });
    Object.assign(this, { time: 0, mood: 0, wide: 0, bump: 0, shake: 0, blink: 2, look: new THREE.Vector2() });
  }

  spit() { this.bump = 1; }
  laugh() { this.mood = -1; this.shake = 1.1; } // the player hit a bomb
  ouch() { this.wide = 1; this.shake = 0.5; this.blink = 0.25; } // a bolt came back
  wow() { this.wide = 1; } // a long streak

  // `x` and `y` say where the sword points, each from -1 to 1.
  update(dt, x, y) {
    this.time += dt;
    this.mood = ease(this.mood, 0, 1.1, dt);
    this.wide = ease(this.wide, 0, 1.3, dt);
    this.bump *= Math.exp(-9 * dt);
    this.shake *= Math.exp(-2.4 * dt);
    if ((this.blink -= dt) < -0.16) this.blink = 1.5 + Math.random() * 3;
    this.look.x = ease(this.look.x, clamp(x, -1, 1), 7, dt);
    this.look.y = ease(this.look.y, clamp(y, -1, 1), 7, dt);
    const { head, time } = this;
    const chuckle = this.mood < -0.15 ? Math.abs(Math.sin(time * 15)) * -this.mood : 0;
    head.position.y = Math.sin(time * 3.6) * 0.12 + chuckle * 0.7;
    head.rotation.z = Math.sin(time * 1.8) * 0.025 + Math.sin(time * 34) * this.shake * 0.05;
    head.scale.set(1 + this.bump * 0.035, 1 - this.bump * 0.04 + chuckle * 0.04, 1);
    this.nose.scale.setScalar(1.35 + this.bump * 0.3 + this.wide * 0.25);
    this.teeth.position.y = chuckle * -0.5;
    for (const { k, pupil, lid, brow } of this.eyes) {
      pupil.position.set(this.look.x * 0.85, -0.15 + this.look.y * 0.75, 1.35);
      pupil.scale.setScalar(1 - this.wide * 0.4);
      const shut = this.blink < 0 ? 1 : clamp(-this.mood * 0.45 - this.wide, -0.3, 0.6);
      lid.rotation.x = -0.75 + shut * 1.9;
      brow.position.set(k * 3.7, 14.1 + this.wide * 0.9 + this.mood * 0.4, 4.1);
      brow.rotation.z = k * (-0.16 - this.mood * 0.42);
    }
    this.bulbs.update(dt);
  }
}
