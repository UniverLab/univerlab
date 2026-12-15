/** @jest-environment node */
/**
 * The Novena NOVENA24 promotion: code matching, the Bogota window, the
 * atomic three-slot counter and the fixed claim answers with their funnel
 * points. Nothing here may reach the model.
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

import type { PromoSql } from '../src/promo';
import {
  claimSlot,
  isPromoClaim,
  PROMO_END_MS,
  PROMO_OPEN_MS,
  PROMO_TEXT,
  promoWindow,
  resolvePromo,
} from '../src/promo';
import { WA_PROMO_EVENTS, recordWa } from '../src/funnel';

function memSql(): PromoSql & { size(): number } {
  const rows = new Map<string, { slot: number; at: number }>();
  return {
    size: () => rows.size,
    exec(query: string, ...params: unknown[]): { toArray(): unknown[] } {
      if (query.startsWith('SELECT slot FROM promo')) {
        const row = rows.get(String(params[0]));
        return { toArray: () => (row ? [{ slot: row.slot }] : []) };
      }
      if (query.startsWith('SELECT COUNT(*)')) {
        return { toArray: () => [{ n: rows.size }] };
      }
      if (query.startsWith('INSERT INTO promo')) {
        rows.set(String(params[0]), { slot: Number(params[1]), at: Number(params[2]) });
        return { toArray: () => [] };
      }
      throw new Error('unexpected query ' + query);
    },
  };
}

describe('isPromoClaim', () => {
  it('matches the code uppercased with spaces removed', () => {
    for (const text of ['NOVENA24', 'novena24', 'novena 24', '  Novena24, quiero participar', 'hola, traigo el código NOVENA24 🎉']) {
      expect(isPromoClaim(text)).toBe(true);
    }
  });

  it('does not match near misses', () => {
    for (const text of ['', 'novena', 'NOVENA25', 'novena 25', 'hola']) {
      expect(isPromoClaim(text)).toBe(false);
    }
  });
});

describe('promoWindow', () => {
  it('opens at 24 Dec 2026 00:00 and closes after 31 Jan 2027 23:59 Bogota', () => {
    expect(promoWindow(PROMO_OPEN_MS - 1)).toBe('early');
    expect(promoWindow(PROMO_OPEN_MS)).toBe('open');
    expect(promoWindow(PROMO_END_MS - 1)).toBe('open');
    expect(promoWindow(PROMO_END_MS)).toBe('ended');
  });
});

describe('claimSlot', () => {
  it('hands out slots 1, 2 and 3, then answers full', () => {
    const sql = memSql();
    expect(claimSlot(sql, '573001112222', 1)).toEqual({ slot: 1, already: false });
    expect(claimSlot(sql, '573003334444', 2)).toEqual({ slot: 2, already: false });
    expect(claimSlot(sql, '573005556666', 3)).toEqual({ slot: 3, already: false });
    expect(claimSlot(sql, '573007778888', 4)).toEqual({ full: true });
    expect(sql.size()).toBe(3);
  });

  it('keeps the same slot when the same phone claims twice', () => {
    const sql = memSql();
    expect(claimSlot(sql, '573001112222', 1)).toEqual({ slot: 1, already: false });
    expect(claimSlot(sql, '573001112222', 2)).toEqual({ slot: 1, already: true });
    expect(claimSlot(sql, '573003334444', 3)).toEqual({ slot: 2, already: false });
    expect(sql.size()).toBe(2);
  });
});

describe('PROMO_TEXT', () => {
  it('answers every outcome in Spanish and English with the slot in the win', () => {
    for (const lang of ['es', 'en'] as const) {
      const texts = PROMO_TEXT[lang];
      expect(texts.won(2)).toContain('2');
      for (const text of [texts.won(1), texts.already, texts.full, texts.early, texts.ended]) {
        expect(typeof text).toBe('string');
        expect(text.length).toBeGreaterThan(0);
      }
    }
    expect(PROMO_TEXT.es.won(1)).not.toBe(PROMO_TEXT.en.won(1));
  });
});

/** A REGISTRY stub with an in-memory promo counter, register and notes. */
function promoEnv() {
  const slots = new Map<string, number>();
  const notes: Array<Record<string, unknown>> = [];
  const calls: Array<Record<string, unknown>> = [];
  const fetchMock = jest.fn(async (req: Request) => {
    const body = (await req.json()) as { action?: string; phone?: string };
    calls.push(body);
    if (body.action === 'promo') {
      const phone = String(body.phone);
      if (slots.has(phone)) {
        return new Response(JSON.stringify({ slot: slots.get(phone), already: true }), { status: 200 });
      }
      if (slots.size >= 3) return new Response(JSON.stringify({ full: true }), { status: 200 });
      const slot = slots.size + 1;
      slots.set(phone, slot);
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
  return { env, slots, notes, calls, points, fetchMock };
}

const MID_WINDOW = Date.UTC(2026, 11, 26, 15, 0, 0);

describe('resolvePromo', () => {
  it('grants a slot inside the window, registers the client and notes the operator', async () => {
    const { env, notes, calls, points } = promoEnv();
    const res = await resolvePromo(env as never, {
      phone: '573001112222',
      name: 'Ana',
      lang: 'es',
      now: MID_WINDOW,
      origin: 'direct',
    });
    expect(res.outcome).toBe('won');
    expect(res.slot).toBe(1);
    expect(res.text).toBe(PROMO_TEXT.es.won(1));
    expect(res.name).toBe('ana');
    expect(calls).toContainEqual(expect.objectContaining({ action: 'register', kind: 'handoff' }));
    const note = notes.find((n) => n['tag'] === 'NOVENA');
    expect(note).toMatchObject({ name: 'ana', priority: 'normal' });
    expect(String(note?.['text'])).toContain('1/3');
    expect(points).toEqual([
      {
        indexes: ['wa_promo_claimed'],
        blobs: ['wa_promo_claimed', '1', 'direct', '', '', '', '', ''],
        doubles: [1],
      },
    ]);
  });

  it('answers early and ended without touching the registry', async () => {
    const { env, calls, points } = promoEnv();
    const early = await resolvePromo(env as never, {
      phone: '573001112222',
      name: '',
      lang: 'es',
      now: PROMO_OPEN_MS - 1,
      origin: 'direct',
    });
    expect(early).toMatchObject({ outcome: 'early', text: PROMO_TEXT.es.early });
    const ended = await resolvePromo(env as never, {
      phone: '573001112222',
      name: '',
      lang: 'en',
      now: PROMO_END_MS,
      origin: 'direct',
    });
    expect(ended).toMatchObject({ outcome: 'ended', text: PROMO_TEXT.en.ended });
    expect(calls).toHaveLength(0);
    expect(points.map((p) => p.indexes[0])).toEqual(['wa_promo_early', 'wa_promo_ended']);
  });

  it('answers full once the three slots are taken', async () => {
    const { env, slots, points } = promoEnv();
    slots.set('a', 1);
    slots.set('b', 2);
    slots.set('c', 3);
    const res = await resolvePromo(env as never, {
      phone: '573009998888',
      name: '',
      lang: 'es',
      now: MID_WINDOW,
      origin: 'direct',
    });
    expect(res).toMatchObject({ outcome: 'full', text: PROMO_TEXT.es.full });
    expect(points.map((p) => p.indexes[0])).toEqual(['wa_promo_full']);
  });

  it('answers already without taking another slot or double-counting', async () => {
    const { env, slots, points } = promoEnv();
    slots.set('573001112222', 2);
    const res = await resolvePromo(env as never, {
      phone: '573001112222',
      name: '',
      lang: 'es',
      now: MID_WINDOW,
      origin: 'direct',
    });
    expect(res).toMatchObject({ outcome: 'already', slot: 2, text: PROMO_TEXT.es.already });
    expect(slots.size).toBe(1);
    expect(points).toEqual([]);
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
    });
    expect(res).toMatchObject({ outcome: 'retry', text: PROMO_TEXT.es.retry });
    expect(points).toEqual([]);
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
    recordWa(env, 'wa_promo_claimed', 'canopy', '1');
    recordWa(env, 'wa_promo_full', '+573001112222');
    const flat = JSON.stringify(points);
    expect(flat).not.toContain('+');
    expect(flat).not.toContain('NOVENA24');
    for (const point of points) {
      expect(point.blobs).toHaveLength(8);
    }
    expect(points[1].blobs[2]).toBe('direct');
  });
});
