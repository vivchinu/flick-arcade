// Slides layered pictures against each other so they look deep. Anything with
// data-depth moves: positive numbers float towards the viewer, negative ones
// sit further back. The phone feeds it tilt; without a sensor it follows the
// pointer, or drifts gently by itself.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v) => Math.max(-1, Math.min(1, v));

export class Parallax {
  constructor({ unit = () => innerWidth / 375, root = document } = {}) {
    this.unit = unit;
    this.x = this.y = 0;
    this.layers = [...root.querySelectorAll('[data-depth]')].map((el) => ({ el, depth: Number(el.dataset.depth) }));
    this.leaners = [...root.querySelectorAll('[data-lean]')].map((el) => ({ el, by: Number(el.dataset.lean) }));
    this.rest = null; // the angle the phone is usually held at
    this.pointer = null;
    this.on = true;
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch') this.pointer = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 };
    });
    document.documentElement.addEventListener('pointerleave', () => { this.pointer = null; });
    let last = performance.now(), looked = -Infinity, was = false, slow = 0;
    const step = (now) => {
      requestAnimationFrame(step);
      const gap = (now - last) / 1000;
      last = now;
      if (!this.on || calm.matches) { was = false; return; }
      // Asking the page what is showing is slow, so only do it now and then.
      if (!was || now - looked > 400) { looked = now; was = true; this.#look(); }
      this.#move(now / 1000, Math.min(0.1, gap));
      // A phone that can't keep up stops leaning its cards.
      if (gap < 0.25) slow = Math.max(0, slow + (gap > 0.03 ? gap : -gap));
      if (slow > 1.5 && this.leaners.length) {
        for (const { el } of this.leaners) el.style.transform = '';
        this.leaners = this.leaning = [];
      }
    };
    requestAnimationFrame(step);
  }

  #look() {
    this.u = this.unit();
    this.showing = this.layers.filter((l) => l.el.offsetParent);
    this.leaning = this.leaners.filter((l) => l.el.offsetParent);
    this.at = null;
  }

  // Which way is up, seen from the phone: x to its right edge, y to its top
  // edge, z out of the screen. Smooth at every angle, unlike the raw readings.
  tilt([x, y, z]) { this.up = { side: Math.asin(clamp(x)), nod: Math.atan2(z, y) }; }

  #aim(t, dt) {
    if (this.up) {
      const { side, nod } = this.up;
      this.rest ??= { side, nod };
      // However the phone is held slowly becomes the middle.
      const k = 1 - Math.exp(-0.5 * dt), turn = Math.atan2(Math.sin(nod - this.rest.nod), Math.cos(nod - this.rest.nod));
      this.rest.side += (side - this.rest.side) * k;
      this.rest.nod += turn * k;
      return [clamp((side - this.rest.side) * -2.6), clamp(turn * 2.6)];
    }
    if (this.pointer) return [this.pointer.x, this.pointer.y];
    return [Math.sin(t * 0.7) * 0.55, Math.cos(t * 0.53) * 0.4];
  }

  #move(t, dt) {
    const [x, y] = this.#aim(t, dt), k = 1 - Math.exp(-9 * dt), u = this.u;
    this.x += (x - this.x) * k;
    this.y += (y - this.y) * k;
    if (this.at && Math.hypot(this.x - this.at[0], this.y - this.at[1]) < 0.004) return; // too little to see
    this.at = [this.x, this.y];
    for (const { el, depth } of this.showing) {
      el.style.translate = `${(this.x * depth * u).toFixed(2)}px ${(this.y * depth * u * 0.7).toFixed(2)}px`;
    }
    for (const { el, by } of this.leaning) {
      el.style.transform = `perspective(900px) rotateX(${(-this.y * by).toFixed(2)}deg) rotateY(${(this.x * by).toFixed(2)}deg)`;
    }
  }
}
