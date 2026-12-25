// Builds the static site and checks that everything it points to is there, at
// addresses that also work inside a folder, as on GitHub Pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..'), dist = path.join(root, 'dist');

test('the static site is complete and uses relative addresses', () => {
  execFileSync(process.execPath, ['scripts/build.mjs'], { cwd: root });
  const three = { three: 'vendor/three/build/three.module.js', 'three/addons/': 'vendor/three/examples/jsm/' };
  let checked = 0;
  const has = (file, from) => { checked++; assert.ok(fs.existsSync(path.join(dist, file)), `${from} needs ${file}`); };
  for (const page of ['index.html', 'play.html']) {
    const html = fs.readFileSync(path.join(dist, page), 'utf8');
    for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      assert.ok(!url.startsWith('/'), `${page}: ${url}`);
      has(url, page);
    }
  }
  for (const file of fs.readdirSync(path.join(dist, 'js'), { recursive: true }).filter((f) => f.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(dist, 'js', file), 'utf8');
    for (const [, url] of code.matchAll(/(?:from |import\()'([^']+)'/g)) {
      if (url === 'three') has(three.three, file);
      else if (url.startsWith('three/addons/')) has(url.replace('three/addons/', three['three/addons/']), file);
      else has(path.join('js', path.dirname(file), url), file);
    }
  }
  for (const [, url] of fs.readFileSync(path.join(dist, 'css/base.css'), 'utf8').matchAll(/url\('([^']+)'\)/g)) has(path.join('css', url), 'base.css');
  assert.ok(checked > 60, `only ${checked} addresses checked`);
  assert.match(fs.readFileSync(path.join(dist, 'js/link.js'), 'utf8'), /link-direct/);
});
