/**
 * @jest-environment node
 *
 * Homepage encyclopedia plates in a real browser: at 1440px, 390x844 and
 * 360x800, in both day parchment and night chalkboard modes, both the page
 * and the .bands volume show zero horizontal overflow and no chromatic
 * tier-essence accents on bars or dots. Serves the built dist/;
 * skips when dist/ or Chromium is unavailable.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { experiments } from '../lib/experiments';

const DIST = resolve(__dirname, '../../dist');
const DIST_READY = existsSync(join(DIST, 'index.html'));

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
  { name: '390x844', width: 390, height: 844 },
  { name: '360x800', width: 360, height: 800 },
] as const;
const PAGES = ['/', '/es/'] as const;
const MODES = ['day', 'night'] as const;

// Every registry essence color as computed rgb() strings, so a stray
// tier-essence bar or dot fails even if its hex was rewritten.
function essenceRgbs(): string[] {
  return experiments.map((exp) => {
    const hex = exp.essenceHex.replace('#', '');
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgb(${r}, ${g}, ${b})`;
  });
}

describe('homepage encyclopedia plates in the browser', () => {
  it.each(PAGES)('page %s has no overflow and no tier-essence accents at any size or theme', async (page) => {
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
      const essence = essenceRgbs();
      for (const viewport of VIEWPORTS) {
        for (const mode of MODES) {
          const context = await browser.newContext({ viewport });
          const tab = await context.newPage();
          await tab.goto(`http://127.0.0.1:${port}${page}`, { waitUntil: 'load' });
          await tab.evaluate((theme) => {
            const w = window as unknown as { applyTheme?: (m: string) => void };
            if (w.applyTheme) w.applyTheme(theme);
          }, mode);
          await tab.waitForTimeout(300);
          const result = await tab.evaluate((essenceColors: string[]) => {
            const doc = document.documentElement;
            const bands = document.querySelector('.bands') as HTMLElement | null;
            const docOverflow = doc.scrollWidth - doc.clientWidth;
            const overflow = bands ? bands.scrollWidth - bands.clientWidth : -1;
            const dots = document.querySelectorAll('.bands .dot').length;
            const essenceAttrs = Array.from(document.querySelectorAll('.bands [style]')).filter((el) =>
              (el.getAttribute('style') ?? '').match(/--(tier-essence|canopy)/),
            ).length;
            const bars: string[] = [];
            document.querySelectorAll('.bands .mono-plate, .bands .card, .bands .feature').forEach((el) => {
              const style = getComputedStyle(el);
              const width = parseFloat(style.borderTopWidth);
              if (width > 0) bars.push(`${el.className}: ${style.borderTopWidth} ${style.borderTopColor}`);
            });
            const essenceBorders = bars.filter((bar) =>
              essenceColors.some((rgb) => bar.includes(rgb)),
            );
            return { hasBands: !!bands, docOverflow, overflow, dots, essenceAttrs, bars, essenceBorders };
          }, essence);
          expect(result.hasBands).toBe(true);
          expect(result.docOverflow).toBeLessThanOrEqual(0);
          expect(result.overflow).toBeLessThanOrEqual(0);
          expect(result.dots).toBe(0);
          expect(result.essenceAttrs).toBe(0);
          expect(result.bars).toEqual([]);
          expect(result.essenceBorders).toEqual([]);
          await context.close();
        }
      }
    } finally {
      await browser.close();
    }
  }, 120000);
});
