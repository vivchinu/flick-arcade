// Connection to the server. Uses a WebSocket, and falls back to server-sent
// events plus POST when the browser refuses one.
export function randomId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export class Net {
  constructor({ hello, onMessage, onStatus = () => {}, force = null }) {
    Object.assign(this, { hello, onMessage, onStatus, force });
    this.mode = force ?? 'ws';
    this.wsWorked = false;
    this.tries = 0;
    this.open = false;
    this.stopped = false;
    this.#connect();
  }

  send(msg) { this.sendRaw(JSON.stringify(msg)); }

  sendRaw(s) {
    if (!this.open) return;
    if (this.mode === 'ws') return this.ws.send(s);
    this.queue.push(s);
    this.#flush();
  }

  // For motion samples: drop instead of queueing when the link is behind.
  sendLatest(s) {
    if (!this.open) return;
    if (this.mode === 'ws') {
      if (this.ws.bufferedAmount < 2000) this.ws.send(s);
    } else {
      this.latest = s;
      this.#flush();
    }
  }

  stop() {
    this.stopped = true;
    this.#teardown();
  }

  #connect() {
    if (this.stopped) return;
    this.queue = [];
    this.latest = null;
    this.posting = false;
    const attempt = (this.attempt = {});
    const live = () => this.attempt === attempt;
    const opened = () => {
      if (!live()) return;
      clearTimeout(this.giveUp);
      this.open = true;
      this.tries = 0;
      this.send(this.hello());
      this.onStatus(true);
    };
    const failed = () => {
      if (!live()) return;
      clearTimeout(this.giveUp);
      this.#teardown();
      if (!this.wsWorked && !this.force) this.mode = this.mode === 'ws' ? 'http' : 'ws';
      this.tries++;
      this.onStatus(false);
      setTimeout(() => this.#connect(), Math.min(4000, 250 * 2 ** this.tries));
    };
    this.failed = failed;
    const read = (e) => { if (live()) this.onMessage(JSON.parse(e.data)); };

    this.giveUp = setTimeout(failed, 5000);
    if (this.mode === 'ws') {
      const ws = (this.ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/ws`));
      ws.onopen = () => { this.wsWorked = true; opened(); };
      ws.onmessage = read;
      ws.onclose = failed;
    } else {
      this.cid = randomId();
      const es = (this.es = new EventSource(`/sse?cid=${this.cid}`));
      es.onmessage = (e) => (e.data === '["open"]' ? opened() : read(e));
      es.onerror = failed;
    }
  }

  #teardown() {
    this.attempt = null;
    this.open = false;
    if (this.ws) { this.ws.onclose = this.ws.onmessage = this.ws.onopen = null; this.ws.close(); this.ws = null; }
    if (this.es) { this.es.close(); this.es = null; }
  }

  async #flush() {
    if (this.posting) return;
    this.posting = true;
    const attempt = this.attempt;
    while (this.attempt === attempt && attempt && (this.queue.length || this.latest)) {
      const lines = this.queue.splice(0);
      if (this.latest) { lines.push(this.latest); this.latest = null; }
      try {
        const r = await fetch(`/msg?cid=${this.cid}`, { method: 'POST', body: lines.join('\n') });
        if (!r.ok) throw new Error(r.status);
      } catch {
        if (this.attempt === attempt) this.failed();
        return;
      }
    }
    if (this.attempt === attempt) this.posting = false;
  }
}

// Direct phone-to-screen link for motion samples. When both are on the same
// Wi-Fi this skips the server entirely, which keeps swings feeling instant.
const RTC = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] };

export class DirectLink {
  constructor({ signal, onData, onOpen = () => {} }) {
    Object.assign(this, { signal, onData, onOpen });
    this.pc = null;
    this.channel = null;
  }

  get ready() { return this.channel?.readyState === 'open'; }
  send(s) { if (this.channel.bufferedAmount < 2000) this.channel.send(s); }

  #make() {
    this.close();
    const pc = (this.pc = new RTCPeerConnection(RTC));
    this.pending = [];
    pc.onicecandidate = (e) => { if (e.candidate) this.signal({ ice: e.candidate.toJSON() }); };
    return pc;
  }

  #use(channel) {
    this.channel = channel;
    channel.onopen = () => this.onOpen();
    channel.onmessage = (e) => this.onData(e.data);
  }

  // Phone side
  async offer() {
    if (!globalThis.RTCPeerConnection) return;
    try {
      const pc = this.#make();
      this.#use(pc.createDataChannel('motion', { ordered: false, maxRetransmits: 0 }));
      await pc.setLocalDescription();
      this.signal({ sdp: pc.localDescription.toJSON() });
    } catch { this.close(); }
  }

  // Both sides
  async receive({ sdp, ice }) {
    if (!globalThis.RTCPeerConnection) return;
    try {
      if (sdp) {
        if (sdp.type === 'offer') {
          const pc = this.#make();
          pc.ondatachannel = (e) => this.#use(e.channel);
          await pc.setRemoteDescription(sdp);
          await pc.setLocalDescription();
          this.signal({ sdp: pc.localDescription.toJSON() });
        } else if (this.pc) {
          await this.pc.setRemoteDescription(sdp);
        }
        for (const c of this.pending.splice(0)) await this.pc.addIceCandidate(c);
      } else if (ice && this.pc) {
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(ice);
        else this.pending.push(ice);
      }
    } catch { /* the relay through the server still works */ }
  }

  close() {
    this.pc?.close();
    this.pc = null;
    this.channel = null;
  }
}
