// Flick Arcade server: serves the big screen and the phone page, pairs them in
// rooms, and relays controller messages between them.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import qrcode from 'qrcode-generator';
import selfsigned from 'selfsigned';
import { Rooms } from './rooms.js';
import { qr } from './public/js/qr.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const HOSTED = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3443;
const SHARE = process.argv.includes('--share');

fs.mkdirSync(DATA, { recursive: true });

// ---------------------------------------------------------------- addresses

function lanAddress() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const found = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      let rank = 0;
      if (/wi-?fi|wlan|ethernet|^en\d|^eth/i.test(name)) rank += 2;
      if (/virtual|vethernet|vmware|vbox|docker|wsl|tailscale|zerotier|vpn|tun|tap/i.test(name)) rank -= 5;
      found.push({ address: a.address, rank });
    }
  }
  found.sort((a, b) => b.rank - a.rank);
  return found[0]?.address ?? '127.0.0.1';
}

const isLocalHost = (h) =>
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/.test(h);

let sharedUrl = process.env.PUBLIC_URL?.replace(/\/+$/, '') || null;

// The address phones should open. A tunnel or hosting domain wins, because its
// certificate is trusted; otherwise fall back to this computer on the Wi-Fi.
function baseUrl(host = '') {
  if (sharedUrl) return sharedUrl;
  if (host && !isLocalHost(host)) return `https://${host}`;
  return `https://${lanAddress()}:${HTTPS_PORT}`;
}

// -------------------------------------------------------------- static files

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.txt': 'text/plain; charset=utf-8',
};
const MOUNTS = [
  ['/vendor/three/', path.join(ROOT, 'node_modules/three/')],
  ['/', path.join(ROOT, 'public/')],
];
const PAGES = { '/': '/screen.html', '/play': '/phone.html' };

function serveStatic(req, res, pathname) {
  const wanted = PAGES[pathname] ?? pathname;
  const [prefix, dir] = MOUNTS.find(([p]) => wanted.startsWith(p));
  const file = path.resolve(dir, '.' + path.posix.normalize('/' + wanted.slice(prefix.length)));
  if (!file.startsWith(path.resolve(dir) + path.sep)) return res.writeHead(403).end();
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return res.writeHead(404).end('Not found');
    const etag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
    const headers = {
      'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'Cache-Control': prefix === '/' ? 'no-cache' : 'public, max-age=86400',
      ETag: etag,
    };
    if (req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

// --------------------------------------------------------------------- rooms

const rooms = new Rooms({
  scoresFile: path.join(DATA, 'scores.json'),
  joinInfo(code, host) {
    const url = `${baseUrl(host)}/play?r=${code}`;
    return { url, qr: qr(qrcode, url) };
  },
});

// Fallback transport for phones whose browser refuses a WebSocket (some iPhones
// do on a self-signed certificate): server-sent events down, POST up.
const streams = new Map();

function openStream(req, res, cid) {
  if (!/^[\w-]{16,64}$/.test(cid)) return res.writeHead(400).end();
  streams.get(cid)?.close();
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  const conn = rooms.connect({
    host: req.headers.host,
    sendRaw: (s) => res.write(`data: ${s}\n\n`),
    close: () => res.end(),
  });
  streams.set(cid, conn);
  const beat = setInterval(() => res.write(':\n\n'), 10_000);
  res.write('data: ["open"]\n\n');
  res.on('close', () => {
    clearInterval(beat);
    if (streams.get(cid) === conn) streams.delete(cid);
    rooms.disconnect(conn);
  });
}

function receivePost(req, res, cid) {
  const conn = streams.get(cid);
  if (!conn) return res.writeHead(410).end();
  let body = '';
  req.on('data', (d) => {
    body += d;
    if (body.length > 64_000) req.destroy();
  });
  req.on('end', () => {
    for (const line of body.split('\n')) if (line) rooms.receive(conn, line);
    res.writeHead(204).end();
  });
}

function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const cid = url.searchParams.get('cid') ?? '';
  if (url.pathname === '/health') return res.end('ok');
  if (url.pathname === '/sse' && req.method === 'GET') return openStream(req, res, cid);
  if (url.pathname === '/msg' && req.method === 'POST') return receivePost(req, res, cid);
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();

  // Phones only expose motion sensors over https, so never leave one on http.
  const host = req.headers.host ?? '';
  if (url.pathname === '/play' && !HOSTED && !req.socket.encrypted
      && isLocalHost(host) && !/^(localhost|127\.)/.test(host)) {
    return res.writeHead(302, { Location: `https://${host.split(':')[0]}:${HTTPS_PORT}${req.url}` }).end();
  }
  serveStatic(req, res, url.pathname);
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
function upgrade(req, socket, head) {
  if (!req.url.startsWith('/ws')) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    socket.setNoDelay(true);
    const conn = rooms.connect({
      host: req.headers.host,
      sendRaw: (s) => { if (ws.readyState === 1) ws.send(s); },
      close: () => ws.close(),
    });
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('message', (d) => rooms.receive(conn, d.toString()));
    ws.on('close', () => rooms.disconnect(conn));
    ws.on('error', () => ws.terminate());
  });
}
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 8000).unref();

// --------------------------------------------------------------- certificate

async function certificate(ip) {
  const file = path.join(DATA, 'certificate.json');
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved.ip === ip && saved.expires > Date.now() + 86_400_000) return saved;
  } catch { /* none saved yet */ }
  const days = 365;
  const notAfterDate = new Date(Date.now() + days * 86_400_000);
  const pems = await selfsigned.generate([{ name: 'commonName', value: 'Flick Arcade' }], {
    keySize: 2048,
    algorithm: 'sha256',
    notAfterDate,
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: [
        { type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }, { type: 7, ip },
      ] },
    ],
  });
  const made = { ip, expires: notAfterDate.getTime(), key: pems.private, cert: pems.cert };
  fs.writeFileSync(file, JSON.stringify(made));
  return made;
}

// ------------------------------------------------------------- public tunnel

function startTunnel() {
  const candidates = [process.env.CLOUDFLARED, 'cloudflared',
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe'].filter(Boolean);
  const attempt = (i) => {
    if (i >= candidates.length) {
      console.log('\n  cloudflared is not installed, so there is no public link.');
      console.log('  Install it with: winget install Cloudflare.cloudflared\n');
      return;
    }
    const child = spawn(candidates[i], ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let started = false;
    const read = (d) => {
      const m = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(d.toString());
      if (!m || started) return;
      started = true;
      sharedUrl = m[0];
      console.log(`\n  Public link ready: ${sharedUrl}\n  The QR code on the big screen now uses it.\n`);
      rooms.refreshJoinInfo();
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('error', () => attempt(i + 1));
    child.on('exit', (code) => {
      if (sharedUrl && started) {
        sharedUrl = null;
        console.log(`  The public link closed (code ${code}). Phones on this Wi-Fi can still join.`);
        rooms.refreshJoinInfo();
      }
    });
    const stop = () => { child.kill(); process.exit(); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  };
  attempt(0);
}

// --------------------------------------------------------------------- start

const web = http.createServer(handle).on('upgrade', upgrade);
web.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE'
    ? `Port ${PORT} is already in use. Close the other copy, or set PORT to another number.`
    : e.message);
  process.exit(1);
});
web.listen(PORT, async () => {
  if (HOSTED) return console.log(`Flick Arcade is running on port ${PORT}`);
  const ip = lanAddress();
  const { key, cert } = await certificate(ip);
  https.createServer({ key, cert }, handle).on('upgrade', upgrade)
    .on('error', (e) => console.error(`Phones cannot join over Wi-Fi: ${e.message}`))
    .listen(HTTPS_PORT, () => {
      console.log(`\n  Flick Arcade\n\n  Big screen   http://localhost:${PORT}`);
      console.log(`  Phones       scan the code on the big screen (https://${ip}:${HTTPS_PORT})`);
      if (SHARE) { console.log('\n  Opening a public link...'); startTunnel(); }
      else console.log('\n  Phones will show a certificate warning. Run "npm run share" to avoid it.\n');
    });
});
