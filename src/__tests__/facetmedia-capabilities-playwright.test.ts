/**
 * @jest-environment node
 *
 * facetMedia capabilities finder in a real browser: the idle page fits four
 * phone screens, groups open collapsed to three rows, one row opens at a
 * time, controls fit a 320px phone, ?facet= filters, #facet-<name> opens
 * its group, and without JavaScript every group shows all its content.
 * Serves the built dist/; skips when dist/ or Chromium is unavailable.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const DIST = resolve(__dirname, '../../dist');
const DIST_READY = existsSync(join(DIST, 'facetmedia', 'capabilities', 'index.html'));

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

const PAGES = ['/facetmedia/capabilities/', '/es/facetmedia/capabilities/'] as const;

async function launch() {
  try {
    return await chromium.launch();
  } catch {
    return null;
  }
}

describe('facetmedia capabilities finder in the browser', () => {
  it.each(PAGES)('idle %s fits four phone screens with closed three-row groups', async (page) => {
    if (!DIST_READY) {
      console.warn('skipping: dist/ not built');
      return;
    }
    const browser = await launch();
    if (!browser) {
      console.warn('skipping: Chromium unavailable');
      return;
    }
    try {
      const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
      const tab = await context.newPage();
      await tab.goto(`http://127.0.0.1:${port}${page}`, { waitUntil: 'load' });
      await tab.waitForSelector('[data-fm-controls]:not([hidden])', { timeout: 15000 });
      const geom = await tab.evaluate(() => {
        const height = document.documentElement.scrollHeight;
        const groups = [...document.querySelectorAll<HTMLElement>('.fm-group')].map((g) => ({
          collapsed: g.dataset.collapsed,
          expanded: g.querySelector('.fm-group-toggle')?.getAttribute('aria-expanded'),
          rows: [...g.querySelectorAll('.fm-cap')].filter(
            (row) => !row.hasAttribute('hidden') && (row as HTMLElement).offsetParent !== null,
          ).length,
        }));
        return { height, groups };
      });
      // Four 915px screens: the idle page with one search, two chip rows and
      // eight collapsed groups stays at or under 3660px.
      expect(geom.height).toBeLessThanOrEqual(3660);
      expect(geom.groups.length).toBeGreaterThan(0);
      for (const group of geom.groups) {
        expect(group.collapsed).toBe('true');
        expect(group.expanded).toBe('false');
        expect(group.rows).toBe(3);
      }
      await context.close();
    } finally {
      await browser.close();
    }
  }, 180000);

  it('opens one capability row at a time', async () => {
    if (!DIST_READY) {
      console.warn('skipping: dist/ not built');
      return;
    }
    const browser = await launch();
    if (!browser) {
      console.warn('skipping: Chromium unavailable');
      return;
    }
    try {
      const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
      const tab = await context.newPage();
      await tab.goto(`http://127.0.0.1:${port}/facetmedia/capabilities/`, { waitUntil: 'load' });
      await tab.waitForSelector('[data-fm-controls]:not([hidden])', { timeout: 15000 });
      const toggles = tab.locator('.fm-group:first-of-type .fm-cap-toggle');
      await toggles.nth(0).click();
      await toggles.nth(1).click();
      const open = await tab.evaluate(() =>
        [...document.querySelectorAll('.fm-cap-toggle')].filter(
          (t) => t.getAttribute('aria-expanded') === 'true',
        ).length,
      );
      expect(open).toBe(1);
      const bodies = await tab.evaluate(() =>
        [...document.querySelectorAll('.fm-cap-body')].filter(
          (b) => !(b as HTMLElement).hasAttribute('hidden'),
        ).length,
      );
      expect(bodies).toBe(1);
      await context.close();
    } finally {
      await browser.close();
    }
  }, 180000);

  it.each(PAGES)('controls stay usable at 320px on %s with no sideways scroll', async (page) => {
    if (!DIST_READY) {
      console.warn('skipping: dist/ not built');
      return;
    }
    const browser = await launch();
    if (!browser) {
      console.warn('skipping: Chromium unavailable');
      return;
    }
    try {
      const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
      const tab = await context.newPage();
      await tab.goto(`http://127.0.0.1:${port}${page}`, { waitUntil: 'load' });
      await tab.waitForSelector('[data-fm-controls]:not([hidden])', { timeout: 15000 });
      const geom = await tab.evaluate(() => {
        const rect = (el: Element | null) => (el ? el.getBoundingClientRect().height : 0);
        return {
          pageScroll: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          search: rect(document.querySelector('#fm-q')),
          chips: [...document.querySelectorAll('[data-fm-facets] .fm-chip, [data-fm-gpu] .fm-chip')].map((c) => rect(c)),
          toggles: [...document.querySelectorAll('.fm-group-toggle')].slice(0, 3).map((t) => rect(t)),
          rows: [...document.querySelectorAll('.fm-cap-toggle')].slice(0, 3).map((t) => rect(t)),
        };
      });
      expect(geom.pageScroll).toBeLessThanOrEqual(geom.innerWidth);
      expect(geom.search).toBeGreaterThanOrEqual(44);
      for (const h of [...geom.chips, ...geom.toggles, ...geom.rows]) {
        expect(h).toBeGreaterThanOrEqual(44);
      }
      await context.close();
    } finally {
      await browser.close();
    }
  }, 180000);

  it('?facet=audio filters to the audio group', async () => {
    if (!DIST_READY) {
      console.warn('skipping: dist/ not built');
      return;
    }
    const browser = await launch();
    if (!browser) {
      console.warn('skipping: Chromium unavailable');
      return;
    }
    try {
      const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
      const tab = await context.newPage();
      await tab.goto(`http://127.0.0.1:${port}/facetmedia/capabilities/?facet=audio`, {
        waitUntil: 'load',
      });
      await tab.waitForSelector('[data-fm-controls]:not([hidden])', { timeout: 15000 });
      const visible = await tab.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.fm-group')]
          .filter((g) => !g.hasAttribute('hidden'))
          .map((g) => g.dataset.facet),
      );
      expect(visible).toEqual(['audio']);
      const pressed = await tab.evaluate(
        () => document.querySelector('[data-facet="audio"]')?.getAttribute('aria-pressed'),
      );
      expect(pressed).toBe('true');
      await context.close();
    } finally {
      await browser.close();
    }
  }, 180000);

  it('#facet-audio opens that group and brings it into view', async () => {
    if (!DIST_READY) {
      console.warn('skipping: dist/ not built');
      return;
    }
    const browser = await launch();
    if (!browser) {
      console.warn('skipping: Chromium unavailable');
      return;
    }
    try {
      const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
      const tab = await context.newPage();
      await tab.goto(`http://127.0.0.1:${port}/facetmedia/capabilities/#facet-audio`, {
        waitUntil: 'load',
      });
      await tab.waitForSelector('[data-fm-controls]:not([hidden])', { timeout: 15000 });
      const geom = await tab.evaluate(() => {
        const group = document.querySelector<HTMLElement>('#facet-audio');
        if (!group) return null;
        const rect = group.getBoundingClientRect();
        return {
          collapsed: group.dataset.collapsed,
          expanded: group.querySelector('.fm-group-toggle')?.getAttribute('aria-expanded'),
          top: rect.top,
          rows: group.querySelectorAll('.fm-cap:not([hidden])').length,
        };
      });
      expect(geom).not.toBeNull();
      expect(geom?.collapsed).toBe('false');
      expect(geom?.expanded).toBe('true');
      expect(geom?.rows).toBeGreaterThan(3);
      expect(Math.abs(geom?.top ?? 9999)).toBeLessThan(915);
      await context.close();
    } finally {
      await browser.close();
    }
  }, 180000);

  it.each(PAGES)('without JavaScript every group shows all its content on %s', async (page) => {
    if (!DIST_READY) {
      console.warn('skipping: dist/ not built');
      return;
    }
    const browser = await launch();
    if (!browser) {
      console.warn('skipping: Chromium unavailable');
      return;
    }
    try {
      const context = await browser.newContext({ viewport: { width: 412, height: 915 }, javaScriptEnabled: false });
      const tab = await context.newPage();
      await tab.goto(`http://127.0.0.1:${port}${page}`, { waitUntil: 'load' });
      const geom = await tab.evaluate(() => {
        const controls = document.querySelector('[data-fm-controls]');
        const groups = [...document.querySelectorAll<HTMLElement>('.fm-group')];
        const hiddenGroups = groups.filter((g) => g.hasAttribute('hidden')).length;
        const hiddenBodies = [...document.querySelectorAll('.fm-cap-body')].filter((b) =>
          (b as HTMLElement).hasAttribute('hidden'),
        ).length;
        const structured = [...document.querySelectorAll('script[type="application/ld+json"]')]
          .map((s) => s.textContent ?? '')
          .join('\n');
        return {
          controlsHidden: controls?.hasAttribute('hidden') ?? false,
          groups: groups.length,
          hiddenGroups,
          hiddenBodies,
          itemCount: (structured.match(/"@type":"ListItem"/g) ?? []).length,
        };
      });
      expect(geom.controlsHidden).toBe(true);
      expect(geom.groups).toBeGreaterThan(0);
      expect(geom.hiddenGroups).toBe(0);
      expect(geom.hiddenBodies).toBe(0);
      // The structured data keeps all entries even with scripting off.
      expect(geom.itemCount).toBeGreaterThan(100);
      await context.close();
    } finally {
      await browser.close();
    }
  }, 180000);
});
