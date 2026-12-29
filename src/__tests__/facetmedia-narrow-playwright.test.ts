/**
 * @jest-environment node
 *
 * facetMedia narrow banner in a real browser: below 48rem the phone banner
 * shows the wide drawing cut into `facet` over `Media`, and at 320, 360 and
 * 412 pixels of window width the narrow art is visible with no glyph clipped
 * and no horizontal scroll. Serves the built dist/; skips when dist/ or
 * Chromium is unavailable.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const DIST = resolve(__dirname, '../../dist');
const DIST_READY = existsSync(join(DIST, 'facetmedia', 'index.html'));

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

const VIEWPORTS = [
  { name: '320px', width: 320, height: 568 },
  { name: '360px', width: 360, height: 740 },
  { name: '412px', width: 412, height: 915 },
] as const;
const PAGES = ['/facetmedia/', '/es/facetmedia/'] as const;

interface NarrowGeometry {
  display: string;
  visible: boolean;
  rows: number;
  scrollWidth: number;
  clientWidth: number;
  pageScroll: number;
  innerWidth: number;
}

describe('facetmedia narrow banner in the browser', () => {
  it.each(PAGES)('page %s shows the unclipped narrow banner at phone widths', async (page) => {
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
      for (const viewport of VIEWPORTS) {
        const context = await browser.newContext({ viewport });
        const tab = await context.newPage();
        await tab.goto(`http://127.0.0.1:${port}${page}`, { waitUntil: 'load' });
        await tab.waitForTimeout(600);
        const g = await tab.evaluate((): NarrowGeometry | null => {
          const el = document.querySelector('.banner-narrow') as HTMLElement | null;
          if (!el) return null;
          const text = (el.textContent ?? '').replace(/^\r?\n/, '').replace(/\n$/, '');
          return {
            display: getComputedStyle(el).display,
            visible: el.getBoundingClientRect().height > 0,
            rows: text.split('\n').length,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            pageScroll: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          };
        });
        expect(g).not.toBeNull();
        if (!g) {
          await context.close();
          continue;
        }
        // Below 48rem the narrow banner is on and the wide one is off.
        expect(g.display).not.toBe('none');
        expect(g.visible).toBe(true);
        // Two 8-row halves with one blank line between them.
        expect(g.rows).toBe(17);
        // No glyph clipped, no horizontal scroll.
        expect(g.scrollWidth).toBeLessThanOrEqual(g.clientWidth);
        expect(g.pageScroll).toBeLessThanOrEqual(g.innerWidth);
        await context.close();
      }
    } finally {
      await browser.close();
    }
  }, 180000);
});
