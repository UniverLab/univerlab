/** @jest-environment node */
/**
 * The promotion catalogue: code matching, the Bogota windows, the gift and
 * slots benefits and the fixed claim answers with their funnel points.
 * Nothing here may reach the model, and no message text is stored beyond
 * what the agent stores today.
 */

jest.mock(
  'cloudflare:workers',
  () => ({
    DurableObject: class {
      constructor(ctx, env) {
        this.ctx = ctx;
        this.env = env;
      }
    },
  }),
  { virtual: true }
);

import type { PromoDef, PromoSql } from '../src/promo';
import {
  PROMO_CATALOGUE,
  PROMO_END_MS,
  PROMO_OPEN_MS,
  claimGift,
  claimSlot,
  countClaims,
  findPromo,
  isPromoClaim,
  promoDates,
  promoListText,
  promoMainText,
  promoPreviewText,
  promoWindow,
  resolvePromo,
} from '../src/promo';
import { WA_PROMO_EVENTS, recordWa } from '../src/funnel';

const GIFT_UTM = '?utm_source=whatsapp&utm_medium=chat&utm_campaign=novena-guia';
const GUIDE_LINK = {
  es: `https://univerlab.org/es/novena/${GIFT_UTM}`,
  en: `https://univerlab.org/novena/${GIFT_UTM}`,
};
const GUIDE_PDF_LINK = 'https://library.univerlab.org/guias/fabrica-de-software.pdf';

/** A slots promotion that lives only in tests, never in the catalogue. */
function testSlotsDef(): PromoDef {
  const texts = (win: string) => ({
    main: (slot: number) => win + ' N.º ' + slot + '/2.',
    already: 'test already',
    full: 'test full',
    retry: 'test retry',
    early: 'test early',
    ended: 'test ended',
  });
  return {
    code: 'TESTSLOTS',
    openMs: Date.UTC(2026, 0, 1),
    endMs: Date.UTC(2027, 0, 1),
    kind: 'slots',
    slotsN: 2,
    texts: { es: texts('ganaste es'), en: texts('you won en') },
  };
}

function memSql(seed: Array<{ phone: string; code?: string | null; slot: number; at: number }> = []): PromoSql & {
  size(): number;
} {
  const rows = new Map<string, { code: string | null; slot: number; at: number }>();
  const LEGACY = 'NOVENA24';
  const codeOf = (code: string | null | undefined) => code ?? LEGACY;
  for (const r of seed) rows.set(r.phone, { code: r.code ?? null, slot: r.slot, at: r.at });
  return {
    size: () => rows.size,
    exec(query: string, ...params: unknown[]): { toArray(): unknown[] } {
      if (query.startsWith('SELECT slot, code FROM promo WHERE phone = ? AND COALESCE')) {
        const row = rows.get(String(params[0]));
        const match = row && codeOf(row.code) === String(params[2]);
        return { toArray: () => (match && row ? [{ slot: row.slot, code: row.code }] : []) };
      }
      if (query.startsWith('SELECT slot, code FROM promo WHERE phone = ? LIMIT 1')) {
        const row = rows.get(String(params[0]));
        return { toArray: () => (row ? [{ slot: row.slot, code: row.code }] : []) };
      }
      if (query.startsWith('SELECT COUNT(*)')) {
        const code = String(params[1]);
        let n = 0;
        for (const row of rows.values()) if (codeOf(row.code) === code) n += 1;
        return { toArray: () => [{ n }] };
      }
      if (query.startsWith('INSERT INTO promo')) {
        const phone = String(params[0]);
        if (rows.has(phone)) throw new Error('UNIQUE constraint failed: promo.phone');
        rows.set(phone, { code: String(params[1]), slot: Number(params[2]), at: Number(params[3]) });
        return { toArray: () => [] };
      }
      throw new Error('unexpected query ' + query);
    },
  };
}

describe('PROMO_CATALOGUE validation', () => {
  it('holds only the production NOVENA24 gift: no test codes remain', () => {
    expect(PROMO_CATALOGUE.map((d) => d.code)).toEqual(['NOVENA24']);
  });

  it('keeps unique codes with no code contained in another', () => {
    const codes = PROMO_CATALOGUE.map((d) => d.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const a of codes) {
      for (const b of codes) {
        if (a !== b) expect(a.includes(b)).toBe(false);
      }
    }
  });

  it('closes after opening, with a known slots count on slots entries', () => {
    for (const def of PROMO_CATALOGUE) {
      expect(def.endMs).toBeGreaterThan(def.openMs);
      if (def.kind === 'slots') {
        expect(def.slotsN).toBeGreaterThan(0);
      }
    }
  });

  it('answers every outcome in Spanish and English with non-empty texts', () => {
    for (const def of PROMO_CATALOGUE) {
      for (const lang of ['es', 'en'] as const) {
        const texts = def.texts[lang];
        const main = typeof texts.main === 'function' ? texts.main(1) : texts.main;
        for (const text of [main, texts.already, texts.full, texts.retry, texts.early, texts.ended]) {
          expect(typeof text).toBe('string');
          expect(text.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('links only over https', () => {
    const urls: string[] = [];
    for (const def of PROMO_CATALOGUE) {
      for (const lang of ['es', 'en'] as const) {
        const texts = def.texts[lang];
        const all = [
          typeof texts.main === 'function' ? texts.main(1) : texts.main,
          texts.already,
          texts.full,
          texts.retry,
          texts.early,
          texts.ended,
        ].join('\n');
        for (const m of all.matchAll(/https?:\/\/\S+/g)) urls.push(m[0]);
      }
    }
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(url.startsWith('https://')).toBe(true);
  });
});

describe('NOVENA24 gift', () => {
  const def = PROMO_CATALOGUE.find((d) => d.code === 'NOVENA24')!;

  it('is a gift open from 24 Dec 2026 00:00 to 31 Jan 2027 23:59 Bogota', () => {
    expect(def.kind).toBe('gift');
    expect(def.openMs).toBe(PROMO_OPEN_MS);
    expect(def.endMs).toBe(PROMO_END_MS);
    expect(promoWindow(def, PROMO_OPEN_MS - 1)).toBe('early');
    expect(promoWindow(def, PROMO_OPEN_MS)).toBe('open');
    expect(promoWindow(def, PROMO_END_MS - 1)).toBe('open');
    expect(promoWindow(def, PROMO_END_MS)).toBe('ended');
    expect(promoDates(def)).toEqual({ from: '2026-12-24', to: '2027-01-31' });
  });

  it('thanks for the Novena with the guide link, in English noting it is in Spanish', () => {
    expect(promoMainText(def, 'es')).toContain(GUIDE_LINK.es);
    expect(promoMainText(def, 'es')).toContain('Novena');
    expect(promoMainText(def, 'en')).toContain(GUIDE_LINK.en);
    expect(promoMainText(def, 'en')).toMatch(/guide is in Spanish/i);
  });

  it('links the /novena/ page in the language of the reader with the Novena UTM, never the direct PDF', () => {
    for (const lang of ['es', 'en'] as const) {
      const url = new URL(GUIDE_LINK[lang]);
      expect(url.pathname).toBe(lang === 'es' ? '/es/novena/' : '/novena/');
      expect(url.searchParams.get('utm_source')).toBe('whatsapp');
      expect(url.searchParams.get('utm_medium')).toBe('chat');
      expect(url.searchParams.get('utm_campaign')).toBe('novena-guia');
      const texts = def.texts[lang];
      const all = [
        typeof texts.main === 'function' ? texts.main(1) : texts.main,
        texts.already,
        texts.full,
      ].join('\n');
      expect(all).toContain(GUIDE_LINK[lang]);
      expect(all).not.toContain(GUIDE_PDF_LINK);
    }
  });

  it('never mentions audits, slots or winners in any text', () => {
    const forbidden = /auditor[ií]a|audit|slot|cupo|ganador|winner|ganaste/i;
    for (const lang of ['es', 'en'] as const) {
      const texts = def.texts[lang];
      const all = [
        typeof texts.main === 'function' ? texts.main(1) : texts.main,
        texts.already,
        texts.full,
        texts.retry,
        texts.early,
        texts.ended,
      ];
      for (const text of all) expect(text).not.toMatch(forbidden);
    }
  });
});

describe('findPromo', () => {
  it('matches a code uppercased with spaces removed', () => {
    for (const text of ['NOVENA24', 'novena24', 'novena 24', '  Novena24, quiero participar', 'hola, traigo el código NOVENA24 🎉']) {
      expect(findPromo(text)?.code).toBe('NOVENA24');
      expect(isPromoClaim(text)).toBe(true);
    }
  });

  it('does not match near misses', () => {
    for (const text of ['', 'novena', 'NOVENA25', 'novena 25', 'hola']) {
      expect(findPromo(text)).toBeNull();
      expect(isPromoClaim(text)).toBe(false);
    }
  });
});

describe('claimSlot', () => {
  it('hands out slots 1 and 2, then answers full', () => {
    const sql = memSql();
    expect(claimSlot(sql, '573001112222', 'TESTSLOTS', 1, 2)).toEqual({ slot: 1, already: false });
    expect(claimSlot(sql, '573003334444', 'TESTSLOTS', 2, 2)).toEqual({ slot: 2, already: false });
    expect(claimSlot(sql, '573007778888', 'TESTSLOTS', 3, 2)).toEqual({ full: true });
    expect(sql.size()).toBe(2);
  });

  it('keeps the same slot when the same phone claims twice', () => {
    const sql = memSql();
    expect(claimSlot(sql, '573001112222', 'TESTSLOTS', 1, 2)).toEqual({ slot: 1, already: false });
    expect(claimSlot(sql, '573001112222', 'TESTSLOTS', 2, 2)).toEqual({ slot: 1, already: true });
    expect(claimSlot(sql, '573003334444', 'TESTSLOTS', 3, 2)).toEqual({ slot: 2, already: false });
    expect(sql.size()).toBe(2);
  });

  it('counts claims per code', () => {
    const sql = memSql();
    claimSlot(sql, '573001112222', 'TESTSLOTS', 1, 2);
    claimSlot(sql, '573003334444', 'OTHER', 2, 2);
    expect(countClaims(sql, 'TESTSLOTS')).toBe(1);
    expect(countClaims(sql, 'OTHER')).toBe(1);
    expect(claimSlot(sql, '573005556666', 'TESTSLOTS', 3, 2)).toEqual({ slot: 2, already: false });
    expect(claimSlot(sql, '573007778888', 'OTHER', 4, 1)).toEqual({ full: true });
  });

  it('counts legacy rows without a code as NOVENA24', () => {
    const sql = memSql([{ phone: '573001112222', slot: 1, at: 1 }]);
    expect(claimGift(sql, '573009998888', 'NOVENA24', 2)).toEqual({ gift: true, already: false });
    expect(countClaims(sql, 'NOVENA24')).toBe(2);
    expect(claimSlot(sql, '573001112222', 'NOVENA24', 3, 3)).toEqual({ slot: 1, already: true });
  });
});

describe('claimGift', () => {
  it('records the first claim and resends on repeat, with no limit', () => {
    const sql = memSql();
    expect(claimGift(sql, '573001112222', 'NOVENA24', 1)).toEqual({ gift: true, already: false });
    expect(claimGift(sql, '573001112222', 'NOVENA24', 2)).toEqual({ gift: true, already: true });
    expect(claimGift(sql, '573003334444', 'NOVENA24', 3)).toEqual({ gift: true, already: false });
    expect(countClaims(sql, 'NOVENA24')).toBe(2);
  });
});

/** A REGISTRY stub with per-code promo counters, gift sets, register and notes. */
function promoEnv(defs: PromoDef[]) {
  const slots = new Map<string, number>();
  const gifts = new Set<string>();
  const notes: Array<Record<string, unknown>> = [];
  const calls: Array<Record<string, unknown>> = [];
  const fetchMock = jest.fn(async (req: Request) => {
    const body = (await req.json()) as { action?: string; phone?: string; code?: string };
    calls.push(body);
    if (body.action === 'promo') {
      const def = defs.find((d) => d.code === body.code);
      if (!def) return new Response(JSON.stringify({ ok: false }), { status: 400 });
      const key = def.code + ':' + String(body.phone);
      if (def.kind === 'gift') {
        if (gifts.has(key)) return new Response(JSON.stringify({ gift: true, already: true }), { status: 200 });
        gifts.add(key);
        return new Response(JSON.stringify({ gift: true, already: false }), { status: 200 });
      }
      const n = def.slotsN ?? 3;
      if (slots.has(key)) {
        return new Response(JSON.stringify({ slot: slots.get(key), already: true }), { status: 200 });
      }
      const taken = [...slots.keys()].filter((k) => k.startsWith(def.code + ':')).length;
      if (taken >= n) return new Response(JSON.stringify({ full: true }), { status: 200 });
      const slot = taken + 1;
      slots.set(key, slot);
      return new Response(JSON.stringify({ slot, already: false }), { status: 200 });
    }
    if (body.action === 'register') return new Response(JSON.stringify({ name: 'ana' }), { status: 200 });
    if (body.action === 'note') {
      notes.push(body);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  const points: Array<{ indexes: string[]; blobs: string[]; doubles: number[] }> = [];
  const env = {
    REGISTRY: { idFromName: (name: string) => name, get: () => ({ fetch: fetchMock }) },
    WA_FUNNEL: {
      writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void {
        points.push(point);
      },
    },
  };
  return { env, slots, gifts, notes, calls, points, fetchMock };
}

const GIFT = PROMO_CATALOGUE.find((d) => d.code === 'NOVENA24')!;
const MID_WINDOW = Date.UTC(2026, 11, 26, 15, 0, 0);

describe('resolvePromo gift', () => {
  it('sends the guide link inside the window with no note, registration or handoff', async () => {
    const { env, notes, calls, points, gifts } = promoEnv([GIFT]);
    const res = await resolvePromo(env as never, {
      phone: '573001112222',
      name: 'Ana',
      lang: 'es',
      now: MID_WINDOW,
      origin: 'direct',
      promo: GIFT,
    });
    expect(res.outcome).toBe('won');
    expect(res.text).toBe(promoMainText(GIFT, 'es'));
    expect(res.text).toContain(GUIDE_LINK.es);
    expect(res.slot).toBeUndefined();
    expect(res.name).toBeUndefined();
    expect(calls).toContainEqual(expect.objectContaining({ action: 'promo', code: 'NOVENA24' }));
    expect(calls.some((c) => c['action'] === 'register' || c['action'] === 'note')).toBe(false);
    expect(notes).toEqual([]);
    expect(gifts.size).toBe(1);
    expect(points).toEqual([
      {
        indexes: ['wa_promo_claimed'],
        blobs: ['wa_promo_claimed', 'NOVENA24', 'direct', '', '', '', '', ''],
        doubles: [1],
      },
    ]);
  });

  it('sends the link again on a repeated claim, without double-counting', async () => {
    const { env, points, gifts } = promoEnv([GIFT]);
    const args = { phone: '573001112222', name: '', lang: 'es' as const, now: MID_WINDOW, origin: 'direct', promo: GIFT };
    const first = await resolvePromo(env as never, args);
    const second = await resolvePromo(env as never, args);
    expect(first.outcome).toBe('won');
    expect(second.outcome).toBe('already');
    expect(second.text).toContain(GUIDE_LINK.es);
    expect(gifts.size).toBe(1);
    expect(points.map((p) => p.indexes[0])).toEqual(['wa_promo_claimed']);
  });

  it('answers early and ended without touching the registry', async () => {
    const { env, calls, points } = promoEnv([GIFT]);
    const early = await resolvePromo(env as never, {
      phone: '573001112222',
      name: '',
      lang: 'es',
      now: PROMO_OPEN_MS - 1,
      origin: 'direct',
      promo: GIFT,
    });
    expect(early).toMatchObject({ outcome: 'early', text: GIFT.texts.es.early });
    const ended = await resolvePromo(env as never, {
      phone: '573001112222',
      name: '',
      lang: 'en',
      now: PROMO_END_MS,
      origin: 'direct',
      promo: GIFT,
    });
    expect(ended).toMatchObject({ outcome: 'ended', text: GIFT.texts.en.ended });
    expect(calls).toHaveLength(0);
    expect(points.map((p) => p.indexes[0])).toEqual(['wa_promo_early', 'wa_promo_ended']);
    expect(points[0].blobs[1]).toBe('NOVENA24');
  });

  it('asks to retry, never full, without writing a funnel point when the registry is missing', async () => {
    const points: Array<{ indexes: string[]; blobs: string[]; doubles: number[] }> = [];
    const env = {
      WA_FUNNEL: {
        writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void {
          points.push(point);
        },
      },
    };
    const res = await resolvePromo(env as never, {
      phone: '573001112222',
      name: '',
      lang: 'es',
      now: MID_WINDOW,
      origin: 'direct',
      promo: GIFT,
    });
    expect(res).toMatchObject({ outcome: 'retry', text: GIFT.texts.es.retry });
    expect(points).toEqual([]);
  });
});

describe('resolvePromo slots', () => {
  const SLOTS = testSlotsDef();
  const OPEN = Date.UTC(2026, 5, 15, 15, 0, 0);

  it('grants a slot inside the window, registers the client and notes the operator', async () => {
    const { env, notes, calls, points } = promoEnv([SLOTS]);
    const res = await resolvePromo(env as never, {
      phone: '573001112222',
      name: 'Ana',
      lang: 'es',
      now: OPEN,
      origin: 'direct',
      promo: SLOTS,
    });
    expect(res.outcome).toBe('won');
    expect(res.slot).toBe(1);
    expect(res.text).toBe('ganaste es N.º 1/2.');
    expect(res.name).toBe('ana');
    expect(calls).toContainEqual(expect.objectContaining({ action: 'register', kind: 'handoff' }));
    const note = notes.find((n) => n['tag'] === 'TESTSLOTS');
    expect(note).toMatchObject({ name: 'ana', priority: 'normal' });
    expect(String(note?.['text'])).toContain('1/2');
    expect(points).toEqual([
      {
        indexes: ['wa_promo_claimed'],
        blobs: ['wa_promo_claimed', 'TESTSLOTS', 'direct', '', '', '', '', ''],
        doubles: [1],
      },
    ]);
  });

  it('answers already without taking another slot or double-counting', async () => {
    const { env, slots, points } = promoEnv([SLOTS]);
    const args = { phone: '573001112222', name: '', lang: 'es' as const, now: OPEN, origin: 'direct', promo: SLOTS };
    await resolvePromo(env as never, args);
    const res = await resolvePromo(env as never, args);
    expect(res).toMatchObject({ outcome: 'already', slot: 1, text: 'test already' });
    expect(slots.size).toBe(1);
    expect(points.map((p) => p.indexes[0])).toEqual(['wa_promo_claimed']);
  });

  it('answers full once the slots are taken', async () => {
    const { env, points } = promoEnv([SLOTS]);
    const mk = (phone: string) => ({ phone, name: '', lang: 'es' as const, now: OPEN, origin: 'direct', promo: SLOTS });
    await resolvePromo(env as never, mk('a'));
    await resolvePromo(env as never, mk('b'));
    const res = await resolvePromo(env as never, mk('c'));
    expect(res).toMatchObject({ outcome: 'full', text: 'test full' });
    expect(points.map((p) => p.indexes[0])).toEqual(['wa_promo_claimed', 'wa_promo_claimed', 'wa_promo_full']);
  });

  it('asks to retry, never full, without writing a funnel point when the registry is missing', async () => {
    const points: Array<{ indexes: string[]; blobs: string[]; doubles: number[] }> = [];
    const env = {
      WA_FUNNEL: {
        writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void {
          points.push(point);
        },
      },
    };
    const res = await resolvePromo(env as never, {
      phone: '573001112222',
      name: '',
      lang: 'es',
      now: OPEN,
      origin: 'direct',
      promo: SLOTS,
    });
    expect(res).toMatchObject({ outcome: 'retry', text: 'test retry' });
    expect(points).toEqual([]);
  });
});

describe('operator promo texts', () => {
  it('lists the catalogue with dates, kind and claim counts', () => {
    const sql = memSql([
      { phone: 'a', code: 'NOVENA24', slot: 0, at: 1 },
      { phone: 'b', code: 'NOVENA24', slot: 0, at: 2 },
    ]);
    expect(promoListText(PROMO_CATALOGUE, sql)).toBe(
      'NOVENA24 · 2026-12-24 → 2027-01-31 · gift · 2 reclamos'
    );
    expect(promoListText(PROMO_CATALOGUE, memSql())).toContain('0 reclamos');
  });

  it('previews the in-window text without recording a claim', () => {
    const sql = memSql();
    expect(promoPreviewText(PROMO_CATALOGUE, 'novena24', sql)).toBe(promoMainText(GIFT, 'es'));
    expect(promoPreviewText(PROMO_CATALOGUE, 'NOEXISTE', sql)).toBeNull();
    expect(countClaims(sql, 'NOVENA24')).toBe(0);
  });

  it('previews a slots win with the next free slot', () => {
    const SLOTS = testSlotsDef();
    const sql = memSql();
    expect(promoPreviewText([SLOTS], 'TESTSLOTS', sql)).toBe('ganaste es N.º 1/2.');
    claimSlot(sql, 'a', 'TESTSLOTS', 1, 2);
    expect(promoPreviewText([SLOTS], 'TESTSLOTS', sql)).toBe('ganaste es N.º 2/2.');
  });
});

describe('promo funnel events', () => {
  it('exposes the four promo events and counts them with no text and no phone', () => {
    expect([...WA_PROMO_EVENTS]).toEqual([
      'wa_promo_claimed',
      'wa_promo_full',
      'wa_promo_early',
      'wa_promo_ended',
    ]);
    const points: Array<{ indexes: string[]; blobs: string[]; doubles: number[] }> = [];
    const env = {
      WA_FUNNEL: {
        writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void {
          points.push(point);
        },
      },
    };
    recordWa(env, 'wa_promo_claimed', 'canopy', 'NOVENA24');
    recordWa(env, 'wa_promo_full', '+573001112222');
    const flat = JSON.stringify(points);
    expect(flat).not.toContain('+');
    for (const point of points) {
      expect(point.blobs).toHaveLength(8);
    }
    expect(points[1].blobs[2]).toBe('direct');
  });
});
