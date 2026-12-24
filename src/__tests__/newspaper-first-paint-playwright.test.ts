/**
 * @jest-environment node
 *
 * The newspaper's first paint on a phone, in a real browser: an address that
 * opens the classifieds (`#lab`, `?topic=canopy#lab`, `?entry=<id>#lab`) must
 * show page 2 inside the fixed scaled sheet from the very first paint, and
 * the paper's height and the visible page must not change afterwards. The
 * announcements API is intercepted with a fixture, so the test does not
 * depend on the network. Serves the built dist/; skips when dist/ or
 * Chromium is unavailable.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { SHEET_WIDTH_REM, SHEET_HEIGHT_REM } from '../lib/paper-sheet-size';

const DIST = resolve(__dirname, '../../dist');
const DIST_READY = existsSync(join(DIST, 'newspaper', 'index.html'));

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

function fileFor(urlPath: string): string | null {
  const clean = urlPath.split('?')[0].split('#')[0];
  const candidates = clean.endsWith('/')
    ? [join(DIST, clean, 'index.html')]
    : [join(DIST, clean), join(DIST, `${clean}.html`), join(DIST, clean, 'index.html')];
  for (const file of candidates) {
    if (!resolve(file).startsWith(DIST)) return null;
    try {
      if (statSync(file).isFile()) return file;
    } catch {
      continue;
    }
  }
  return null;
}

// Two announcements: a launch and a newer update, so the lead is decided by
// date, not by type. `a-launch` is the older one.
const FIXTURE = {
  entries: [
    {
      id: 'a-update',
      type: 'update',
      date: '2026-12-17',
      title: 'Canopy 3.3',
      topic: 'canopy',
      body: 'A newer version.',
    },
    {
      id: 'a-launch',
      type: 'launch',
      date: '2026-12-08',
      title: 'TeXForge 1.0',
      topic: 'texforge',
      body: 'The first release.',
    },
  ],
};

let server: Server;
let port = 0;

beforeAll(async () => {
  if (!DIST_READY) return;
  server = createServer((req, res) => {
    const file = fileFor(req.url ?? '/');
    if (!file) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as { port: number }).port;
}, 30000);

afterAll(async () => {
  if (server) await new Promise<void>((done) => server.close(() => done()));
});

interface Snapshot {
  sheetClass: boolean;
  sheetWidth: number;
  sheetHeight: number;
  viewportHeight: number;
  visiblePage: string;
  visibleCount: number;
  rootRem: number;
}

const SNAPSHOT = (): Snapshot => {
  const viewport = document.querySelector('[data-paper-viewport]') as HTMLElement;
  const sheet = document.querySelector('[data-paper-sheet]') as HTMLElement;
  const shown = ['page-1', 'lab', 'lab2'].filter((id) => {
    const el = document.getElementById(id);
    return !!el && !el.hidden && getComputedStyle(el).display !== 'none';
  });
  return {
    sheetClass: viewport.classList.contains('sheet'),
    sheetWidth: sheet.offsetWidth,
    sheetHeight: sheet.offsetHeight,
    viewportHeight: Math.round(viewport.getBoundingClientRect().height),
    visiblePage: shown[0] ?? '',
    visibleCount: shown.length,
    rootRem: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
  };
};

const ADDRESSES = ['/newspaper/#lab', '/newspaper/?topic=canopy#lab', '/newspaper/?entry=a-launch#lab'] as const;

describe('newspaper first paint on a phone', () => {
  it.each(ADDRESSES)('%s shows page 2 in the fixed sheet and does not move after the first paint', async (address) => {
    if (!DIST_READY) {
      console.warn('skipping: dist/ not built');
      return;
    }
    let browser;
    try {
      browser = await chromium.launch();
    } catch {
      console.warn('skipping: Chromium unavailable');
      return;
    }
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await context.route('https://announcements.univerlab.org/**', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FIXTURE) }),
      );
      const tab = await context.newPage();
      await tab.goto(`http://127.0.0.1:${port}${address}`, { waitUntil: 'domcontentloaded' });
      // The first paint is the state the inline script leaves before the
      // module script and the fetch: read it at DOM ready.
      const first = await tab.evaluate(SNAPSHOT);
      await tab.waitForLoadState('load');
      await tab.waitForTimeout(1200);
      const later = await tab.evaluate(SNAPSHOT);

      const sheetPx = { w: Math.round(SHEET_WIDTH_REM * first.rootRem), h: Math.round(SHEET_HEIGHT_REM * first.rootRem) };
      for (const s of [first, later]) {
        expect(s.sheetClass).toBe(true);
        expect(Math.abs(s.sheetWidth - sheetPx.w)).toBeLessThanOrEqual(1);
        expect(Math.abs(s.sheetHeight - sheetPx.h)).toBeLessThanOrEqual(1);
        expect(s.visiblePage).toBe('lab');
        expect(s.visibleCount).toBe(1);
      }
      // The paper is the scaled sheet, never the long document (~3100px).
      expect(first.viewportHeight).toBeLessThan(1200);
      expect(later.viewportHeight).toBe(first.viewportHeight);
      await context.close();
    } finally {
      await browser.close();
    }
  }, 120000);
});
