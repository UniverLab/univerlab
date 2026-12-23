/** Print the highest stable release tag from a GitHub releases list.
 *
 *  The build action pipes `gh api repos/<slug>/releases?per_page=100` into
 *  this script and checks out the printed tag for the docs build. The
 *  selection rule is shared with the tool pages: see
 *  src/lib/stable-release.ts. Prints the tag with a trailing newline, or
 *  nothing when no release is stable — the caller keeps its `::error::` on
 *  empty. Runs on plain Node (24+) via native type-stripping.
 */
import { readFileSync } from 'node:fs';
import { selectStableRelease } from '../src/lib/stable-release.ts';

const raw = readFileSync(0, 'utf8');
let list: unknown = null;
try {
  list = JSON.parse(raw);
} catch {
  list = null;
}
const stable = selectStableRelease(Array.isArray(list) ? list : null);
if (stable) process.stdout.write(`${stable.version}\n`);
