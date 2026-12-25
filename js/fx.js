// Bright, flat, comic-style effects: drifting shapes, slashes and shock rings.
import * as THREE from 'three';
import { canvasTexture, rand } from './kit.js';

const SHAPES = {
  dot: (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 30); r.addColorStop(0, '#fff'); r.addColorStop(0.35, 'rgba(255,255,255,.8)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); },
  star: (g) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 12 : 29; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.fill(); },
  twinkle: (g) => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, r = i % 2 ? 6 : 31; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.fill(); },
  flake: (g) => { g.lineWidth = 5; g.lineCap = 'round'; for (let i = 0; i < 6; i++) { g.save(); g.translate(32, 32); g.rotate((i * Math.PI) / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -27); g.moveTo(-8, -23); g.lineTo(0, -15); g.lineTo(8, -23); g.stroke(); g.restore(); } },
  flame: (g) => { g.beginPath(); g.moveTo(32, 3); g.bezierCurveTo(40, 20, 54, 28, 50, 44); g.bezierCurveTo(46, 62, 18, 62, 14, 44); g.bezierCurveTo(11, 32, 26, 26, 32, 3); g.fill(); },
  drop: (g) => { g.beginPath(); g.moveTo(32, 4); g.bezierCurveTo(38, 22, 50, 30, 50, 43); g.arc(32, 43, 18, 0, Math.PI); g.bezierCurveTo(14, 30, 26, 22, 32, 4); g.fill(); },
  paper: (g) => g.fillRect(14, 20, 36, 24),
  feather: (g) => { g.beginPath(); g.ellipse(32, 30, 11, 27, 0, 0, 7); g.fill(); g.globalCompositeOperation = 'destination-out'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(32, 10); g.lineTo(32, 60); g.moveTo(32, 30); g.lineTo(46, 20); g.moveTo(32, 40); g.lineTo(18, 30); g.stroke(); },
};

// Hundreds of small shapes drawn in one go. `glow` adds light; without it they
// look like paper.
export class Motes {
  constructor(scene, shape, { max = 300, glow = true } = {}) {
    this.max = max;
    this.next = 0;
    this.items = Array.from({ length: max }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), c: new THREE.Color(), life: 0 }));
    const geo = new THREE.BufferGeometry();
    const attr = (name, n) => { const a = new THREE.BufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    this.pos = attr('position', 3);
    this.col = attr('tint', 3);
    this.look = attr('look', 3); // size, turn, opacity
    this.uniforms = { map: { value: canvasTexture(64, 64, (g) => { g.fillStyle = g.strokeStyle = '#fff'; SHAPES[shape](g); }) }, high: { value: 800 } };
    this.points = new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute vec3 tint, look; uniform float high; varying vec3 c; varying vec2 l;
        void main() { c = tint; l = look.yz; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p;
          gl_PointSize = look.z <= 0. ? 0. : min(look.x * projectionMatrix[1][1] * high * .5 / max(.1, -p.z), 260.); }`,
      fragmentShader: `uniform sampler2D map; varying vec3 c; varying vec2 l;
        void main() { vec2 p = gl_PointCoord - .5; float s = sin(l.x), k = cos(l.x); vec2 q = vec2(p.x * k - p.y * s, p.x * s + p.y * k) + .5;
          if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) discard;
          float a = texture2D(map, vec2(q.x, 1. - q.y)).a * l.y; if (a < .01) discard; gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    }));
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (r) => { this.uniforms.high.value = r.getDrawingBufferSize(size).y; };
    this.points.frustumCulled = false;
    geo.setDrawRange(0, 0);
    scene.add(this.points);
  }

  add(at, color, { v = null, speed = 1, life = 0.8, size = 0.12, gravity = 0, drag = 0, spin = 3, grow = 0 } = {}) {
    const i = this.next, it = this.items[i];
    this.next = (i + 1) % this.max;
    it.p.copy(at);
    it.v.randomDirection().multiplyScalar(speed * rand(0.4, 1));
    if (v) it.v.add(v);
    Object.assign(it, { life: life * rand(0.7, 1.1), size: size * rand(0.7, 1.3), gravity, drag, grow, turn: rand(0, 6), spin: rand(-spin, spin) });
    it.span = it.life;
    it.c.set(color);
  }
  burst(at, colors, count, options) {
    const list = [colors].flat();
    for (let i = 0; i < count; i++) this.add(at, list[i % list.length], options);
  }

  update(dt) {
    let n = 0;
    for (const it of this.items) {
      if ((it.life -= dt) <= 0) continue;
      const i = n++;
      it.v.y -= it.gravity * dt;
      if (it.drag) it.v.multiplyScalar(Math.exp(-it.drag * dt));
      it.p.addScaledVector(it.v, dt).toArray(this.pos.array, i * 3);
      const left = it.life / it.span;
      this.look.array[i * 3] = it.size * (1 + it.grow * (1 - left));
      this.look.array[i * 3 + 1] = it.turn += it.spin * dt;
      this.look.array[i * 3 + 2] = Math.min(1, left * 2.2);
      it.c.toArray(this.col.array, i * 3);
    }
    this.points.geometry.setDrawRange(0, n);
    for (const a of [this.pos, this.look, this.col]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 3); a.needsUpdate = n > 0; }
  }
}

// Slashes and rings that flash up facing the camera, then are gone.
export class Flashes {
  constructor(scene, camera, max = 14) {
    this.camera = camera;
    this.next = 0;
    const plane = new THREE.PlaneGeometry(1, 1);
    this.items = Array.from({ length: max }, () => {
      const m = new THREE.Mesh(plane, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
        uniforms: { t: { value: 1 }, kind: { value: 0 }, color: { value: new THREE.Color() } },
        vertexShader: 'varying vec2 p; void main() { p = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `uniform float t, kind; uniform vec3 color; varying vec2 p;
          void main() {
            float a, hot;
            if (kind < .5) { // a crescent that wipes along its own length
              float w = .19 * max(0., 1. - p.x * p.x) * (1. - t * .7), d = abs(p.y + .3 * p.x * p.x - .12);
              float head = t * 3.4 - 1.;
              a = smoothstep(w, w * .35, d) * smoothstep(head + .05, head - .1, p.x) * smoothstep(head - 2.4, head - 1.2, p.x);
              hot = smoothstep(w * .55, 0., d);
            } else if (kind < 1.5) { // a shock ring
              float r = length(p), e = 1. - pow(1. - t, 3.), w = .16 * (1. - t);
              a = smoothstep(w, 0., abs(r - e * .84)) * (1. - t); hot = a * .5;
            } else { // a comic starburst
              float ang = atan(p.y, p.x), r = length(p), s = .34 + .5 * pow(abs(cos(ang * 4.)), 6.);
              a = smoothstep(s, s * .6, r / (.3 + t)) * (1. - t); hot = smoothstep(s * .55, 0., r);
            }
            gl_FragColor = vec4(mix(color, vec3(1.), hot * .6), a * .75);
            #include <colorspace_fragment>
          }`,
      }));
      m.visible = false;
      m.renderOrder = 5;
      m.frustumCulled = false;
      scene.add(m);
      return m;
    });
  }

  show(kind, at, color, size, { turn = 0, life = 0.28 } = {}) {
    const m = this.items[this.next = (this.next + 1) % this.items.length];
    m.position.copy(at);
    m.scale.setScalar(size);
    m.turn = turn;
    m.age = 0;
    m.life = life;
    m.material.uniforms.kind.value = { slash: 0, ring: 1, star: 2 }[kind];
    m.material.uniforms.color.value.set(color);
    m.visible = true;
  }

  update(dt) {
    for (const m of this.items) {
      if (!m.visible) continue;
      m.age += dt;
      m.visible = m.age < m.life;
      m.material.uniforms.t.value = Math.min(1, m.age / m.life);
      m.quaternion.copy(this.camera.quaternion);
      m.rotateZ(m.turn);
    }
  }
}
