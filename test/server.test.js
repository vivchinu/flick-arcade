// Starts the real server on spare ports and talks to it over the network.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORT = 3917, TLS = 3918;
const base = `http://localhost:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flick-'));
let server;

before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(import.meta.dirname, '..'),
    env: { ...process.env, PORT, HTTPS_PORT: TLS, DATA_DIR: dir, HOST_IP: '127.0.0.1', NODE_ENV: '', PUBLIC_URL: '' },
  });
  let out = '';
  server.stderr.on('data', (d) => process.stderr.write(d));
  for await (const d of server.stdout) if ((out += d).includes('Phones ')) break;
});
after(() => { server.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

async function socket(url, first) {
  const ws = new WebSocket(url, { rejectUnauthorized: false });
  const got = [], waiters = [];
  ws.on('message', (d) => {
    got.push(JSON.parse(d));
    for (const w of waiters.splice(0)) w();
  });
  await once(ws, 'open');
  ws.send(JSON.stringify(first));
  const until = async (match) => {
    for (;;) {
      const m = got.find(match);
      if (m) return m;
      await new Promise((r) => waiters.push(r));
    }
  };
  return { ws, got, until };
}

test('serves both pages, the libraries and nothing outside them', async () => {
  for (const p of ['/', '/play?r=ABCD', '/js/screen.js', '/vendor/three/build/three.module.js',
    '/fonts/baloo2.woff2', '/art/blade-1.webp']) {
    assert.equal((await fetch(base + p)).status, 200, p);
  }
  for (const p of ['/server.js', '/data/scores.json', '/nope']) {
    assert.equal((await fetch(base + p)).status, 404, p);
  }
  // fetch() tidies dot segments away, so send these raw.
  for (const p of ['/../server.js', '/js/..%2f..%2fserver.js', '/vendor/three/../../package.json', '/%2e%2e/server.js']) {
    const res = await new Promise((ok) => http.get({ port: PORT, path: p }, ok));
    res.resume();
    assert.notEqual(res.statusCode, 200, p);
  }
});

test('phones that land on plain http are moved to https', async () => {
  const res = await new Promise((ok) => http.get({ port: PORT, path: '/play?r=AB23', headers: { Host: `192.168.1.5:${PORT}` } }, ok));
  res.resume();
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, `https://192.168.1.5:${TLS}/play?r=AB23`);
});

test('the QR link suits how the big screen was opened', async () => {
  const local = await socket(`ws://localhost:${PORT}/ws`, { t: 'host' });
  const a = await local.until((m) => m.t === 'hosted');
  assert.equal(a.url, `https://127.0.0.1:${TLS}/play?r=${a.code}`);
  assert.equal(a.qr.bits.length, a.qr.size ** 2);
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`, { headers: { Host: 'arcade.example.com' } });
  await once(ws, 'open');
  ws.send('{"t":"host"}');
  const b = JSON.parse((await once(ws, 'message'))[0]);
  assert.equal(b.url, `https://arcade.example.com/play?r=${b.code}`);
  ws.close(); local.ws.close();
});

test('a phone joins over https and its motion reaches the big screen', async () => {
  const page = await new Promise((ok) => https.get({ port: TLS, path: '/play', rejectUnauthorized: false }, ok));
  page.resume();
  assert.equal(page.statusCode, 200);
  const screen = await socket(`ws://localhost:${PORT}/ws`, { t: 'host' });
  const { code } = await screen.until((m) => m.t === 'hosted');
  const phone = await socket(`wss://localhost:${TLS}/ws`, { t: 'join', code, id: 'a'.repeat(32), name: 'Asha' });
  await phone.until((m) => m.t === 'place' && m.place === 0);
  phone.ws.send('["i",1,0,0,0,1,0,0]');
  assert.deepEqual(await screen.until(Array.isArray), ['i', 1, 0, 0, 0, 1, 0, 0]);
  screen.ws.send('{"t":"to","d":{"s":"menu"}}');
  assert.equal((await phone.until((m) => m.t === 'from')).d.s, 'menu');
  phone.ws.close(); screen.ws.close();
});

test('a phone without WebSockets joins through the fallback', async () => {
  const screen = await socket(`ws://localhost:${PORT}/ws`, { t: 'host' });
  const { code } = await screen.until((m) => m.t === 'hosted');
  const cid = 'c'.repeat(32), stop = new AbortController();
  const stream = await fetch(`${base}/sse?cid=${cid}`, { signal: stop.signal });
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  const until = async (s) => { while (!text.includes(s)) text += (await reader.read()).value; };
  await until('["open"]');
  const post = (...lines) => fetch(`${base}/msg?cid=${cid}`, { method: 'POST', body: lines.join('\n') });
  assert.equal((await post(JSON.stringify({ t: 'join', code, id: 'b'.repeat(32), name: 'Ben' }))).status, 204);
  await until('"place":0');
  await post('["i",7,0,0,0,1,1,1]');
  assert.equal((await screen.until(Array.isArray))[1], 7);
  stop.abort();
  await screen.until((m) => m.t === 'line' && m.player && !m.player.here);
  assert.equal((await post('x')).status, 410);
  screen.ws.close();
});
