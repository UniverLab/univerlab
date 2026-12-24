/**
 * @jest-environment node
 *
 * Plate I of /manifesto in a real browser at 390x844 and 1280x800: at the
 * start, the middle and the end of the time phase, the sentence, the counter
 * and the caption stay inside the plate and do not overlap each other, and the
 * deep-time canvas is there. Serves the built dist/; skips when dist/ or
 * Chromium is unavailable.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium, type Browser } from 'playwright';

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

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];
/** Scroll positions through the plate: the time phase begins at 0.36. */
const POSITIONS = [0.5, 0.7, 0.9];

type Box = { x: number; y: number; w: number; h: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 &&
  inner.x + inner.w <= outer.x + outer.w + 0.5 && inner.y + inner.h <= outer.y + outer.h + 0.5;

let server: Server | undefined;
let browser: Browser | undefined;
let origin = '';

beforeAll(async () => {
  if (!DIST_READY) return;
  server = createServer((req, res) => {
    const file = fileFor(req.url ?? '/');
    if (!file) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', () => done()));
  origin = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
  try {
    browser = await chromium.launch();
  } catch {
    browser = undefined;
  }
}, 60000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
});

const RUN = DIST_READY ? describe : describe.skip;

RUN('Plate I in a browser', () => {
  for (const lang of ['en', 'es'] as const) {
    const path = lang === 'en' ? '/manifesto' : '/es/manifesto';
    for (const vp of VIEWPORTS) {
      it(`keeps its texts inside the plate and apart at ${vp.width}x${vp.height} (${lang})`, async () => {
        if (!browser) return;
        const context = await browser.newContext({ viewport: vp, reducedMotion: 'no-preference' });
        const page = await context.newPage();
        await page.goto(`${origin}${path}`, { waitUntil: 'load' });
        await page.waitForSelector('[data-cosmic][data-live]');
        for (const p of POSITIONS) {
          await page.evaluate((prog) => {
            const track = document.querySelector<HTMLElement>('.cosmic-track')!;
            const stage = track.querySelector<HTMLElement>('.cosmic-stage')!;
            const run = track.offsetHeight - stage.offsetHeight;
            const top = parseFloat(getComputedStyle(stage).top) || 0;
            window.scrollBy(0, track.getBoundingClientRect().top - (top - prog * run));
          }, p);
          await page.waitForTimeout(400);
          const boxes = await page.evaluate(() => {
            const rect = (el: Element | null): Box | null => {
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { x: r.x, y: r.y, w: r.width, h: r.height };
            };
            const stage = document.querySelector('[data-cosmic] .cosmic-stage');
            const sentence = document.querySelector<HTMLElement>('.cosmic-frase');
            const counter = document.querySelector<HTMLElement>('.cosmic-reloj');
            const caption = document.querySelector('.cosmic-cap');
            const canvas = document.querySelector<HTMLCanvasElement>('[data-cosmic] .cosmic-cv');
            return {
              stage: rect(stage),
              sentence: sentence?.textContent ? rect(sentence) : null,
              counter: counter && getComputedStyle(counter).opacity === '1' ? rect(counter) : null,
              caption: rect(caption),
              canvas: rect(canvas),
              canvasHidden: canvas?.getAttribute('aria-hidden') === 'true',
            };
          });
          expect(boxes.stage).not.toBeNull();
          expect(boxes.canvasHidden).toBe(true);
          const plate = boxes.stage as Box;
          const named: [string, Box][] = [];
          if (boxes.sentence) named.push(['sentence', boxes.sentence]);
          if (boxes.counter) named.push(['counter', boxes.counter]);
          if (boxes.caption) named.push(['caption', boxes.caption]);
          const outside = named.filter(([, b]) => !inside(b, plate)).map(([n]) => n);
          const clashes: string[] = [];
          for (let i = 0; i < named.length; i++) {
            for (let j = i + 1; j < named.length; j++) {
              if (overlaps(named[i][1], named[j][1])) clashes.push(`${named[i][0]}×${named[j][0]}`);
            }
          }
          expect({ at: p, outside, clashes }).toEqual({ at: p, outside: [], clashes: [] });
        }
        await context.close();
      }, 120000);
    }
  }
});
