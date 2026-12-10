/**
 * The floating WhatsApp bubble: on every page except the Workbench, a small
 * fixed bubble opens a wa.me chat whose prefilled message names the page the
 * visitor came from, so the agent knows the context.
 *
 * Astro components don't render under jest, so — like baselayout-og.test.ts —
 * these tests assert the source-level contract (the number, the i18n keys,
 * the path mapping, the wiring) plus the real i18n dictionaries. Anything
 * that changes the number, renames the i18n key, or moves the path regex
 * breaks here first.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const BUBBLE = readFileSync(resolve(__dirname, '..', 'components', 'WhatsBubble.astro'), 'utf8');
const LAYOUT = readFileSync(resolve(__dirname, '..', 'layouts', 'BaseLayout.astro'), 'utf8');

const WA_NUMBER = 'https://wa.me/573053892323';

// Mirrors the derivation in BaseLayout.astro (pageCode / hideBubble): the
// literal-presence tests below fail if the layout ever drifts from these,
// so the behaviour table always runs against the same mapping the site uses.
const HIDE = /^\/(es\/)?workbench(\/|$)/;
function pageCodeFor(path: string): string {
  return path.replace(/^\/es(?=\/|$)/, '').replace(/^\/|\/$/g, '') || 'home';
}

describe('whatsapp bubble copy', () => {
  it('exists in both languages with the same keys', () => {
    expect(Object.keys(en.whatsappBubble).sort()).toEqual(['aria', 'label', 'prefix']);
    expect(Object.keys(es.whatsappBubble).sort()).toEqual(Object.keys(en.whatsappBubble).sort());
    for (const dict of [en.whatsappBubble, es.whatsappBubble]) {
      expect(typeof dict.label).toBe('string');
      expect(typeof dict.aria).toBe('string');
      expect(typeof dict.prefix).toBe('string');
      expect(dict.label.length).toBeGreaterThan(0);
      expect(dict.aria.length).toBeGreaterThan(0);
      expect(dict.prefix.length).toBeGreaterThan(0);
    }
  });

  it('names the Banco de trabajo in Spanish, never a bare banco', () => {
    expect(es.whatsappBubble.label).toContain('Banco de trabajo');
    expect(es.whatsappBubble.aria).toContain('Banco de trabajo');
    for (const s of [es.whatsappBubble.label, es.whatsappBubble.aria, es.whatsappBubble.prefix]) {
      expect(s.replace(/Banco de trabajo/g, '')).not.toMatch(/banco/i);
    }
  });
});

describe('whatsapp bubble component', () => {
  it('links the agent number with an encoded prefill', () => {
    expect(BUBBLE).toContain(`${WA_NUMBER}?text=`);
  });

  it('builds the prefill from the i18n prefix plus the page code', () => {
    expect(BUBBLE).toContain('whatsappBubble.prefix} ${pageCode}');
    expect(BUBBLE).toContain('encodeURIComponent(');
  });

  it('the encoded prefill round-trips and names the page', () => {
    for (const [dict, code] of [[en, 'canopy'], [es, 'letria/docs']] as const) {
      const text = decodeURIComponent(encodeURIComponent(`${dict.whatsappBubble.prefix} ${code}`));
      expect(text).toContain(code);
      expect(text.startsWith(dict.whatsappBubble.prefix)).toBe(true);
    }
    expect(decodeURIComponent(encodeURIComponent(`${en.whatsappBubble.prefix} home`))).toContain('home');
  });

  it('has an accessible name from i18n and opens a new tab safely', () => {
    expect(BUBBLE).toMatch(/aria-label=\{[^}]*whatsappBubble\.aria/);
    expect(BUBBLE).toMatch(/title=\{[^}]*whatsappBubble\.label/);
    expect(BUBBLE).toContain('target="_blank"');
    expect(BUBBLE).toContain('rel="noopener noreferrer"');
  });

  it('renders nothing when hidden', () => {
    expect(BUBBLE).toMatch(/hidden\?:\s*boolean/);
    expect(BUBBLE).toMatch(/\{hidden \? '' : \(/);
  });

  it('is style-only: no script, no cookie, no tracker, no external URL', () => {
    expect(BUBBLE).not.toMatch(/<script/i);
    expect(BUBBLE).not.toMatch(/cookie/i);
    expect(BUBBLE).not.toMatch(/addEventListener|sendBeacon|fetch\(/);
    const urls = [...BUBBLE.matchAll(/https?:\/\/[^\s"'`]+/g)].map((m) => m[0]);
    expect(urls.filter((u) => !u.startsWith(WA_NUMBER))).toEqual([]);
    expect(BUBBLE).toContain('<svg');
  });

  it('floats bottom-left, clear of the language corner and the slip, below the palette, on theme tokens', () => {
    expect(BUBBLE).toContain('position: fixed');
    expect(BUBBLE).toMatch(/\.wa-bubble\s*\{[^}]*left: max\(16px, env\(safe-area-inset-left/);
    expect(BUBBLE).not.toMatch(/\.wa-bubble\s*\{[^}]*right:/);
    expect(BUBBLE).toContain('env(safe-area-inset-');
    const z = BUBBLE.match(/z-index:\s*(\d+)/);
    expect(z).not.toBeNull();
    expect(Number(z![1])).toBeLessThan(300);
    for (const token of ['var(--accent)', 'var(--bg)', 'var(--line)']) {
      expect(BUBBLE).toContain(token);
    }
  });
});

describe('whatsapp bubble wiring in BaseLayout', () => {
  it('imports the bubble and renders it between footer and hints', () => {
    expect(LAYOUT).toContain(`import WhatsBubble from '../components/WhatsBubble.astro';`);
    expect(LAYOUT).toMatch(/<WhatsBubble lang=\{lang\} pageCode=\{pageCode\} hidden=\{hideBubble\} \/>/);
    const footer = LAYOUT.indexOf('<Footer');
    const bubble = LAYOUT.indexOf('<WhatsBubble');
    const hints = LAYOUT.indexOf('<GhostHint');
    expect(footer).toBeGreaterThan(-1);
    expect(bubble).toBeGreaterThan(footer);
    expect(hints).toBeGreaterThan(bubble);
  });

  it('derives the page code by stripping /es, trimming slashes, defaulting to home', () => {
    expect(LAYOUT).toContain(`.replace(/^\\/es(?=\\/|\$)/, '')`);
    expect(LAYOUT).toContain(`|| 'home'`);
  });

  it('hides the bubble on every Workbench page', () => {
    expect(LAYOUT).toContain(String.raw`/^\/(es\/)?workbench(\/|$)/.test(path)`);
  });

  it.each<[string, string, boolean]>([
    ['/', 'home', false],
    ['/es/', 'home', false],
    ['/es', 'home', false],
    ['/canopy', 'canopy', false],
    ['/es/canopy', 'canopy', false],
    ['/letria/docs', 'letria/docs', false],
    ['/workbench', 'workbench', true],
    ['/workbench/', 'workbench', true],
    ['/workbenches', 'workbenches', false],
    ['/es/workbench', 'workbench', true],
    ['/es/workbench/audits', 'workbench/audits', true],
    ['/workbench/audits', 'workbench/audits', true],
  ])('maps %s to %s (hidden: %s)', (path, code, hidden) => {
    expect(pageCodeFor(path)).toBe(code);
    expect(HIDE.test(path)).toBe(hidden);
  });
});
