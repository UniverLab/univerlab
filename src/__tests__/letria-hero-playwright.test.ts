/**
 * @jest-environment node
 *
 * Letria paper hero in a real browser: the seal and the DemoStage demo-hero
 * must sit on their own grid areas (no auto-placement), the title must keep a
 * tight top gap, and the demo player must clear the HeroPlate engraving and
 * its own caption. Serves the built dist/; skips when dist/ or Chromium is
 * unavailable.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const DIST = resolve(__dirname, '../../dist');
const DIST_READY = existsSync(join(DIST, 'letria', 'index.html'));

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
  { name: '1440px', width: 1440, height: 900 },
  { name: '1920px', width: 1920, height: 1080 },
  { name: '390x844', width: 390, height: 844 },
] as const;
const PAGES = ['/letria/', '/es/letria/'] as const;

interface HeroGeometry {
  sealArea: string;
  demoArea: string;
  heroTop: number;
  titleTop: number;
  sealTop: number;
  plateBottom: number | null;
  demoTop: number;
  frameBottom: number;
  captionTop: number;
  captionColor: string;
  labelColor: string;
  overlap: boolean;
}

describe('letria paper hero grid in the browser', () => {
  it.each(PAGES)('page %s places seal and demo on their own grid rows', async (page) => {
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
        await tab.waitForTimeout(400);
        const g = await tab.evaluate((): HeroGeometry | null => {
          const hero = document.querySelector('.hero') as HTMLElement | null;
          const seal = document.querySelector('.hero > .seal') as HTMLElement | null;
          const demo = document.querySelector('.hero > .demo-hero') as HTMLElement | null;
          const title = document.querySelector('.hero > h1.exp-name') as HTMLElement | null;
          const plate = document.querySelector('.hero > [data-hero-plate]') as HTMLElement | null;
          const hp = document.querySelector('.hero .hp') as HTMLElement | null;
          const frame = demo?.querySelector('.demo-frame') as HTMLElement | null;
          const caption = demo?.querySelector('figcaption') as HTMLElement | null;
          const label = demo?.querySelector('.demo-cap .label') as HTMLElement | null;
          if (!hero || !seal || !demo || !title || !frame || !caption) return null;
          const r = (el: Element) => el.getBoundingClientRect();
          const hr = r(hero);
          const dr = r(demo);
          const fr = r(frame);
          const cr = r(caption);
          const plateBottom = plate ? r(plate).bottom : null;
          const hpBottom = hp ? r(hp).bottom : null;
          const engravingBottom = Math.max(plateBottom ?? -Infinity, hpBottom ?? -Infinity);
          return {
            sealArea: getComputedStyle(seal).gridArea,
            demoArea: getComputedStyle(demo).gridArea,
            heroTop: hr.top,
            titleTop: r(title).top,
            sealTop: r(seal).top,
            plateBottom: Number.isFinite(engravingBottom) ? engravingBottom : null,
            demoTop: dr.top,
            frameBottom: fr.bottom,
            captionTop: cr.top,
            captionColor: getComputedStyle(caption).color,
            labelColor: label ? getComputedStyle(label).color : '',
            overlap:
              plate !== null &&
              Number.isFinite(engravingBottom) &&
              dr.top < (engravingBottom as number) &&
              dr.bottom > r(plate as Element).top,
          };
        });
        expect(g).not.toBeNull();
        if (!g) {
          await context.close();
          continue;
        }
        // Explicit placement, never auto-placement.
        expect(g.sealArea).toContain('seal');
        expect(g.sealArea).not.toContain('auto');
        expect(g.demoArea).toContain('demo');
        expect(g.demoArea).not.toContain('auto');
        // No empty gap above the title; the seal sits below it.
        expect(g.titleTop - g.heroTop).toBeLessThan(100);
        expect(g.sealTop).toBeGreaterThanOrEqual(g.titleTop);
        // The demo player clears the HeroPlate engraving and its caption.
        if (g.plateBottom !== null) expect(g.demoTop).toBeGreaterThanOrEqual(g.plateBottom);
        expect(g.overlap).toBe(false);
        expect(g.captionTop).toBeGreaterThanOrEqual(g.frameBottom);
        // Readable caption contrast: dim ink on the paper ground.
        expect(g.captionColor).toBe('rgb(102, 99, 95)');
        expect(g.labelColor).toBe('rgb(102, 99, 95)');
        await context.close();
      }
    } finally {
      await browser.close();
    }
  }, 180000);
});
