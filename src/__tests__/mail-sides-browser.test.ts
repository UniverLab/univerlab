/**
 * @jest-environment node
 *
 * A letter that does not fit one side, in a real browser at 390x760 and
 * 360x640: its text is split across the two sides, nothing inside the letter
 * scrolls, no line is cut in half, the chat button steps aside, the turn button
 * and a swipe turn the sheet, and Escape closes it. A short letter stays on one
 * side with no turn button. The announcements feed is stubbed so the letters
 * are the same every run. Serves the built dist/; skips when dist/ or Chromium
 * is unavailable.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';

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

const LONG =
  'Canopy 3.3 changes how the crown of every tree in the forest plot is measured. The new pass reads the leaves ' +
  'from the top down, so a tree that hides behind its neighbour is no longer counted as missing. Every number in ' +
  'the last season was measured again with the new pass, and the differences are small but they are real: the ' +
  'canopy cover rises by a few percent in the dense plots and stays the same in the open ones. The lab keeps the ' +
  'old pass for comparison until the next field season, and the raw images are published with the release notes ' +
  'so that anyone can repeat the count by hand, leaf by leaf, and check the result against the table below.';

const SHORT = 'Canopy 3.3 is out: the crown count is faster now.';

/** The lab letter the feed stubs: one announcement from this week. */
function entries(body: string) {
  return {
    entries: [
      {
        id: 'canopy-3-3',
        date: new Date(Date.now() - 3600_000).toISOString(),
        title: 'Canopy 3.3',
        body,
        title_es: null,
        body_es: null,
        type: 'update',
        topic: 'canopy',
        link: null,
      },
    ],
  };
}

let server: Server;
let origin = '';
let browser: Browser | null = null;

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
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    browser = await chromium.launch();
  } catch {
    browser = null;
  }
}, 60000);

afterAll(async () => {
  if (browser) await browser.close();
  if (server) await new Promise<void>((done) => server.close(() => done()));
});

const RUN = DIST_READY ? describe : describe.skip;

/** Opens the page with the stubbed feed and opens the lab letter. */
async function openLetter(body: string, width: number, height: number): Promise<Page> {
  const context = await browser!.newContext({
    viewport: { width, height },
    reducedMotion: 'reduce', // opens straight onto the letter, no ritual
  });
  const page = await context.newPage();
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin)) return route.continue();
    if (url.startsWith('https://announcements.univerlab.org/events')) return route.abort();
    if (url.startsWith('https://announcements.univerlab.org/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(entries(body)),
      });
    }
    return route.abort();
  });
  await page.goto(`${origin}/`, { waitUntil: 'load' });
  await page.waitForSelector('.mailbox[data-mail="1"]', { timeout: 20000 });
  await page.click('.mailbox');
  await page.waitForSelector('.mail-pop .side.front .typed:not(:empty)', { timeout: 20000 });
  return page;
}

RUN('a letter that does not fit one side, in the browser', () => {
  const sizes = [
    { name: '390x760', width: 390, height: 760 },
    { name: '360x640', width: 360, height: 640 },
  ];

  for (const size of sizes) {
    it(`splits the text across two sides at ${size.name}, with nothing scrolled or clipped`, async () => {
      if (!browser) return;
      const page = await openLetter(LONG, size.width, size.height);
      try {
        const report = await page.evaluate(() => {
          const letter = document.querySelector<HTMLElement>('.mail-pop .letter')!;
          const leaf = document.querySelector<HTMLElement>('.mail-pop .leaf')!;
          const sides = Array.from(document.querySelectorAll<HTMLElement>('.mail-pop .side'));
          const visible = sides.find((s) => !s.hasAttribute('inert') && !s.hidden)!;
          const body = visible.querySelector<HTMLElement>('.body')!;
          const bodyRect = body.getBoundingClientRect();
          // Every line of the visible text sits inside the body's box.
          const range = document.createRange();
          range.selectNodeContents(body.querySelector('.typed') ?? body);
          const cut = Array.from(range.getClientRects()).filter(
            (r) => r.top < bodyRect.top - 0.5 || r.bottom > bodyRect.bottom + 0.5,
          ).length;
          const letterRect = letter.getBoundingClientRect();
          const everyPart = Array.from(visible.querySelectorAll<HTMLElement>('a, .next, .turn, .sign, .ps'))
            .filter((el) => !el.hidden && getComputedStyle(el).visibility !== 'hidden')
            .map((el) => el.getBoundingClientRect())
            .every((r) => r.left >= letterRect.left - 0.5 && r.right <= letterRect.right + 0.5 && r.bottom <= letterRect.bottom + 0.5);
          const chat = document.querySelector<HTMLElement>('.wa-bubble');
          return {
            twoSides: !document.querySelector<HTMLElement>('.side.back')!.hidden,
            turnFrontVisible: getComputedStyle(document.querySelector('.turn-front')!).visibility === 'visible',
            bodyScrolls: body.scrollHeight > body.clientHeight + 1,
            // The visible side is the sheet's text: its own box must not overflow.
            sideScrolls: visible.scrollHeight > visible.clientHeight + 1 || visible.scrollWidth > visible.clientWidth + 1,
            cutLines: cut,
            everyPartInside: everyPart,
            leafTurned: leaf.classList.contains('turned'),
            mailOpen: document.documentElement.dataset.mailOpen !== undefined,
            chatHidden: !chat || getComputedStyle(chat).display === 'none',
          };
        });
        expect(report.twoSides).toBe(true);
        expect(report.turnFrontVisible).toBe(true);
        expect(report.bodyScrolls).toBe(false);
        expect(report.sideScrolls).toBe(false);
        expect(report.cutLines).toBe(0);
        expect(report.everyPartInside).toBe(true);
        expect(report.leafTurned).toBe(false);
        expect(report.mailOpen).toBe(true);
        expect(report.chatHidden).toBe(true);
      } finally {
        await page.context().close();
      }
    }, 60000);
  }

  it('turns over with the turn button, moves the focus to the back, and back again', async () => {
    if (!browser) return;
    const page = await openLetter(LONG, 390, 760);
    try {
      await page.click('.turn-front');
      await page.waitForFunction(() => document.querySelector('.mail-pop .leaf')!.classList.contains('turned'));
      expect(await page.evaluate(() => document.activeElement?.className)).toContain('turn-back');
      // The hidden front is out of the reading order and the keyboard.
      expect(await page.evaluate(() => document.querySelector('.side.front')!.hasAttribute('inert'))).toBe(true);
      await page.click('.turn-back');
      await page.waitForFunction(() => !document.querySelector('.mail-pop .leaf')!.classList.contains('turned'));
      expect(await page.evaluate(() => document.activeElement?.className)).toContain('turn-front');
    } finally {
      await page.context().close();
    }
  }, 60000);

  it('turns over with a sideways swipe on the sheet, and not with a short or vertical one', async () => {
    if (!browser) return;
    const page = await openLetter(LONG, 390, 760);
    try {
      const box = await page.locator('.mail-pop .letter').boundingBox();
      const y = box!.y + box!.height * 0.5;
      const x = box!.x + box!.width * 0.5;
      const swipe = async (dx: number, dy: number) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
        await page.mouse.move(x + dx, y + dy, { steps: 4 });
        await page.mouse.up();
      };
      const turned = () => page.evaluate(() => document.querySelector('.mail-pop .leaf')!.classList.contains('turned'));
      await swipe(30, 0); // under 40 px
      expect(await turned()).toBe(false);
      await swipe(-60, 80); // more vertical than sideways
      expect(await turned()).toBe(false);
      await swipe(-60, 0); // sideways, to the left
      expect(await turned()).toBe(true);
      await swipe(60, 0); // and back, to the right
      expect(await turned()).toBe(false);
    } finally {
      await page.context().close();
    }
  }, 60000);

  it('closes with Escape from the back as well as the front', async () => {
    if (!browser) return;
    const page = await openLetter(LONG, 390, 760);
    try {
      await page.click('.turn-front');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.mail-pop', { state: 'detached', timeout: 5000 });
    } finally {
      await page.context().close();
    }
  }, 60000);

  it('types the front during the ritual, then shows its turn button, and the back is already written', async () => {
    if (!browser) return;
    const context = await browser.newContext({ viewport: { width: 390, height: 760 }, reducedMotion: 'no-preference' });
    const page = await context.newPage();
    try {
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url.startsWith(origin)) return route.continue();
        if (url.startsWith('https://announcements.univerlab.org/events')) return route.abort();
        if (url.startsWith('https://announcements.univerlab.org/')) {
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify(entries(LONG)),
          });
        }
        return route.abort();
      });
      await page.goto(`${origin}/`, { waitUntil: 'load' });
      await page.waitForSelector('.mailbox[data-mail="1"]', { timeout: 20000 });
      await page.click('.mailbox');
      // The ritual: turn the letter over, then break the seal.
      await page.waitForSelector('.mail-pop .stage', { timeout: 20000 });
      await page.hover('.mail-pop .stage');
      await page.waitForSelector('.mail-pop .seal', { timeout: 20000 });
      await page.click('.mail-pop .seal');
      // The turn button shows only when the typing has ended.
      await page.waitForSelector('.mail-pop .turn-front.on', { timeout: 30000 });
      const after = await page.evaluate(() => {
        const front = document.querySelector<HTMLElement>('.side.front .typed')!.textContent ?? '';
        const back = document.querySelector<HTMLElement>('.side.back .typed')!.textContent ?? '';
        return {
          frontLength: front.length,
          backLength: back.length,
          caretGone: !document.querySelector('.mail-pop .caret'),
          turnVisible: getComputedStyle(document.querySelector('.turn-front')!).visibility === 'visible',
          leafTurned: document.querySelector('.mail-pop .leaf')!.classList.contains('turned'),
        };
      });
      expect(after.frontLength).toBeGreaterThan(0);
      expect(after.backLength).toBeGreaterThan(0);
      expect(after.caretGone).toBe(true);
      expect(after.turnVisible).toBe(true);
      expect(after.leafTurned).toBe(false);
    } finally {
      await context.close();
    }
  }, 90000);

  it('keeps a letter that fits one side on one side, with no turn button', async () => {
    if (!browser) return;
    const page = await openLetter(SHORT, 390, 760);
    try {
      const single = await page.evaluate(() => ({
        backHidden: document.querySelector<HTMLElement>('.side.back')!.hidden,
        turnHidden: document.querySelector<HTMLElement>('.turn-front')!.hidden,
        turnBackHidden: document.querySelector<HTMLElement>('.turn-back')!.hidden,
      }));
      expect(single).toEqual({ backHidden: true, turnHidden: true, turnBackHidden: true });
    } finally {
      await page.context().close();
    }
  }, 60000);
});
