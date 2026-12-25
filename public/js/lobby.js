// The lobby: a giant phone standing in the fairground. Its screen carries the QR
// code, and once someone joins it copies every move their real phone makes.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COLOR, canvasTexture, ease, fuse, glow, rand } from './kit.js';
import { CANDY, Fair, lawn } from './fair.js';

const W = 2.9, H = 5.9, D = 0.34, ROUND = 0.42;
const INK = '#3b2363', CLOUD = '#fff3fa', BUTTER = '#ffd45e';

// The whole fair at dusk, seen from its entrance.
function fairground(scene) {
  const fair = new Fair(scene);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(170, 40).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ map: lawn('#3a7f63', '#45906d', '#d58fa8') }));
  fair.root.add(ground);
  // A pink plaza with party confetti, where the phone stands.
  const plaza = [
    [new THREE.CylinderGeometry(12, 12, 0.06, 72), 0xf0a5c0, [2, 0.03, 0.5]],
    [new THREE.TorusGeometry(12, 0.16, 6, 72).rotateX(Math.PI / 2), 0xffffff, [2, 0.06, 0.5]],
    [new THREE.TorusGeometry(6.4, 0.07, 6, 60).rotateX(Math.PI / 2), 0xffd9e8, [2, 0.06, 0.5]],
  ];
  for (let i = 0; i < 260; i++) {
    const r = Math.sqrt(Math.random()) * 11.5, a = rand(0, 6.3);
    plaza.push([new THREE.CylinderGeometry(0.07, 0.07, 0.02, 6), CANDY[i % 6], [2 + Math.cos(a) * r, 0.08, 0.5 + Math.sin(a) * r], [0, 0, 0], [1, 1, rand(0.5, 1.6)]]);
  }
  fair.mesh(fuse(plaza));
  fair.root.position.y = -2.75;
  fair.wheel(17, -46, 14, -0.3);
  fair.coaster([[-60, 9, -58], [-40, 23, -66], [-20, 8, -58], [-2, 25, -72], [18, 11, -78], [44, 22, -76], [62, 8, -66], [30, 6, -92], [-34, 13, -90]]);
  fair.tent(-15, -34, 1.5, 0xff8fc0);
  fair.tent(-32, -30, 1.8, 0x8f7bff);
  fair.tent(31, -30, 1.4, 0x55b8f5);
  fair.booth(-9.5, -15, 0.5, 0xff8fc0, 1.25);
  fair.booth(12, -13, -0.55, 0xffa36b, 1.25);
  fair.airBalloon(-17, 19, -44, 1.5, 0xff8fc0, 0xffffff);
  fair.airBalloon(6, 21, -52, 1.3, COLOR.sun, 0xff8a5c);
  fair.airBalloon(27, 24, -52, 1.5, 0x55d8e8, 0xffffff);
  const posts = [];
  for (const [n, z] of [-6, -14, -22].entries()) {
    for (const x of [-6.6, 7.6]) {
      const c = [0xff8fc0, COLOR.sun, 0x55d8e8][n];
      for (let i = 0; i < 8; i++) posts.push([new THREE.CylinderGeometry(0.15, 0.15, 0.75, 10), i % 2 ? 0xffffff : c, [x, i * 0.75 + 0.37, z]]);
      posts.push([new THREE.IcosahedronGeometry(0.46, 2), c, [x, 6.3, z]]);
      if (n) fair.string([x, 5.9, z], [x, 5.9, z + 8], 0.9, { n: 10 });
    }
  }
  fair.mesh(fuse(posts));
  const people = [];
  for (const [x, z, n] of [[-9, -11, 7], [11.5, -9.5, 7], [-4, -19, 9], [6, -21, 9], [1, -27, 12]]) {
    for (let i = 0; i < n; i++) people.push([x + rand(-2.6, 2.6), 0, z + rand(-1.6, 1.6), rand(-0.8, 0.8)]);
  }
  fair.crowd(people);
  scene.fog = new THREE.Fog(0xc87fc0, 40, 150);
  scene.add(new THREE.HemisphereLight(0xffeaff, 0x9a6fd0, 2.5));
  const sun = new THREE.DirectionalLight(0xffd9b0, 2);
  sun.position.set(-6, 9, 9);
  scene.add(sun);
  return fair;
}

export class Lobby {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
    this.camera.position.set(0, 0.55, 9);
    this.camera.lookAt(0, 0.1, 0);
    this.fair = fairground(this.scene);

    this.phone = new THREE.Group();
    const slab = (w, h, r) => {
      const o = new THREE.Shape(), x = w / 2, y = h / 2;
      o.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0).lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2)
        .lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI).lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
      return o;
    };
    const bevel = 0.09;
    const shell = new THREE.ExtrudeGeometry(slab(W - bevel * 2, H - bevel * 2, ROUND - bevel),
      { depth: D - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 5, curveSegments: 14 });
    shell.translate(0, 0, -D / 2 + bevel);
    const body = new THREE.Mesh(shell, new THREE.MeshLambertMaterial({ color: 0x6b4bbd }));
    const glass = new THREE.ShapeGeometry(slab(W - 0.18, H - 0.18, ROUND - 0.09), 14);
    const at = glass.attributes.position, uv = glass.attributes.uv; // stretch the picture over the whole face
    for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / (W - 0.18) + 0.5, at.getY(i) / (H - 0.18) + 0.5);
    this.face = new THREE.Mesh(glass, new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
    this.face.position.z = D / 2 + 0.004;
    // Camera bump, so the back of the phone is recognisable when it turns over.
    const bump = new THREE.Mesh(new RoundedBoxGeometry(1, 1, 0.14, 5, 0.07),
      new THREE.MeshLambertMaterial({ color: 0xffd45e }));
    bump.position.set(-W / 2 + 0.75, H / 2 - 0.75, -D / 2 - 0.05);
    this.phone.add(body, this.face, bump);
    this.scene.add(this.phone);

    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      map: glow(0xffffff, 1).material.map, color: 0x4a1f63, opacity: 0.6, transparent: true, depthWrite: false, fog: false,
    }));
    this.shadow.position.y = -2.64;
    this.scene.add(this.shadow);

    this.live = false;
    this.held = null; // the sword, gun or plane being chosen
    this.x = 0;
    this.scale = 1;
    this.lift = 0;
    this.turn = new THREE.Quaternion();
    this.showCode();
  }

  #paint(draw) {
    this.face.material.map?.dispose();
    this.face.material.map = canvasTexture(1024, 2144, draw);
    this.face.material.needsUpdate = true;
  }

  showCode({ qr, address, code } = {}) {
    this.name = null;
    this.#paint((g, w, h) => {
      g.fillStyle = CLOUD;
      g.fillRect(0, 0, w, h);
      g.fillStyle = INK;
      g.textAlign = 'center';
      g.font = '148px "Modak"';
      g.fillText('Scan to play', w / 2, 330, w - 110);
      if (!qr) return;
      const cell = Math.floor((w - 170) / qr.size);
      const left = Math.round((w - cell * qr.size) / 2), top = 470;
      for (let i = 0; i < qr.bits.length; i++) {
        if (qr.bits[i] === '1') g.fillRect(left + (i % qr.size) * cell, top + Math.floor(i / qr.size) * cell, cell, cell);
      }
      g.font = '600 54px "Baloo 2"';
      g.fillText('No camera? Open', w / 2, 1490);
      g.fillText('and type this code', w / 2, 1634);
      g.font = '800 54px "Baloo 2"';
      const wide = g.measureText(address).width;
      if (wide > w - 110) g.font = `800 ${Math.floor((54 * (w - 110)) / wide)}px "Baloo 2"`;
      g.fillText(address, w / 2, 1562);
      g.fillStyle = BUTTER;
      g.beginPath(); g.roundRect(w / 2 - 340, 1688, 680, 252, 126); g.fill();
      g.fillStyle = INK;
      g.font = '800 200px "Baloo 2"';
      g.letterSpacing = '14px';
      g.fillText(code, w / 2 + 7, 1884, 620);
      g.letterSpacing = '0px';
    });
  }

  showPlayer(name) {
    this.name = name;
    // Names can be in any script; draw again once that part of the font is here.
    document.fonts.load('800 100px "Baloo 2"', name).then((f) => { if (f.length && this.name === name) this.#drawName(name); }).catch(() => {});
    this.#drawName(name);
  }

  #drawName(name) {
    this.#paint((g, w, h) => {
      const dusk = g.createLinearGradient(0, 0, 0, h);
      for (const [at, c] of [[0, '#6a4bc4'], [0.55, '#ff8fc0'], [1, '#ffc08a']]) dusk.addColorStop(at, c);
      g.fillStyle = dusk;
      g.fillRect(0, 0, w, h);
      g.fillStyle = BUTTER;
      g.beginPath(); g.arc(w / 2, h / 2, 400, 0, 7); g.fill();
      g.fillStyle = 'rgb(255 255 255 / .45)';
      g.beginPath(); g.ellipse(w / 2 - 150, h / 2 - 245, 120, 58, -0.6, 0, 7); g.fill();
      g.fillStyle = INK;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = /^[ -~]*$/.test(name) ? '230px "Modak"' : '800 260px "Baloo 2"';
      g.fillText(name, w / 2, h / 2 + 24, 660);
    });
  }

  // Swap the big phone for the chosen gear, held the way a phone is held.
  hold(gear, game) {
    if (this.held) this.scene.remove(this.held.grip);
    this.held = null;
    this.phone.visible = !gear;
    if (!gear) return;
    const grip = new THREE.Group(), turn = new THREE.Group();
    const [size, x, y, z] = { blade: [3.2, 0, -1.7, 0], range: [6.5, 0, 0, 0], rings: [0.42, 0, 0, 0] }[game];
    if (game === 'range') turn.rotation.x = Math.PI / 2; // barrel along the phone's top edge
    if (game === 'rings') turn.quaternion.set(0, Math.SQRT1_2, Math.SQRT1_2, 0); // nose likewise
    turn.scale.setScalar(size);
    turn.add(gear.root);
    grip.add(turn);
    this.scene.add(grip);
    this.held = { gear, grip, at: new THREE.Vector3(x, y, z), grow: 0 };
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    const half = 9 * Math.tan(THREE.MathUtils.degToRad(20)) * aspect;
    this.tall = aspect < 1.3; // no room beside the text, so sit below it (see screen.css)
    this.x = this.tall ? 0 : half - 2.35;
  }

  frame(dt, pose) {
    const { phone } = this;
    this.fair.update(dt, this.camera);
    this.scale = ease(this.scale, this.live ? (this.tall ? 0.36 : 0.5) : this.tall ? 0.68 : 0.87, 6, dt);
    this.lift = ease(this.lift, this.tall ? (this.live ? 0.95 : -0.85) : this.live ? 0.1 : 0.3, 6, dt);
    phone.position.set(this.x, this.lift, 0);
    phone.scale.setScalar(this.scale);
    if (this.live) phone.quaternion.fromArray(pose.quat);
    else phone.quaternion.slerp(this.turn, 1 - Math.exp(-8 * dt));
    this.shadow.position.x = this.x;
    if (!this.held) return;
    const { gear, grip, at } = this.held;
    this.held.grow = ease(this.held.grow, 1, 9, dt);
    grip.position.set(this.x, this.tall ? -0.7 : 0.2, 0).add(at);
    grip.scale.setScalar(this.held.grow);
    grip.quaternion.fromArray(pose.quat);
    gear.update(dt);
  }
}
