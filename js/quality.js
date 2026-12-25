// Decides how much to draw. A fast computer gets everything. A slow one gets
// fewer pixels first, then no shadows and thinner crowds, so the game stays
// smooth instead of pretty.
const FULL_HD = 2.1e6; // pixels; enough even on a 4K screen, where more only costs speed
const LATE = 0.0215; // seconds between frames that count as lagging
const BUSY = 11; // milliseconds of drawing that leave too little room in a 60 Hz frame
const LEAST = 0.2; // never draw less than this share of the pixels
const KEEP = 24 * 3600 * 1000; // remember a slow computer for a day

export class Quality {
  constructor({ pixels = FULL_HD, share = 1, lite = false } = {}) {
    Object.assign(this, { pixels, share, lite, first: share, settled: false, pause: 2, tries: 0, asking: false });
    this.#restart();
  }

  // Canvas pixels per page pixel. `least` keeps the QR code sharp enough to scan.
  ratio(width, height, screenRatio = 1, least = 0) {
    const room = Math.sqrt((this.pixels * Math.max(this.share, least)) / (width * height));
    return Math.min(1.5, screenRatio, room);
  }

  // Ignore the next moments, for example while a game is being set up.
  rest(seconds = 1.5) {
    this.pause = Math.max(this.pause, seconds);
    this.#restart();
  }

  #restart() { this.time = this.late = 0; this.asking = false; this.costs = []; }

  // Call with the time since the last frame. When frames keep coming late it
  // starts `asking` how long the drawing itself takes.
  watch(gap) {
    if (gap > 0.25) return this.#restart(); // hidden tab, or a one-off hitch
    if (this.pause > 0) { this.pause -= gap; return; }
    if (this.asking || this.settled) return;
    this.time += gap;
    if (gap > LATE) this.late += gap;
    if (this.time < 1.2) return;
    const slow = this.late / this.time > 0.45;
    this.#restart();
    this.asking = slow;
  }

  // The answer, in milliseconds. True means there is less to draw from now on.
  answer(cost) {
    this.costs.push(cost);
    if (this.costs.length < 5) return false;
    const usual = this.costs.sort((a, b) => a - b)[2];
    this.#restart();
    // Drawing is quick, so the browser is holding frames back (a 30 Hz screen,
    // battery saver, a covered window). A worse picture wouldn't help.
    if (usual < BUSY) { this.pause = 15; return false; }
    // Fewer pixels didn't make it faster, so the processor is what's slow:
    // give them back and draw fewer things instead.
    if (this.tries && usual > this.slowest * 0.92) {
      this.share = this.first;
      this.lite = this.settled = true;
      return true;
    }
    if (!this.tries++) this.slowest = usual;
    return this.lower();
  }

  lower() {
    if (this.share <= LEAST) return false;
    this.share = Math.max(LEAST, this.share * 0.7);
    if (this.share < 0.5) this.lite = true;
    this.pause = 0.5;
    return true;
  }
}

// A first guess from what the browser tells us about this machine.
export function guess({ agent = '', cores = 8, memory = 8, touch = false, width = 1920, height = 1080 } = {}) {
  const tv = /\bTV\b|SmartTV|Tizen|Web0S|webOS|\bAFT[A-Z]|CrKey|BRAVIA/i.test(agent);
  const phone = touch && Math.min(width, height) < 850;
  const weak = tv || phone || cores <= 2 || memory <= 2 || (cores <= 4 && memory <= 4);
  return weak ? { share: 0.5, lite: true } : { share: 1, lite: false };
}

const KEY = 'flick-speed';
function recall() {
  try {
    const m = JSON.parse(localStorage.getItem(KEY));
    return m && Date.now() - m.at < KEEP ? { share: m.share, lite: m.lite } : null;
  } catch { return null; }
}

// The one everything on the big screen shares.
export const quality = new Quality(globalThis.document ? recall() ?? guess({
  agent: navigator.userAgent, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory,
  touch: matchMedia('(pointer: coarse)').matches, width: screen.width, height: screen.height,
}) : {});

export function remember() {
  try { localStorage.setItem(KEY, JSON.stringify({ share: quality.share, lite: quality.lite, at: Date.now() })); } catch { /* private window */ }
}
