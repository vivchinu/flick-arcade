// Builds the game and puts it on this repository's gh-pages branch, which
// GitHub Pages serves. That branch only ever holds the latest build.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import './build.mjs';

const root = path.join(import.meta.dirname, '..'), dist = path.join(root, 'dist');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

const origin = git(root, 'remote', 'get-url', 'origin');
git(dist, 'init', '-q', '-b', 'gh-pages');
for (const key of ['user.name', 'user.email']) git(dist, 'config', key, git(root, 'config', key));
git(dist, 'config', 'core.autocrlf', 'false');
git(dist, 'add', '-A');
git(dist, 'commit', '-q', '-m', `Site built from ${git(root, 'rev-parse', '--short', 'HEAD')}`);
git(dist, 'push', '-q', '--force', origin, 'gh-pages');
console.log('Pushed to gh-pages. GitHub takes about a minute to show it.');
