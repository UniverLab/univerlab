/** Print the highest stable release tag from a GitHub releases list.
 *
 *  The build action pipes `gh api repos/<slug>/releases?per_page=100` into
 *  this script and checks out the printed tag for the docs build. The
 *  selection rule is shared with the tool pages: see
 *  src/lib/stable-release.ts.
 *
 *  Exit 0 prints the tag with a trailing newline, or prints nothing when the
 *  list was read and no release is stable (the caller keeps its default
 *  source). Exit 1 with a message on stderr when the input is not a releases
 *  list (empty, not JSON, not an array): an unread list is an error, never
 *  "no stable release". Runs on plain Node (24+) via native type-stripping.
 */
import { readFileSync } from 'node:fs';
import { selectStableRelease } from '../src/lib/stable-release.ts';

const raw = readFileSync(0, 'utf8');
let list: unknown;
try {
  list = JSON.parse(raw);
} catch (err) {
  process.stderr.write(
    `stable-release-tag: the releases list is not valid JSON (${err instanceof Error ? err.message : String(err)})\n`,
  );
  process.exit(1);
}
if (!Array.isArray(list)) {
  process.stderr.write('stable-release-tag: the releases list is not an array\n');
  process.exit(1);
}
const stable = selectStableRelease(list);
if (stable) process.stdout.write(`${stable.version}\n`);
