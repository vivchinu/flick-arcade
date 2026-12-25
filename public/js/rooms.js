// Rooms pair one big screen with a line of phones. The phone at the front of the
// line is the controller; everyone else waits their turn. The same rules run in
// server.js and, on GitHub Pages, inside the big screen's own page.

const GAMES = ['blade', 'range', 'rings'];
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes (0/O, 1/I/L)
const BOARD_SIZE = 5;
const MAX_ROOMS = 500;
const MAX_LINE = 30;

export const randomCode = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => LETTERS[n % LETTERS.length]).join('');

export const cleanName = (s) =>
  String(s ?? '').replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 12).trim() || 'Player';

export class Rooms {
  // `keepCode` lets a big screen bring its own code, for when it is the only one here.
  constructor({ saved = {}, onScores = () => {}, joinInfo = () => ({}), phoneGrace = 15_000, screenGrace = 300_000, keepCode = false } = {}) {
    Object.assign(this, { onScores, joinInfo, phoneGrace, screenGrace, keepCode });
    this.rooms = new Map();
    this.scores = Object.fromEntries(GAMES.map((g) => [g, Array.isArray(saved?.[g]) ? saved[g].slice(0, BOARD_SIZE) : []]));
  }

  // --- connections. A conn is { host, sendRaw, close } plus the role it takes on.

  connect(conn) { conn.role = null; return conn; }
  #send(conn, msg) { conn?.sendRaw(JSON.stringify(msg)); }

  receive(conn, raw) {
    // Motion samples arrive ~60 times a second, so pass them straight through.
    if (raw.startsWith('["i"')) {
      const { room, phone } = conn;
      if (phone && room.line[0] === phone) room.screen?.sendRaw(raw);
      return;
    }
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (conn.role === 'screen') this.#fromScreen(conn, m);
    else if (conn.role === 'phone') this.#fromPhone(conn, m);
    else if (m.t === 'host') this.#host(conn, m);
    else if (m.t === 'join') this.#join(conn, m);
  }

  disconnect(conn) {
    const { room, phone } = conn;
    if (conn.role === 'screen' && room.screen === conn) {
      room.screen = null;
      for (const p of room.line) this.#send(p.conn, { t: 'screen', on: false });
      room.timer = setTimeout(() => this.#closeRoom(room), this.screenGrace);
      room.timer.unref?.();
    } else if (conn.role === 'phone' && phone.conn === conn) {
      phone.conn = null;
      // Hold the place briefly: phones drop out when the screen locks.
      phone.timer = setTimeout(() => this.#leave(room, phone), this.phoneGrace);
      phone.timer.unref?.();
      this.#announce(room);
    }
    conn.role = null;
  }

  // --- big screen

  #host(conn, { code, token }) {
    let room = this.rooms.get(code);
    if (room && room.token === token) {
      clearTimeout(room.timer);
      if (room.screen && room.screen !== conn) {
        const old = room.screen;
        room.screen = null;
        old.role = null;
        this.#send(old, { t: 'replaced' });
        old.close();
      }
    } else {
      if (this.rooms.size >= MAX_ROOMS) return this.#send(conn, { t: 'full' });
      room = { code: this.keepCode && code ? code : this.#newCode(), token: (this.keepCode && token) || crypto.randomUUID(), screen: null, line: [], timer: null };
      this.rooms.set(room.code, room);
    }
    room.screen = conn;
    conn.role = 'screen';
    conn.room = room;
    this.#send(conn, { t: 'hosted', code: room.code, token: room.token,
      ...this.joinInfo(room.code, conn.host), scores: this.scores });
    for (const p of room.line) this.#send(p.conn, { t: 'screen', on: true });
    this.#announce(room);
  }

  #fromScreen(conn, m) {
    const { room } = conn;
    if (m.t === 'to') this.#send(room.line[0]?.conn, { t: 'from', d: m.d });
    else if (m.t === 'next') this.#next(room);
    else if (m.t === 'score') this.#score(conn, m);
  }

  // The current player goes to the back of the line; the next connected one steps up.
  #next(room) {
    const next = room.line.findIndex((p, i) => i > 0 && p.conn);
    if (next < 0) return;
    room.line.push(...room.line.splice(0, next));
    this.#announce(room);
  }

  refreshJoinInfo() {
    for (const room of this.rooms.values()) {
      this.#send(room.screen, { t: 'link', ...this.joinInfo(room.code, room.screen?.host) });
    }
  }

  // --- phones

  #join(conn, { code, id, name }) {
    const room = this.rooms.get(String(code ?? '').toUpperCase());
    if (!room) return this.#send(conn, { t: 'noroom' });
    if (typeof id !== 'string' || !/^[\w-]{16,64}$/.test(id)) return;
    let phone = room.line.find((p) => p.id === id);
    if (phone) {
      clearTimeout(phone.timer);
      const old = phone.conn;
      if (old && old !== conn) { phone.conn = null; old.role = null; old.close(); }
    } else {
      if (room.line.length >= MAX_LINE) return this.#send(conn, { t: 'full' });
      phone = { id, tag: crypto.randomUUID().slice(0, 8), timer: null };
      room.line.push(phone);
    }
    phone.conn = conn;
    phone.name = cleanName(name);
    Object.assign(conn, { role: 'phone', room, phone });
    this.#send(conn, { t: 'joined', name: phone.name, screen: !!room.screen });
    this.#announce(room);
  }

  #fromPhone(conn, m) {
    const { room, phone } = conn;
    if (m.t === 'leave') {
      conn.role = null;
      this.#leave(room, phone);
    } else if (m.t === 'act' && room.line[0] === phone) {
      this.#send(room.screen, { t: 'act', d: m.d });
    }
  }

  #leave(room, phone) {
    clearTimeout(phone.timer);
    const i = room.line.indexOf(phone);
    if (i < 0) return;
    room.line.splice(i, 1);
    this.#announce(room);
  }

  #announce(room) {
    const [front, ...rest] = room.line;
    this.#send(room.screen, {
      t: 'line',
      player: front ? { tag: front.tag, name: front.name, here: !!front.conn } : null,
      waiting: rest.filter((p) => p.conn).map((p) => p.name),
    });
    room.line.forEach((p, i) => this.#send(p.conn, { t: 'place', place: i, tag: p.tag }));
  }

  #closeRoom(room) {
    for (const p of room.line) {
      clearTimeout(p.timer);
      this.#send(p.conn, { t: 'noroom' });
      if (p.conn) p.conn.role = null;
    }
    this.rooms.delete(room.code);
  }

  #newCode() {
    for (;;) {
      const code = randomCode();
      if (!this.rooms.has(code)) return code;
    }
  }

  // --- scores

  #score(conn, { game, score }) {
    const player = conn.room.line[0];
    if (!GAMES.includes(game) || !Number.isFinite(score) || !player) return;
    const entry = { name: player.name, score: Math.max(0, Math.min(999_999, Math.round(score))) };
    const board = this.scores[game];
    let place = -1;
    if (entry.score > 0) {
      const at = board.findIndex((s) => s.score < entry.score);
      place = at < 0 ? board.length : at;
      board.splice(place, 0, entry);
      board.length = Math.min(board.length, BOARD_SIZE);
      if (place >= BOARD_SIZE) place = -1;
    }
    if (place >= 0) this.onScores(this.scores);
    for (const room of this.rooms.values()) {
      this.#send(room.screen, { t: 'scores', scores: this.scores });
    }
    this.#send(conn, { t: 'placed', game, place });
  }
}
