/** @jest-environment node */
/**
 * The retired founding offer: the Workbench pages carry no founding slot, so
 * the edge answers every page untouched. The KV helpers, the route table and
 * the coupon renderers keep working: the coupons are the three standing
 * offers (free call, voluntary publishing, re-audit) whatever the live count
 * is. The copy asserts the new two-tier audit prices, the strictly opt-in
 * Zenodo rule and the singular voice.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FOUNDING_TOTAL,
  fetchFoundingLeft,
  formatFoundingLeft,
  parseFoundingLeft,
  readFoundingLeft,
  writeFoundingLeft,
} from '../lib/founding-spots';
import { fillFoundingHtml, foundingRoute, rewriteFoundingSpots } from '../../functions/founding-spots';
import { labPageHtml, labPageMarkdown } from '../lib/lab-page';
import { PRICES } from '../lib/prices';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const CARD_HTML =
  '<p class="wb-card-link"><a class="wb-more" href="/workbench/audits">card</a></p>';

const okFetch = (body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;

describe('parseFoundingLeft', () => {
  it('accepts integers 0..5 as strings or numbers', () => {
    expect(parseFoundingLeft('3')).toBe(3);
    expect(parseFoundingLeft(0)).toBe(0);
    expect(parseFoundingLeft('5')).toBe(5);
  });
  it('rejects anything outside 0..5 or not an integer', () => {
    for (const bad of ['6', '-1', 'x', '', '2.5', 2.5, null, undefined, {}, []]) {
      expect(parseFoundingLeft(bad)).toBeNull();
    }
  });
});

describe('read/writeFoundingLeft', () => {
  it('round-trips through KV', async () => {
    const store = new Map<string, string>();
    const kv = {
      get: async (k: string) => store.get(k) ?? null,
      put: async (k: string, v: string) => {
        store.set(k, v);
      },
    };
    await writeFoundingLeft(kv, 3);
    expect(await readFoundingLeft(kv)).toBe(3);
  });
  it('reads null when the value is missing, unreadable or out of range', async () => {
    expect(await readFoundingLeft(undefined)).toBeNull();
    expect(await readFoundingLeft({ get: async () => null })).toBeNull();
    expect(await readFoundingLeft({ get: async () => '9' })).toBeNull();
    expect(
      await readFoundingLeft({
        get: async () => {
          throw new Error('kv down');
        },
      }),
    ).toBeNull();
  });
});

describe('formatFoundingLeft', () => {
  it('fills both language templates', () => {
    expect(formatFoundingLeft('{n} of {total} left', 2)).toBe('2 of 5 left');
    expect(formatFoundingLeft('Quedan {n} de {total}', 4)).toBe('Quedan 4 de 5');
  });
});

describe('fetchFoundingLeft', () => {
  it('returns the announced count', async () => {
    await expect(fetchFoundingLeft(okFetch({ left: 3, total: 5 }))).resolves.toBe(3);
  });
  it('returns null when the read fails or lies outside 0..5', async () => {
    await expect(fetchFoundingLeft(okFetch({ left: 9, total: 5 }))).resolves.toBeNull();
    await expect(fetchFoundingLeft(okFetch({ left: 'x' }))).resolves.toBeNull();
    await expect(fetchFoundingLeft(async () => new Response('no', { status: 503 }))).resolves.toBeNull();
    await expect(
      fetchFoundingLeft(async () => {
        throw new Error('down');
      }),
    ).resolves.toBeNull();
  });
});

describe('foundingRoute', () => {
  it('matches the workbench pages in both languages and nothing else', () => {
    expect(foundingRoute('/workbench')).toBe('en');
    expect(foundingRoute('/workbench/')).toBe('en');
    expect(foundingRoute('/workbench/audits')).toBe('en');
    expect(foundingRoute('/workbench/audits/')).toBe('en');
    expect(foundingRoute('/es/workbench')).toBe('es');
    expect(foundingRoute('/es/workbench/audits/')).toBe('es');
    for (const path of ['/workbench/book', '/workbench/audits/slug', '/roadmap', '/es/newspaper/', '/']) {
      expect(foundingRoute(path)).toBeNull();
    }
  });
});

describe('fillFoundingHtml with the offer retired', () => {
  it('passes every page through untouched whatever the count is', () => {
    for (const left of [4, 0, null]) {
      expect(fillFoundingHtml(CARD_HTML, 'en', left)).toBe(CARD_HTML);
      expect(fillFoundingHtml(CARD_HTML, 'es', left)).toBe(CARD_HTML);
    }
  });
});

describe('rewriteFoundingSpots with the offer retired', () => {
  it('answers the page untouched without reading the count', async () => {
    const out = await rewriteFoundingSpots(new Response(CARD_HTML, { status: 200 }), 'en', okFetch({ left: 1, total: 5 }));
    expect(await out.text()).toBe(CARD_HTML);
  });
  it('answers the page untouched when the count cannot be read', async () => {
    const out = await rewriteFoundingSpots(
      new Response(CARD_HTML, { status: 200 }),
      'es',
      okFetch({ left: 'x', total: FOUNDING_TOTAL }),
    );
    expect(await out.text()).toBe(CARD_HTML);
  });
});

describe('lab page coupons with the founding offer retired', () => {
  const one = [
    {
      id: 'e1', date: '2026-10-06T01:09:26.735Z', title: 'Newest', body: 'First.',
      type: 'launch', topic: 'canopy', link: null,
    },
  ];
  it('prints the three standing coupons whatever the live count is', () => {
    for (const foundingLeft of [4, 0, null]) {
      const html = labPageHtml(one, 'en', { foundingLeft });
      expect(html.match(/class="coupon"/g)).toHaveLength(3);
      expect(html).not.toContain('The first 5 audits');
      expect(html).toContain('25 %');
      expect(html).toContain('30 %');
    }
  });
  it('prints no coupons with the unavailable line', () => {
    const html = labPageHtml([], 'en', { unavailable: true, foundingLeft: null });
    expect(html).toContain('lab-empty');
    expect(html).not.toContain('class="coupon"');
  });
  it('twins the three coupons as plain markdown lines with links', () => {
    const md = labPageMarkdown(one, 'en', { foundingLeft: 0 });
    expect(md).not.toContain('The first 5 audits');
    expect(md).toContain('25 %');
  });
});

describe('retired founding offer markers and copy', () => {
  it('no workbench view carries a founding slot', () => {
    const audits = readFileSync(resolve(__dirname, '..', 'views', 'WorkbenchAudits.astro'), 'utf8');
    for (const marker of ['data-founding-body', 'id="founding-left"', 'wba-left', 'wb-left', 'wb-founding']) {
      expect(audits).not.toContain(marker);
    }
    const workbench = readFileSync(resolve(__dirname, '..', 'views', 'Workbench.astro'), 'utf8');
    for (const marker of ['id="founding-left"', 'wb-left', 'wb-founding']) {
      expect(workbench).not.toContain(marker);
    }
  });
  it('the workbench card links the audits page with no live count', () => {
    const workbench = readFileSync(resolve(__dirname, '..', 'views', 'Workbench.astro'), 'utf8');
    expect(workbench).toContain("localizePath('/workbench/audits', lang)");
    expect(workbench).toContain('{w.audits.cardLink}');
  });
  it('both languages carry the two audit tiers from the single price origin', () => {
    expect(PRICES.auditDiagnostic).toEqual({ usd: 400, cop: 1_500_000 });
    expect(PRICES.audit).toEqual({ usd: 1_500, cop: 5_800_000 });
    for (const d of [en, es]) {
      expect(d.workbench.audits.tiers.items).toHaveLength(2);
      expect(d.workbench.audits.tiers.items[0][1]).toContain(`USD ${PRICES.auditDiagnostic.usd}`);
      expect(d.workbench.audits.tiers.items[1][1]).toContain(`USD ${PRICES.audit.usd}`);
      expect(Object.keys(d.workbench.audits.offers).sort()).toEqual(['kicker', 'public', 'reaudit', 'rules', 'zenodoNote']);
    }
  });
  it('Zenodo publication is strictly opt-in with a 25 % discount and no forced text', () => {
    for (const d of [en, es]) {
      expect(d.workbench.audits.offers.public.text).toContain('25 %');
      expect(d.workbench.audits.offers.rules[0]).toMatch(/private by default|privada por defecto/);
    }
    const copy = JSON.stringify(en.workbench.audits) + JSON.stringify(es.workbench.audits);
    expect(copy).not.toMatch(/15 d/);
    expect(copy).not.toMatch(/se publica de todos modos/);
    expect(copy).not.toMatch(/published anyway/);
    expect(copy).not.toMatch(/founding/i);
    expect(copy).not.toMatch(/50 % (del precio|of the price)/);
    expect(copy).not.toMatch(/20 % (del precio|of the price)/);
  });
  it('the retired-offer copy speaks in the first person singular', () => {
    for (const d of [en, es]) {
      const words = (JSON.stringify(d.workbench.audits) + JSON.stringify(d.book)).toLowerCase().split(/[^\p{L}]+/u);
      for (const pronoun of ['we', 'us', 'our', 'ours']) {
        expect(words).not.toContain(pronoun);
      }
    }
    const esScope = JSON.stringify(es.workbench.audits) + JSON.stringify(es.book);
    for (const plural of ['construimos', 'hacemos', 'ofrecemos', 'decidimos', 'nuestr', 'quienes construy', 'te ayudamos']) {
      expect(esScope.toLowerCase()).not.toContain(plural);
    }
  });
});
