// Plays without a server of our own. The big screen's page runs the room, and
// phones connect straight to it over WebRTC. The free PeerJS service only
// introduces them (and passes data along on networks that block direct links).
import { Rooms, randomCode } from './rooms.js';
import { randomId } from './net.js';
import { qr } from './qr.js';

const NAME = (code) => `flick-arcade-room-${code}`;
const BEAT = 2000, SILENT = 7000, SLOW = 20_000; // ms between signs of life, how long to wait for one, and for a first one
const SCORES = 'flick-scores';
const LINK = { serialization: 'raw', reliable: true };

let library = null;
const loadPeer = () => (library ??= import('../vendor/peerjs.min.js').then(() => globalThis.peerjs.Peer))
  .catch((e) => { library = null; throw e; });

// Keeps both ends honest: phones go quiet without saying goodbye when they lock.
function watch(link, onText, onGone) {
  let heard = performance.now(), over = false;
  const finish = () => {
    if (over) return;
    over = true;
    clearInterval(beat);
    link.close();
    onGone();
  };
  const beat = setInterval(() => {
    if (performance.now() - heard > (link.open ? SILENT : SLOW)) finish();
    else if (link.open) link.send('.');
  }, BEAT);
  link.on('data', (s) => { heard = performance.now(); if (s !== '.' && !over) onText(s); });
  link.on('open', () => { heard = performance.now(); });
  link.on('close', finish);
  link.on('error', finish);
  return finish;
}

// ------------------------------------------------------------- the big screen

export class ScreenNet {
  constructor({ hello, onMessage, onStatus = () => {} }) {
    Object.assign(this, { onMessage, onStatus });
    const { code = randomCode(), token = randomId() } = hello();
    Object.assign(this, { code, token, open: false, tries: 0, stopped: false });
    this.rooms = new Rooms({
      keepCode: true,
      saved: read(SCORES),
      onScores: (scores) => { try { localStorage.setItem(SCORES, JSON.stringify(scores)); } catch { /* private window */ } },
      joinInfo: (c) => {
        const url = new URL(`play?r=${c}`, document.baseURI).href;
        return { url, qr: qr(this.maker, url) };
      },
    });
    this.others = new BroadcastChannel('flick-arcade');
    this.others.onmessage = (e) => { if (e.data === this.code) { this.stop(); onMessage({ t: 'replaced' }); } };
    this.others.postMessage(code);
    addEventListener('pagehide', () => this.peer?.destroy());
    addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
    this.#register();
  }

  send(msg) { if (this.me) this.rooms.receive(this.me, JSON.stringify(msg)); }

  stop() {
    this.stopped = true;
    this.peer?.destroy();
  }

  // Claim this room's name, so phones that scan the code can find us.
  async #register() {
    if (this.stopped) return;
    let Peer;
    try {
      [Peer, this.maker] = await Promise.all([loadPeer(), this.maker ?? import('../vendor/qrcode.mjs').then((m) => m.default)]);
    } catch { return this.#later(); }
    const peer = (this.peer = new Peer(NAME(this.code), { token: this.token, debug: 0 }));
    peer.on('open', () => {
      this.tries = 0;
      clearTimeout(this.alarm);
      this.open = true;
      this.#host();
      this.onStatus(true);
    });
    peer.on('connection', (link) => this.#welcome(link));
    peer.on('error', (e) => { if (e.type === 'unavailable-id' && !this.me) this.code = randomCode(); });
    // Losing the introduction service leaves joined phones alone, so only worry
    // people about it when it lasts and nobody is playing.
    peer.on('disconnected', () => {
      if (this.stopped || peer.destroyed) return;
      this.#worry();
      setTimeout(() => { if (!this.stopped && !peer.destroyed && peer.disconnected) peer.reconnect(); }, this.#wait());
    });
    peer.on('close', () => this.#later());
  }

  #wait() { return Math.min(8000, 400 * 2 ** this.tries++); }
  #later() {
    if (this.stopped) return;
    this.#worry();
    setTimeout(() => this.#register(), this.#wait());
  }
  #worry() {
    this.open = false;
    clearTimeout(this.alarm);
    this.alarm = setTimeout(() => { if (!this.busy) this.onStatus(false); }, 6000);
  }

  // Our own page takes the big screen's seat in the room.
  #host() {
    if (this.me) return;
    this.me = this.rooms.connect({
      host: location.host,
      close: () => {},
      sendRaw: (s) => {
        const m = JSON.parse(s);
        if (m.t === 'line') this.busy = !!m.player;
        queueMicrotask(() => this.onMessage(m));
      },
    });
    this.send({ t: 'host', code: this.code, token: this.token });
  }

  #welcome(link) {
    const conn = this.rooms.connect({
      host: location.host,
      sendRaw: (s) => { if (link.open) link.send(s); },
      close: () => finish(),
    });
    const finish = watch(link, (s) => { if (typeof s === 'string' && s.length < 32_768) this.rooms.receive(conn, s); },
      () => this.rooms.disconnect(conn));
  }
}

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; }
}

// ------------------------------------------------------------------- a phone

export class PhoneNet {
  constructor({ hello, onMessage, onStatus = () => {} }) {
    Object.assign(this, { hello, onMessage, onStatus, open: false, tries: 0, missing: 0, stopped: false });
    this.#connect();
  }

  send(msg) { this.sendRaw(JSON.stringify(msg)); }
  sendRaw(s) { if (this.open) this.link.send(s); }
  // For motion samples: drop instead of queueing when the link is behind.
  sendLatest(s) { if (this.open && this.link.dataChannel.bufferedAmount < 2000) this.link.send(s); }

  stop() {
    this.stopped = true;
    this.#teardown();
  }

  #teardown() {
    clearTimeout(this.giveUp);
    const { peer } = this;
    this.peer = this.link = null;
    this.open = false;
    setTimeout(() => peer?.destroy(), 200); // let a goodbye get through first
  }

  async #connect() {
    if (this.stopped) return;
    const attempt = (this.attempt = {});
    const failed = () => {
      if (this.attempt !== attempt || this.stopped) return;
      this.attempt = null;
      this.#teardown();
      this.tries++;
      this.onStatus(false);
      setTimeout(() => this.#connect(), Math.min(4000, 250 * 2 ** this.tries));
    };
    this.giveUp = setTimeout(failed, 12_000);
    let Peer;
    try { Peer = await loadPeer(); } catch { return failed(); }
    if (this.stopped || this.attempt !== attempt) return;
    const peer = (this.peer = new Peer(`flick-arcade-phone-${randomId()}`, { debug: 0 }));
    peer.on('error', (e) => {
      if (this.open || this.attempt !== attempt) return;
      // Nobody has that code. A game we were in may only be reloading, so wait longer.
      if (e.type === 'peer-unavailable' && ++this.missing >= (this.known ? 5 : 2)) return this.onMessage({ t: 'noroom' });
      failed();
    });
    peer.on('open', () => {
      if (this.link || this.attempt !== attempt) return;
      const link = (this.link = peer.connect(NAME(this.hello().code), LINK));
      link.on('open', () => {
        if (this.attempt !== attempt) return;
        clearTimeout(this.giveUp);
        this.open = this.known = true;
        this.tries = this.missing = 0;
        this.send(this.hello());
        this.onStatus(true);
      });
      watch(link, (s) => { if (this.attempt === attempt) this.onMessage(JSON.parse(s)); }, failed);
    });
  }
}
