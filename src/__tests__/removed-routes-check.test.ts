/**
 * checkRemovedRoutes: no built page links the retired /experiments room or
 * requests a file only the room used. Fixture trees only, so no dist/ is needed.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

import { checkRemovedRoutes } from '../../scripts/check-seo';

/** A throwaway `dist/`-shaped tree. */
function distFixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'seo-'));
  for (const [name, content] of Object.entries(files)) {
    const file = join(dir, name);
    mkdirSync(resolve(file, '..'), { recursive: true });
    writeFileSync(file, content, 'utf-8');
  }
  return dir;
}

const page = (extra = '') => `<!doctype html><html><head><title>T</title></head><body>${extra}</body></html>`;

describe('checkRemovedRoutes — the built site keeps no link to the projection room', () => {
  it('flags a page that links /experiments or /es/experiments, with or without a slash', () => {
    const dist = distFixture({
      'index.html': page('<a href="/experiments/">room</a>'),
      'es/index.html': page('<a href="/es/experiments">sala</a>'),
    });
    try {
      expect(checkRemovedRoutes(dist).sort()).toEqual([
        'es/index.html: links to the removed /experiments room',
        'index.html: links to the removed /experiments room',
      ]);
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });

  it('accepts the encyclopedia link and flags a request for a removed clip', () => {
    const dist = distFixture({
      'index.html': page('<a href="/#encyclopedia">the encyclopedia</a>'),
      'canopy/index.html': page('<video poster="/bench/clips/canopy.webp"></video>'),
    });
    try {
      expect(checkRemovedRoutes(dist)).toEqual([
        'canopy/index.html: requests a removed projection-room file',
      ]);
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });
});
