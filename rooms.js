// The room rules from public/js/rooms.js, with scores kept in a file.
import fs from 'node:fs';
import { Rooms as Core } from './public/js/rooms.js';

export { cleanName } from './public/js/rooms.js';

export class Rooms extends Core {
  constructor({ scoresFile = null, ...options } = {}) {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(scoresFile, 'utf8')); } catch { /* first run */ }
    super({
      ...options,
      saved,
      onScores: (scores) => scoresFile && fs.promises.writeFile(scoresFile, JSON.stringify(scores, null, 1))
        .catch((e) => console.error(`Could not save scores: ${e.message}`)),
    });
  }
}
