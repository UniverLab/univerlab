/** @jest-environment node */
/**
 * The cookieless WhatsApp funnel writer: origin parsing from the chat-bubble
 * prefill in either language, and one aggregate data point per booking
 * stage — event, stage and origin only, never message text or phone numbers.
 */

import {
  cleanOrigin,
  parseOrigin,
  recordWa,
  stageFor,
  WA_BOOKING_STAGES,
  WA_DIRECT,
  WA_FUNNEL_EVENTS,
  type WaFunnelEnv,
  type WaFunnelEvent,
} from '../src/funnel';

interface Point {
  indexes: string[];
  blobs: string[];
  doubles: number[];
}

function stubEnv(): WaFunnelEnv & { points: Point[] } {
  const points: Point[] = [];
  return {
    points,
    WA_FUNNEL: {
      writeDataPoint(point: Point): void {
        points.push(point);
      },
    },
  };
}

describe('parseOrigin', () => {
  it('strips the English bubble prefix and keeps the page code', () => {
    expect(parseOrigin('Hi, I come from the page canopy')).toBe('canopy');
  });

  it('strips the Spanish bubble prefix and keeps slugs with slashes', () => {
    expect(parseOrigin('Hola, vengo de la página letria/docs')).toBe('letria/docs');
  });

  it('keeps campaign codes and contract reminders', () => {
    expect(parseOrigin('Hi, I come from the page launch-2026')).toBe('launch-2026');
    expect(parseOrigin('Hola, vengo de la página recordatorio contrato')).toBe('recordatorio contrato');
  });

  it('lowercases the code', () => {
    expect(parseOrigin('Hi, I come from the page Canopy')).toBe('canopy');
  });

  it('counts every chat without a parseable code as direct', () => {
    for (const text of [
      '',
      '   ',
      null,
      undefined,
      'Hello!',
      'Hola, ¿cómo estás?',
      'Hi, I come from the page',
      'Hi, I come from the page   ',
      '!!!',
      '---',
      'Hi, I come from the page <script>alert(1)</script>',
      `Hi, I come from the page ${'a'.repeat(65)}`,
      'call me at +34600111222',
    ]) {
      expect(parseOrigin(text)).toBe(WA_DIRECT);
    }
  });

  it('keeps the longest codes the shape allows', () => {
    expect(parseOrigin(`Hi, I come from the page ${'a'.repeat(64)}`)).toBe('a'.repeat(64));
  });

  it('never keeps typed or pasted words without the prefill prefix', () => {
    // Without the bubble prefix there is no link code, only message text —
    // keeping it would store message content in the aggregate dataset.
    for (const text of [
      'hola',
      'canopy',
      'launch-2026',
      'letria/docs',
      'hola quiero una cita',
      'buenos dias',
      'quiero agendar una llamada',
      'Hello Banco de trabajo, I have a doubt about a contract reminder',
    ]) {
      expect(parseOrigin(text)).toBe(WA_DIRECT);
    }
  });
});

describe('stageFor', () => {
  it('names each booking event after its own stage', () => {
    expect(stageFor('wa_first_contact')).toBe('first_contact');
    expect(stageFor('wa_booking_confirmed')).toBe('booking_confirmed');
    expect(stageFor('wa_handoff')).toBe('handoff');
  });
});

describe('recordWa', () => {
  it('writes exactly one point per booking stage, in order', () => {
    const env = stubEnv();
    const stages: WaFunnelEvent[] = [
      'wa_first_contact',
      'wa_reason_classified',
      'wa_booking_started',
      'wa_slot_held',
      'wa_payment_verified',
      'wa_booking_confirmed',
    ];
    expect(stages).toEqual(WA_BOOKING_STAGES.map((s) => `wa_${s}`));
    for (const event of stages) recordWa(env, event, 'canopy');
    expect(env.points).toHaveLength(6);
    for (let i = 0; i < stages.length; i += 1) {
      expect(env.points[i]).toEqual({
        indexes: [stages[i]],
        blobs: [stages[i], WA_BOOKING_STAGES[i], 'canopy', '', '', '', '', ''],
        doubles: [1],
      });
    }
  });

  it('carries the handoff phase or route in blob2, never a booking stage', () => {
    const env = stubEnv();
    recordWa(env, 'wa_handoff', 'canopy', 'held');
    recordWa(env, 'wa_handoff', 'direct', 'intake');
    expect(env.points).toEqual([
      {
        indexes: ['wa_handoff'],
        blobs: ['wa_handoff', 'held', 'canopy', '', '', '', '', ''],
        doubles: [1],
      },
      {
        indexes: ['wa_handoff'],
        blobs: ['wa_handoff', 'intake', 'direct', '', '', '', '', ''],
        doubles: [1],
      },
    ]);
  });

  it('carries no message text and no phone number', () => {
    const env = stubEnv();
    recordWa(env, 'wa_first_contact', 'canopy');
    const flat = JSON.stringify(env.points);
    expect(flat).not.toContain('+');
    for (const point of env.points) {
      expect(point.blobs).toHaveLength(8);
      expect(point.blobs.slice(3)).toEqual(['', '', '', '', '']);
    }
  });

  it('keeps a stored origin honest and degrades without the binding', () => {
    const env = stubEnv();
    recordWa(env, 'wa_first_contact', 'Canopy!!');
    expect(env.points[0].blobs[2]).toBe(WA_DIRECT);
    expect(cleanOrigin('  Home ')).toBe('home');
    expect(cleanOrigin('no！！')).toBe(WA_DIRECT);
    const bare: WaFunnelEnv = {};
    expect(() => recordWa(bare, 'wa_first_contact', 'canopy')).not.toThrow();
    const broken: WaFunnelEnv = {
      WA_FUNNEL: {
        writeDataPoint(): void {
          throw new Error('dataset down');
        },
      },
    };
    expect(() => recordWa(broken, 'wa_first_contact', 'canopy')).not.toThrow();
  });

  it('exposes the seven funnel events the control room reads', () => {
    expect([...WA_FUNNEL_EVENTS]).toEqual([
      'wa_first_contact',
      'wa_reason_classified',
      'wa_booking_started',
      'wa_slot_held',
      'wa_payment_verified',
      'wa_booking_confirmed',
      'wa_handoff',
    ]);
  });
});
