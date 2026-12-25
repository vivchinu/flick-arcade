// All sound is synthesised, so there are no audio files to load.
const NOTE = (n) => 55 * 2 ** (n / 12);
const SONGS = {
  blade: { bpm: 126, bass: [0, 0, 12, 0, 3, 3, 15, 10, 0, 0, 12, 0, 7, 5, 3, -2], kick: 'x...x...x...x...', hat: '..x...x...x...xx' },
  // A fairground waltz: four bars of three, with an organ tune on top.
  range: {
    bpm: 168, div: 2,
    bass: [0, null, 12, null, 12, null, 7, null, 12, null, 12, null, 5, null, 14, null, 14, null, 7, null, 11, null, 11, null],
    kick: 'x.....x.....x.....x.....', hat: '..x.x...x.x...x.x...x.x.',
    lead: [36, null, 40, 39, 40, null, 43, null, 40, null, 36, null, 38, null, 41, 40, 41, null, 47, null, 43, 42, 41, 38],
  },
  rings: { bpm: 116, bass: [0, null, 0, 0, 7, null, 0, null, 3, null, 3, 3, -2, null, -2, null], kick: 'x.......x.......', hat: '................', snare: 'x.xxx.x.x.xxx.xx' },
};

export class Sound {
  ctx = null;

  // Browsers only allow audio after a click or key press.
  start() {
    if (this.ctx) return this.ctx.resume();
    const ctx = (this.ctx = new AudioContext());
    const limiter = ctx.createDynamicsCompressor();
    limiter.connect(ctx.destination);
    this.out = ctx.createGain();
    this.out.gain.value = 0.7;
    this.out.connect(limiter);
    this.musicOut = ctx.createGain();
    this.musicOut.gain.value = 0.5;
    this.musicOut.connect(this.out);
    this.hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (this.wantMusic) this.music(this.wantMusic);
    if (this.wantLoop) this.loop(this.wantLoop);
  }

  #envelope(node, { g, t, at, attack = 0.004, out = this.out }) {
    const e = this.ctx.createGain();
    e.gain.setValueAtTime(0.0001, at);
    e.gain.exponentialRampToValueAtTime(g, at + attack);
    e.gain.exponentialRampToValueAtTime(0.0001, at + t);
    node.connect(e).connect(out);
  }

  tone({ f, to = f, t = 0.2, g = 0.2, type = 'sine', wait = 0, at = this.ctx?.currentTime + wait, out, attack }) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + t);
    this.#envelope(o, { g, t, at, out, attack });
    o.start(at);
    o.stop(at + t + 0.02);
  }

  noise({ f, to = f, t = 0.2, g = 0.2, type = 'bandpass', q = 1, wait = 0, at = this.ctx?.currentTime + wait, out }) {
    if (!this.ctx) return;
    const n = this.ctx.createBufferSource();
    n.buffer = this.hiss;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + t);
    n.connect(filter);
    this.#envelope(filter, { g, t, at, out });
    n.start(at, Math.random() * 0.5);
    n.stop(at + t + 0.02);
  }

  // `level` raises the pitch of streak sounds, or sets how loud a distant one is.
  play(name, level = 0) {
    if (!this.ctx) return;
    const lift = 2 ** (Math.min(level, 12) / 12);
    switch (name) {
      case 'join': [0, 4, 7, 12].forEach((n, i) => this.tone({ f: 440 * 2 ** (n / 12), t: 0.25, g: 0.18, type: 'triangle', wait: i * 0.08 })); break;
      case 'select': this.tone({ f: 520, to: 780, t: 0.14, g: 0.2, type: 'triangle' }); break;
      case 'count': this.tone({ f: 440, t: 0.18, g: 0.25, type: 'square' }); break;
      case 'go': this.tone({ f: 880, t: 0.5, g: 0.25, type: 'square' }); break;
      case 'slice':
        this.noise({ f: 5200, to: 900, t: 0.16, g: 0.5, q: 0.8 });
        this.tone({ f: 330 * lift, to: 660 * lift, t: 0.16, g: 0.16, type: 'triangle' }); break;
      case 'swing': this.noise({ f: 500, to: 1500, t: 0.18, g: 0.12, q: 2 }); break;
      case 'block':
        this.tone({ f: 1250, to: 700, t: 0.25, g: 0.2, type: 'square' });
        this.noise({ f: 3800, t: 0.12, g: 0.3 }); break;
      case 'boom':
        this.noise({ f: 900, to: 60, t: 0.7, g: 0.9, type: 'lowpass' });
        this.tone({ f: 120, to: 32, t: 0.6, g: 0.6 }); break;
      case 'hurt': this.tone({ f: 190, to: 70, t: 0.32, g: 0.4, type: 'sawtooth' }); break;
      case 'shot':
        this.noise({ f: 2600, to: 300, t: 0.14, g: 0.5, type: 'lowpass' });
        this.tone({ f: 700, to: 110, t: 0.13, g: 0.3, type: 'square' }); break;
      case 'squirt':
        this.noise({ f: 900, to: 3400, t: 0.2, g: 0.4, q: 1.5 });
        this.tone({ f: 300, to: 900, t: 0.12, g: 0.1 }); break;
      case 'gun':
        this.noise({ f: 1900, to: 500, t: 0.07, g: 0.3, type: 'lowpass' });
        this.tone({ f: 260, to: 90, t: 0.06, g: 0.14, type: 'square' }); break;
      case 'flak':
        this.noise({ f: 700, to: 120, t: 0.28, g: 0.45 * level, type: 'lowpass' }); break;
      case 'distant':
        this.noise({ f: 260, to: 45, t: 1.1, g: 0.8 * level, type: 'lowpass' });
        this.tone({ f: 70, to: 28, t: 0.8, g: 0.4 * level }); break;
      case 'quack':
        [0, 0.1].forEach((wait, i) => {
          this.tone({ f: (620 - i * 60) * lift, to: (380 - i * 40) * lift, t: 0.09, g: 0.16, type: 'sawtooth', wait });
          this.noise({ f: 1500 * lift, to: 900, t: 0.08, g: 0.3, q: 5, wait });
        }); break;
      case 'pop':
        this.noise({ f: 3000, to: 700, t: 0.07, g: 0.7, q: 0.7 });
        this.tone({ f: 520 * lift, to: 1040 * lift, t: 0.09, g: 0.2, type: 'triangle' }); break;
      case 'splash': this.noise({ f: 1900, to: 420, t: 0.32, g: 0.4, q: 0.8 }); break;
      case 'ting':
        this.tone({ f: 2100, to: 1900, t: 0.16, g: 0.12, type: 'triangle' });
        this.noise({ f: 5200, t: 0.04, g: 0.25 }); break;
      case 'launch':
        this.noise({ f: 500, to: 110, t: 0.2, g: 0.3 * level, type: 'lowpass' });
        this.tone({ f: 150, to: 60, t: 0.16, g: 0.25 * level }); break;
      case 'levelup': [0, 4, 7, 12, 16].forEach((n, i) => this.tone({ f: 523 * 2 ** (n / 12), t: 0.26, g: 0.15, type: 'square', wait: i * 0.05 }));
        this.noise({ f: 1200, to: 2600, t: 0.9, g: 0.12, q: 0.5 }); break;
      case 'laugh': [0, 1, 2, 3, 4].forEach((i) => {
        this.tone({ f: 330 - i * 28, to: 210 - i * 18, t: 0.13, g: 0.13, type: 'sawtooth', wait: 0.35 + i * 0.15 });
        this.noise({ f: 900 - i * 70, t: 0.1, g: 0.16, q: 4, wait: 0.35 + i * 0.15 });
      }); break;
      case 'empty': this.tone({ f: 200, t: 0.06, g: 0.15, type: 'square' }); break;
      case 'reload':
        this.noise({ f: 2200, t: 0.05, g: 0.35 });
        this.noise({ f: 3200, t: 0.06, g: 0.4, wait: 0.12 }); break;
      case 'target':
        this.tone({ f: 660 * lift, t: 0.22, g: 0.22, type: 'triangle' });
        this.noise({ f: 1400, t: 0.07, g: 0.35 }); break;
      case 'bonus': [0, 7, 12].forEach((n, i) => this.tone({ f: 660 * 2 ** (n / 12), t: 0.22, g: 0.2, type: 'triangle', wait: i * 0.06 })); break;
      case 'wrong': [0, 0.14].forEach((wait) => this.tone({ f: 150, t: 0.13, g: 0.3, type: 'sawtooth', wait })); break;
      case 'ring': [0, 5, 9].forEach((n, i) => this.tone({ f: 523 * lift * 2 ** (n / 12), t: 0.35, g: 0.17, wait: i * 0.05 })); break;
      case 'end': [12, 7, 4, 0].forEach((n, i) => this.tone({ f: 392 * 2 ** (n / 12), t: 0.4, g: 0.2, type: 'triangle', wait: i * 0.13 })); break;
    }
  }

  // A held sound whose pitch and loudness follow the player: blade hum, engine.
  loop(kind) {
    this.wantLoop = kind;
    if (!this.ctx) return;
    this.held?.stop();
    this.held = null;
    if (!kind) return;
    const { ctx } = this;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.connect(gain).connect(this.out);
    const base = kind === 'hum' ? 92 : 58;
    const oscs = [1, 1.007, 2.01].map((k) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = base * k;
      o.connect(filter);
      o.start();
      return { o, k };
    });
    this.held = {
      set(v) {
        const at = ctx.currentTime;
        for (const { o, k } of oscs) o.frequency.setTargetAtTime(base * k * (1 + v * 0.7), at, 0.04);
        filter.frequency.setTargetAtTime(260 + v * 1500, at, 0.04);
        gain.gain.setTargetAtTime(0.05 + v * 0.13, at, 0.04);
      },
      stop() {
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
        for (const { o } of oscs) o.stop(ctx.currentTime + 0.4);
      },
    };
    this.held.set(0);
  }
  setLoop(v) { this.held?.set(Math.max(0, Math.min(1, v))); }

  music(name) {
    this.wantMusic = name;
    clearInterval(this.beat);
    if (!this.ctx || !name) return;
    const song = SONGS[name];
    const step = 60 / song.bpm / (song.div ?? 4);
    let i = 0, at = this.ctx.currentTime + 0.1;
    this.beat = setInterval(() => {
      if (at < this.ctx.currentTime - 0.5) at = this.ctx.currentTime + 0.05; // tab was asleep
      while (at < this.ctx.currentTime + 0.2) {
        const k = i++ % song.bass.length, out = this.musicOut;
        if (song.kick[k] === 'x') this.tone({ f: 130, to: 42, t: 0.18, g: 0.6, at, out });
        if (song.hat[k] === 'x') this.noise({ f: 8500, t: 0.04, g: 0.14, type: 'highpass', at, out });
        if (song.snare?.[k] === 'x') this.noise({ f: 2600, t: 0.07, g: k % 4 ? 0.12 : 0.24, q: 0.6, at, out });
        if (song.bass[k] !== null) this.tone({ f: NOTE(song.bass[k]), t: step * 1.7, g: 0.24, type: 'triangle', at, out });
        const n = song.lead?.[k] ?? null;
        if (n !== null) for (const [type, up, g] of [['square', 1, 0.05], ['triangle', 2, 0.07]]) this.tone({ f: NOTE(n) * up, t: step * 1.5, g, type, at, out, attack: 0.015 });
        at += step;
      }
    }, 60);
  }
}
