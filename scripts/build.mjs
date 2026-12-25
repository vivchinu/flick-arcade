// Makes dist/: the whole game as plain files for GitHub Pages or any static
// host. Phones reach the big screen directly, so server.js isn't needed.
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const from = (...p) => path.join(root, ...p);
const to = (...p) => path.join(root, 'dist', ...p);
const copy = (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); };

fs.rmSync(to(), { recursive: true, force: true });
fs.cpSync(from('public'), to(), { recursive: true });
fs.renameSync(to('screen.html'), to('index.html'));
fs.renameSync(to('phone.html'), to('play.html'));
fs.writeFileSync(to('js/link.js'), "export * from './link-direct.js';\n");
fs.writeFileSync(to('.nojekyll'), '');

// Libraries: only the parts of three.js the game imports, followed file by file.
const seen = new Set();
function vendor(file) {
  if (seen.has(file)) return;
  seen.add(file);
  copy(from('node_modules/three', file), to('vendor/three', file));
  const code = fs.readFileSync(from('node_modules/three', file), 'utf8');
  for (const [, next] of code.matchAll(/from\s+'(\.{1,2}\/[^']+)'/g)) vendor(path.posix.join(path.posix.dirname(file), next));
}
vendor('build/three.module.js');
for (const file of fs.readdirSync(from('public/js'), { recursive: true })) {
  if (!file.endsWith('.js')) continue;
  const code = fs.readFileSync(from('public/js', file), 'utf8');
  for (const [, addon] of code.matchAll(/from 'three\/addons\/([^']+)'/g)) vendor(`examples/jsm/${addon}`);
}
const peer = fs.readFileSync(from('node_modules/peerjs/dist/peerjs.min.js'), 'utf8');
fs.writeFileSync(to('vendor/peerjs.min.js'), peer.replace(/\/\/# sourceMappingURL=.*\s*$/, ''));
copy(from('node_modules/qrcode-generator/dist/qrcode.mjs'), to('vendor/qrcode.mjs'));
copy(from('node_modules/three/LICENSE'), to('vendor/three/LICENSE'));
copy(from('node_modules/peerjs/LICENSE'), to('vendor/peerjs.LICENSE.txt'));

const size = fs.readdirSync(to(), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile()).reduce((n, f) => n + fs.statSync(path.join(f.parentPath, f.name)).size, 0);
console.log(`Built dist/ (${(size / 1e6).toFixed(1)} MB)`);
