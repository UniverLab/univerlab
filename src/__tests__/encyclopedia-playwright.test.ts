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
            document.querySelectorAll('.bands .enc-entry').forEach((el) => {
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

  it.each(PAGES)('page %s shows the static theme-aware flagship plate with soft tier separators', async (page) => {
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
      const checks = [
        { name: '1440px', width: 1440, height: 900 },
        { name: '390x844', width: 390, height: 844 },
      ] as const;
      for (const viewport of checks) {
        for (const mode of MODES) {
          const context = await browser.newContext({ viewport });
          const tab = await context.newPage();
          await tab.goto(`http://127.0.0.1:${port}${page}`, { waitUntil: 'load' });
          await tab.evaluate((theme) => {
            const w = window as unknown as { applyTheme?: (m: string) => void };
            if (w.applyTheme) w.applyTheme(theme);
          }, mode);
          await tab.waitForTimeout(300);
          const result = await tab.evaluate(() => {
            const canopy = document.querySelector('.bands [data-exp="canopy"] .enc-fig');
            const machine = canopy?.querySelector('.machine') as HTMLElement | null;
            const dayPic = canopy?.querySelector('picture.machine-day') as HTMLElement | null;
            const nightPic = canopy?.querySelector('picture.machine-night') as HTMLElement | null;
            const visibleImg = Array.from(canopy?.querySelectorAll('.machine img') ?? []).find(
              (img) => {
                const pic = img.closest('picture');
                return !!pic && getComputedStyle(pic).display !== 'none';
              },
            ) as HTMLImageElement | undefined;
            const machineImgs = Array.from(canopy?.querySelectorAll('.machine img') ?? []);
            const figBg = canopy ? getComputedStyle(canopy).backgroundColor : null;
            const machineRect = machine?.getBoundingClientRect() ?? null;
            const seps = Array.from(document.querySelectorAll('.bands .tier-sep'));
            const sepBorders = seps.map((el) => getComputedStyle(el).borderTopWidth);
            const sepTexts = seps.map((el) => el.textContent?.trim());
            const entryBorders = Array.from(document.querySelectorAll('.bands .enc-entry')).map(
              (el) => getComputedStyle(el).borderLeftWidth,
            );
            const entries = Array.from(document.querySelectorAll('.bands .enc-entry'));
            const researchVideo = document.querySelector(
              '.bands [data-exp="astro-denoise"] video',
            );
            // Rendered visible plate heights per tier: hierarchy by actual scale,
            // not merely the declared max-height (sizes can cap height: auto).
            const plateHeights: Record<string, number> = {};
            const defWidths: Record<string, number> = {};
            const entryFields: Array<{
              id: string | null;
              complete: boolean;
              hasInstall: boolean;
              linkCount: number;
            }> = [];
            for (const el of entries) {
              const id = el.getAttribute('data-exp');
              const img = Array.from(el.querySelectorAll('.enc-fig .machine img')).find(
                (node) => {
                  const pic = node.closest('picture');
                  return !!pic && getComputedStyle(pic).display !== 'none';
                },
              ) as HTMLElement | undefined;
              const def = el.querySelector('.def:not(.fig)') as HTMLElement | null;
              if (id) {
                plateHeights[id] = img ? img.getBoundingClientRect().height : NaN;
                defWidths[id] = def ? def.getBoundingClientRect().width : NaN;
              }
              entryFields.push({
                id,
                complete:
                  !!el.querySelector('.hw b')?.textContent?.trim() &&
                  !!el.querySelector('.ipa')?.textContent?.trim() &&
                  !!el.querySelector('.mark')?.textContent?.trim() &&
                  !!el.querySelector('.meta')?.textContent?.trim() &&
                  !!el.querySelector('.ety')?.textContent?.trim() &&
                  !!el.querySelector('.def:not(.fig) .n')?.textContent?.trim() &&
                  !!el.querySelector('.def.fig')?.textContent?.trim() &&
                  !!img,
                hasInstall: !!el.querySelector('.install .chip'),
                linkCount: el.querySelectorAll('.links a').length,
              });
            }
            // At phone width each entry stacks: one grid column, fig above text.
            const stacked = entries.map((el) => {
              const cols = getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean);
              const fig = el.querySelector('.enc-fig');
              const body = el.querySelector('.enc-body');
              const figRect = fig?.getBoundingClientRect() ?? null;
              const bodyRect = body?.getBoundingClientRect() ?? null;
              return {
                singleColumn: cols.length === 1,
                figAboveText:
                  !!figRect && !!bodyRect && figRect.bottom <= bodyRect.top + 1,
              };
            });
            return {
              hasVideo: !!canopy?.querySelector('video'),
              hasMachine: !!machine,
              machineVisible:
                !!machine &&
                getComputedStyle(machine).display !== 'none' &&
                (machineRect?.height ?? 0) > 0,
              dayDisplay: dayPic ? getComputedStyle(dayPic).display : null,
              nightDisplay: nightPic ? getComputedStyle(nightPic).display : null,
              visibleSrc: visibleImg?.currentSrc || visibleImg?.getAttribute('src') || null,
              imgCount: machineImgs.length,
              figBg,
              renderedHeight: visibleImg ? visibleImg.getBoundingClientRect().height : null,
              hrs: document.querySelectorAll('.bands hr').length,
              sepCount: seps.length,
              sepBorders,
              sepTexts,
              entryBorders,
              entryCount: entries.length,
              entryTiers: entries.map((el) => el.getAttribute('data-tier')),
              plateHeights,
              defWidths,
              entryFields,
              stacked,
              researchVideo: !!researchVideo,
            };
          });
          // Static theme-aware engraving: no raster clip, machine always visible.
          expect(result.hasVideo).toBe(false);
          expect(result.hasMachine).toBe(true);
          expect(result.machineVisible).toBe(true);
          expect(result.imgCount).toBeGreaterThanOrEqual(1);
          if (mode === 'day') {
            expect(result.dayDisplay).not.toBe('none');
            expect(result.nightDisplay).toBe('none');
            expect(result.visibleSrc).toContain('canopy-day');
          } else {
            expect(result.nightDisplay).not.toBe('none');
            expect(result.dayDisplay).toBe('none');
            expect(result.visibleSrc).toContain('canopy-night');
          }
          // No opaque baked background on the figure: transparent so the
          // circadian parchment/chalkboard shows through.
          expect(result.figBg === 'transparent' || /rgba\([^)]*,\s*0\s*\)/.test(result.figBg ?? '')).toBe(true);
          // The flagship plate actually renders inside the new clamp at desktop width.
          if (viewport.width === 1440) {
            const px = result.renderedHeight ?? NaN;
            expect(Number.isFinite(px)).toBe(true);
            expect(px).toBeGreaterThanOrEqual(220);
            expect(px).toBeLessThanOrEqual(310);
          }
          // Soft separators: fleurons with breathing room, no hard rules.
          expect(result.hrs).toBe(0);
          expect(result.sepCount).toBe(3);
          expect(result.sepBorders).toEqual(['0px', '0px', '0px']);
          expect(result.sepTexts).toEqual(['⁂', '⁂', '⁂']);
          expect(result.entryBorders.every((w) => w === '0px')).toBe(true);
          // Nine live experiments, each a full entry, in tier order.
          expect(result.entryCount).toBe(9);
          expect(result.entryTiers).toEqual([
            'flagship',
            'system',
            'system',
            'system',
            'system',
            'research',
            'instrument',
            'instrument',
            'instrument',
          ]);
          for (const field of result.entryFields) {
            expect(field.complete).toBe(true);
            expect(field.linkCount).toBe(2);
            expect(field.hasInstall).toBe(
              field.id !== 'astro-denoise' && field.id !== 'quorum' && field.id !== 'basamento',
            );
          }
          // Hierarchy by actual rendered scale: Part I > Parts II–III > Part IV.
          expect(result.plateHeights.canopy).toBeGreaterThan(result.plateHeights.facetmedia);
          expect(result.plateHeights.canopy).toBeGreaterThan(result.plateHeights['astro-denoise']);
          expect(result.plateHeights.facetmedia).toBeGreaterThan(result.plateHeights.gitkit);
          expect(result.plateHeights['astro-denoise']).toBeGreaterThan(result.plateHeights.gitkit);
          if (viewport.width === 1440) {
            expect(result.defWidths.canopy).toBeGreaterThan(result.defWidths.facetmedia);
          }
          // At phone width the parts stack in order, fig above text.
          if (viewport.width < 500) {
            expect(result.stacked.length).toBe(9);
            for (const row of result.stacked) {
              expect(row.singleColumn).toBe(true);
              expect(row.figAboveText).toBe(true);
            }
          }
          // Research keeps its calm static engraving: no video there.
          expect(result.researchVideo).toBe(false);
          await context.close();
        }
      }
      // Emulated reduced motion: the static engraving is unaffected — still
      // no video, machine still visible.
      for (const page2 of [page]) {
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          reducedMotion: 'reduce',
        });
        const tab = await context.newPage();
        await tab.goto(`http://127.0.0.1:${port}${page2}`, { waitUntil: 'load' });
        await tab.waitForTimeout(300);
        const result = await tab.evaluate(() => {
          const canopy = document.querySelector('.bands [data-exp="canopy"] .enc-fig');
          const visibleImg = Array.from(canopy?.querySelectorAll('.machine img') ?? []).find(
            (img) => {
              const pic = img.closest('picture');
              return !!pic && getComputedStyle(pic).display !== 'none';
            },
          ) as HTMLElement | undefined;
          return {
            hasVideo: !!canopy?.querySelector('video'),
            machineDisplay: visibleImg ? getComputedStyle(visibleImg).display : null,
            machineVisible: !!visibleImg && visibleImg.getBoundingClientRect().height > 0,
          };
        });
        expect(result.hasVideo).toBe(false);
        expect(result.machineDisplay).not.toBe('none');
        expect(result.machineVisible).toBe(true);
        await context.close();
      }
    } finally {
      await browser.close();
    }
  }, 120000);
});
