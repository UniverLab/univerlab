/**
 * The free-first-call booking section of the Workbench page (#first-call /
 * #primera-llamada). The service is not deployed, so by default the section
 * offers WhatsApp and the lab email as its primary path; the form that lists
 * the free slots and books one only renders when the build sets
 * PUBLIC_BOOKING_LIVE=true.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  bindBookForm,
  fetchSlots,
  formatBookedWhen,
  groupSlotsByDay,
  parseSigningParams,
  postBooking,
  reasonMessage,
  validateBooking,
  type BookErrors,
} from '../lib/book-client';
import { MAX_GUESTS, readGuestEmails } from '../lib/book-guests';
import { privacyEn } from '../data/legal-en';
import { privacyEs } from '../data/legal-es';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const VIEW = readFileSync(resolve(__dirname, '../views/Workbench.astro'), 'utf8');
const CARD = readFileSync(resolve(__dirname, '../views/Workbench.astro'), 'utf8');
const AUDITS = readFileSync(resolve(__dirname, '../views/WorkbenchAudits.astro'), 'utf8');
const SOLUTIONS = readFileSync(resolve(__dirname, '../views/WorkbenchSolutions.astro'), 'utf8');

const ERRORS: BookErrors = {
  slotTaken: 'taken',
  limit: 'limit',
  verification: 'check',
  unavailable: 'down',
  invalid: 'bad',
};

describe('workbench-book section', () => {
  it('the Workbench page carries the booking form in its own anchored section', () => {
    expect(VIEW).toContain("id={lang === 'es' ? 'primera-llamada' : 'first-call'}");
    expect(VIEW).toContain('<section class="book"');
    expect(VIEW).toContain('<BaseLayout');
    expect(VIEW).toContain('<Watermark kind="blueprint" />');
    expect(VIEW).toContain('bindBookForm(document)');
    expect(VIEW).toContain("import { bindBookForm } from '../lib/book-client'");
  });
});

describe('workbench-book copy', () => {
  it('both languages carry the same book keys', () => {
    expect(Object.keys(en.book).sort()).toEqual(Object.keys(es.book).sort());
    expect(Object.keys(en.book.form).sort()).toEqual(Object.keys(es.book.form).sort());
    expect(Object.keys(en.book.errors).sort()).toEqual(Object.keys(es.book.errors).sort());
    expect(Object.keys(en.book.success).sort()).toEqual(Object.keys(es.book.success).sort());
  });

  it('no law is named on the booking page', () => {
    for (const json of [JSON.stringify(en.book), JSON.stringify(es.book)]) {
      expect(json).not.toMatch(/Ley \d/);
      expect(json).not.toMatch(/1[0-9]{3} de 20\d\d/);
    }
  });

  it('Spanish spells out inteligencia artificial in the free-call text', () => {
    const json = JSON.stringify(es.book);
    expect(es.book.intro).not.toContain('Esta primera conversación nos permite entender tu situación y determinar si podemos ayudarte.');
    expect(es.book.intro).toContain('solo agenda la primera llamada gratis');
    expect(en.book.intro).toContain('only books the free first call');
    expect(json).toContain('inteligencia artificial');
    expect(json).not.toMatch(/\bbanco\b(?!\s+de\s+trabajo)/i);
    expect(json).not.toMatch(/\bIA\b/);
  });

  it('the booking copy speaks in the first person singular', () => {
    expect(es.book.intro).toContain('contarme qué necesitas');
    expect(es.book.intro).toContain('puedo ayudarte');
    expect(en.book.intro).toContain('tell me what you need');
    expect(en.book.intro).toContain('whether I can help');
    expect(es.book.fallbackText).toBe('Escríbeme y yo agendo tu llamada gratis:');
    expect(en.book.fallbackText).toBe('Write to me and I book your free call:');
    expect(es.book.success.invite).toContain('Te envío');
    expect(en.book.success.invite).toContain('I sent');
    for (const dict of [en.book, es.book]) {
      const words = JSON.stringify(dict).toLowerCase().split(/[^\p{L}]+/u);
      for (const pronoun of ['we', 'us', 'our', 'ours']) {
        expect(words).not.toContain(pronoun);
      }
    }
  });

  it('the booking copy uses the free-call wording', () => {
    expect(es.book.label).toBe('LA CONVERSACIÓN GRATIS');
    expect(es.book.h1).toBe('Empieza por una conversación gratis.');
    expect(es.book.form.submit).toBe('Agenda tu conversación gratis');
    expect(en.book.label).toBe('THE FREE CALL');
    expect(en.book.h1).toBe('Start with a free call.');
    expect(en.book.form.submit).toBe('Book your free call');
  });

  it('the form only books the free call', () => {
    expect(en.book.intro).toContain('only books the free first call');
    expect(es.book.intro).toContain('solo agenda la primera llamada gratis');
  });

  it('both languages carry the kickoff-session copy with its 45-minute session', () => {
    expect(en.book.signingTitle).toBe('Book your kickoff session.');
    expect(es.book.signingTitle).toBe('Agenda tu sesión de contexto.');
    for (const b of [en.book, es.book]) {
      expect(b.signingIntro).toContain('45');
      expect(b.signingSuccessWhen).toContain('45');
      expect(b.signingSuccessWhen).toContain('{date}');
      expect(b.signingGuestsLabel.length).toBeGreaterThan(0);
      expect(b.signingGuestsError.length).toBeGreaterThan(0);
    }
    expect(en.book.signingIntro).toContain('kickoff session');
    expect(es.book.signingIntro).toContain('sesión de contexto');
    expect(en.book.signingGuestsError).not.toBe(es.book.signingGuestsError);
  });
});

describe('workbench-book view', () => {
  /** The markup one branch renders, sliced at the `)}` that closes it. */
  const branch = (marker: string): string => {
    const start = VIEW.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    const end = VIEW.indexOf('\n      )}', start);
    expect(end).toBeGreaterThan(start);
    return VIEW.slice(start, end);
  };

  it('the booking form is gated on a deploy-time flag that defaults to off', () => {
    expect(VIEW).toContain("const bookingLive = (import.meta.env.PUBLIC_BOOKING_LIVE || 'false') === 'true'");
    const off = branch('{!bookingLive && (');
    const on = branch('{bookingLive && (');
    // Exactly one form and one widget, and both live inside the on branch: a
    // copy outside the gate would render the form while the flag is off.
    expect(VIEW.match(/id="book-form"/g)).toHaveLength(1);
    expect(VIEW.match(/class="cf-turnstile"/g)).toHaveLength(1);
    for (const tag of ['id="book-form"', 'class="cf-turnstile"', 'id="book-i18n"', 'bindBookForm(document)']) {
      expect(on).toContain(tag);
      expect(off).not.toContain(tag);
    }
  });

  it('with the form off, WhatsApp and email are the primary booking path', () => {
    expect(VIEW).toContain('id="book-fallback"');
    expect(VIEW).not.toContain('id="book-fallback" hidden');
    expect(VIEW).toContain('https://wa.me/573053892323');
    expect(VIEW).toContain('mailto:');
    expect(VIEW).toContain('contactEmail');
    expect(en.book.fallbackTitle).toBe('Book your free call on WhatsApp or email:');
    expect(en.book.fallbackText).toBe('Write to me and I book your free call:');
    expect(es.book.fallbackTitle).toBe('Agenda tu llamada gratis por WhatsApp o correo:');
    expect(es.book.fallbackText).toBe('Escríbeme y yo agendo tu llamada gratis:');
    expect(en.book.fallbackText).not.toContain('cannot load');
    expect(es.book.fallbackText).not.toContain('no carga');
  });

  it('with the flag on, the form and Turnstile behaviour are unchanged', () => {
    expect(VIEW).toContain('id="book-form" hidden');
    expect(VIEW).toContain('novalidate');
    expect(VIEW).toContain('cf-turnstile');
    expect(VIEW).toContain('data-sitekey={sitekey}');
    expect(VIEW).toContain('id="book-i18n"');
    expect(VIEW).toContain('bindBookForm(document)');
    expect(VIEW).toContain("import { bindBookForm } from '../lib/book-client'");
  });

  it('the booking island carries the signing-session copy', () => {
    expect(VIEW).toContain(
      'signing: { title: b.signingTitle, intro: b.signingIntro, successWhen: b.signingSuccessWhen, guestsLabel: b.signingGuestsLabel, guestsError: b.signingGuestsError }',
    );
  });

  it('the booking form carries five hidden guest inputs for the kickoff session', () => {
    expect(VIEW).toContain('id="book-guests" hidden');
    for (const n of [1, 2, 3, 4, 5]) {
      expect(VIEW).toContain(`id="book-guest-${n}"`);
    }
    expect(VIEW).toContain('id="book-guests-err"');
    expect(VIEW).toContain('{b.signingGuestsLabel}');
  });

  it('the service address and site key are build configuration with local defaults', () => {
    expect(VIEW).toContain('PUBLIC_BOOKING_API');
    expect(VIEW).toContain('PUBLIC_TURNSTILE_SITE_KEY');
    expect(VIEW).toContain('https://booking.univerlab.org');
    expect(VIEW).toContain('1x00000000000000000000AA');
    expect(VIEW).toContain('data-api={api}');
    expect(VIEW).toContain('data-lang={lang}');
  });

  it('labels, per-field errors, the slot choice and the announced status exist', () => {
    for (const id of ['book-name', 'book-email', 'book-note']) {
      expect(VIEW).toContain(`for="${id}"`);
      expect(VIEW).toContain(`id="${id}-err"`);
    }
    expect(VIEW).toContain('id="book-slots"');
    expect(VIEW).toContain('id="book-cal"');
    expect(VIEW).toContain('id="book-day-times"');
    expect(VIEW).not.toContain('id="book-slot-list"');
    expect(VIEW).toContain('id="book-slot-err"');
    expect(VIEW).toContain('id="book-status" role="status"');
    expect(VIEW).toContain('maxlength="500"');
    expect(VIEW).toContain('aria-invalid');
    expect(VIEW).toContain('id="book-success" hidden');
    expect(VIEW).toContain('id="book-success-when"');
    expect(VIEW).toContain('id="book-success-meet"');
    expect(VIEW).toContain('id="book-success-invite"');
  });
});

describe('workbench-book client validation', () => {
  it('rejects each invalid field and accepts a complete booking', () => {
    const good = { name: 'Ada Lovelace', email: 'ada@example.com', note: '', slot: '2026-11-20T15:00:00.000Z' };
    expect(validateBooking(good)).toEqual([]);
    expect(validateBooking({ ...good, name: 'A' })).toEqual(['name']);
    expect(validateBooking({ ...good, name: 'x'.repeat(81) })).toEqual(['name']);
    expect(validateBooking({ ...good, name: 'Ada\nLovelace' })).toEqual(['name']);
    expect(validateBooking({ ...good, email: 'not-an-email' })).toEqual(['email']);
    expect(validateBooking({ ...good, note: 'x'.repeat(501) })).toEqual(['note']);
    expect(validateBooking({ ...good, slot: '' })).toEqual(['slot']);
    expect(validateBooking({ ...good, note: 'x'.repeat(500) })).toEqual([]);
  });
});

describe('workbench-book refusal reasons', () => {
  it('maps all five service reasons to their own message', () => {
    expect(reasonMessage('slot-taken', ERRORS)).toBe('taken');
    expect(reasonMessage('limit', ERRORS)).toBe('limit');
    expect(reasonMessage('verification', ERRORS)).toBe('check');
    expect(reasonMessage('unavailable', ERRORS)).toBe('down');
    expect(reasonMessage('invalid', ERRORS)).toBe('bad');
    expect(reasonMessage('network', ERRORS)).toBe('down');
    expect(reasonMessage('bogus', ERRORS)).toBe('down');
  });
});

describe('workbench-book slots', () => {
  const SLOTS = [
    '2026-11-20T15:00:00.000Z',
    '2026-11-20T16:00:00.000Z',
    '2026-11-21T15:00:00.000Z',
  ];

  it('groups by day in the visitor time zone with Colombia time alongside', () => {
    const groups = groupSlotsByDay(SLOTS, 'America/New_York', 'en');
    expect(groups).toHaveLength(2);
    expect(groups[0].options).toHaveLength(2);
    expect(groups[1].options).toHaveLength(1);
    expect(groups[0].dayKey < groups[1].dayKey).toBe(true);
    for (const g of groups) {
      expect(g.dayLabel.length).toBeGreaterThan(0);
      for (const o of g.options) {
        expect(o.localLabel.length).toBeGreaterThan(0);
        expect(o.bogotaLabel).not.toBeNull();
      }
    }
  });

  it('names no second time zone when the visitor is in Colombia', () => {
    const groups = groupSlotsByDay(SLOTS, 'America/Bogota', 'es');
    expect(groups).toHaveLength(2);
    for (const g of groups) {
      for (const o of g.options) expect(o.bogotaLabel).toBeNull();
    }
  });

  it('drops starts that are not dates', () => {
    expect(groupSlotsByDay(['not-a-date', ...SLOTS], 'America/Bogota', 'es')).toHaveLength(2);
  });

  it('formats the booked start with Colombia time when it differs', () => {
    const when = formatBookedWhen(SLOTS[0], 'en', 'America/New_York', '{time} Colombia time');
    expect(when).toContain('Colombia time');
    const local = formatBookedWhen(SLOTS[0], 'en', 'America/Bogota', '{time} Colombia time');
    expect(local).not.toContain('Colombia time');
  });
});

describe('workbench-book signing capability', () => {
  const ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const CAP = { id: ID, token: 'booking-capability-token' };

  it('reads a signing capability from the query string', () => {
    expect(parseSigningParams(`?signing=${ID}&key=${CAP.token}`)).toEqual(CAP);
    expect(parseSigningParams('')).toBeNull();
    expect(parseSigningParams('?signing=short&key=x')).toBeNull();
    expect(parseSigningParams(`?signing=${ID}`)).toBeNull();
    expect(parseSigningParams(`?signing=${ID}&key=short`)).toBeNull();
  });

  it('sends the capability on slot reads and bookings, and never without it', async () => {
    const seen: string[] = [];
    const bodies: string[] = [];
    const stub = (async (input: unknown, init?: { body?: unknown }) => {
      seen.push(String(input));
      if (init?.body) bodies.push(String(init.body));
      return { ok: true, json: async () => ({ ok: true, slot: 's', meet: 'm', slots: [] }) };
    }) as unknown as typeof fetch;
    await fetchSlots('https://x.test', stub, CAP);
    expect(seen[0]).toBe(`https://x.test/slots?signing=${ID}&key=${CAP.token}`);
    await fetchSlots('https://x.test', stub);
    expect(seen[1]).toBe('https://x.test/slots');
    await postBooking(
      'https://x.test',
      { name: 'n', email: 'a@e.com', lang: 'en', note: '', slot: 's', turnstileToken: 't', signing: CAP },
      stub,
    );
    expect(JSON.parse(bodies[0])).toEqual(
      expect.objectContaining({ signing: CAP }),
    );
    await postBooking(
      'https://x.test',
      { name: 'n', email: 'a@e.com', lang: 'en', note: '', slot: 's', turnstileToken: 't' },
      stub,
    );
    expect(JSON.parse(bodies[1])).not.toHaveProperty('signing');
  });
});

describe('workbench-book guests', () => {
  it('reads at most five guest emails', () => {
    expect(MAX_GUESTS).toBe(5);
    expect(readGuestEmails([])).toEqual([]);
    expect(readGuestEmails(['', '  '])).toEqual([]);
    expect(readGuestEmails(['B@example.com', ' c@example.com '])).toEqual(['b@example.com', 'c@example.com']);
    expect(readGuestEmails(['a@e.com', 'b@e.com', 'c@e.com', 'd@e.com', 'f@e.com'])).toHaveLength(5);
    expect(readGuestEmails(['a@e.com', 'A@E.COM'])).toBeNull();
    expect(readGuestEmails(['not-an-email'])).toBeNull();
    expect(readGuestEmails(['a@e.com', 'b@e.com', 'c@e.com', 'd@e.com', 'f@e.com', 'g@e.com'])).toBeNull();
  });

  it('posts the guests with a signing booking and never without them', async () => {
    const bodies: string[] = [];
    const stub = (async (_input: unknown, init?: { body?: unknown }) => {
      if (init?.body) bodies.push(String(init.body));
      return { ok: true, json: async () => ({ ok: true, slot: 's', meet: 'm' }) };
    }) as unknown as typeof fetch;
    const base = { name: 'n', email: 'a@e.com', lang: 'en' as const, note: '', slot: 's', turnstileToken: 't' };
    const cap = { id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', token: 'booking-capability-token' };
    await postBooking('https://x.test', { ...base, signing: cap, guests: ['b@example.com'] }, stub);
    expect(JSON.parse(bodies[0])).toEqual(expect.objectContaining({ guests: ['b@example.com'] }));
    await postBooking('https://x.test', { ...base, signing: cap }, stub);
    expect(JSON.parse(bodies[1])).not.toHaveProperty('guests');
  });
});

describe('workbench-book service calls', () => {
  const jsonRes = (payload: unknown, ok = true): Response =>
    ({ ok, json: async () => payload }) as Response;
  const stub = (handler: (url: string) => Response): typeof fetch =>
    (async (input: unknown) => handler(String(input))) as typeof fetch;

  it('lists slots, reports an empty list, and survives a down service', async () => {
    await expect(
      fetchSlots('https://x.test', stub(() => jsonRes({ ok: true, slots: ['a'] }))),
    ).resolves.toEqual({ ok: true, slots: ['a'] });
    await expect(
      fetchSlots('https://x.test', stub(() => jsonRes({ ok: true, slots: 'nope' }))),
    ).resolves.toEqual({ ok: false, reason: 'unavailable' });
    await expect(
      fetchSlots('https://x.test', stub(() => jsonRes({ ok: false }, false))),
    ).resolves.toEqual({ ok: false, reason: 'unavailable' });
    await expect(
      fetchSlots(
        'https://x.test',
        stub(() => {
          throw new Error('down');
        }),
      ),
    ).resolves.toEqual({ ok: false, reason: 'network' });
  });

  it('books a slot and surfaces every refusal reason', async () => {
    const book = { name: 'Ada', email: 'a@e.com', lang: 'en' as const, note: '', slot: 's', turnstileToken: 't' };
    await expect(
      postBooking('https://x.test', book, stub(() => jsonRes({ ok: true, slot: 's', meet: 'https://meet/x' }))),
    ).resolves.toEqual({ ok: true, slot: 's', meet: 'https://meet/x' });
    for (const reason of ['slot-taken', 'limit', 'verification', 'unavailable', 'invalid']) {
      await expect(
        postBooking('https://x.test', book, stub(() => jsonRes({ ok: false, reason }))),
      ).resolves.toEqual({ ok: false, reason });
    }
    await expect(
      postBooking('https://x.test', book, stub(() => jsonRes({ ok: true, slot: 's' }))),
    ).resolves.toEqual({ ok: false, reason: 'unavailable' });
    await expect(
      postBooking(
        'https://x.test',
        book,
        stub(() => {
          throw new Error('down');
        }),
      ),
    ).resolves.toEqual({ ok: false, reason: 'network' });
  });
});

describe('workbench-book form', () => {
  const flush = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };

  const skeleton = (island: string): HTMLDivElement => {
    const root = document.createElement('div');
    root.innerHTML = `
<form id="book-form" hidden data-api="https://x.test" data-lang="en" novalidate>
<p id="book-status" role="status"></p>
<fieldset id="book-slots"><legend>slots</legend><div id="book-cal"></div><div id="book-day-times"></div><p id="book-slot-err" hidden></p></fieldset>
<div><label for="book-name">n</label><input id="book-name" name="name" type="text" /><p id="book-name-err" hidden></p></div>
<div><label for="book-email">e</label><input id="book-email" name="email" type="email" /><p id="book-email-err" hidden></p></div>
<div><label for="book-note">t</label><textarea id="book-note" name="note"></textarea><p id="book-note-err" hidden></p></div>
<div class="cf-turnstile" data-sitekey="test"></div>
<button type="submit">Book</button>
</form>
<div id="book-success" hidden><h2 id="book-success-title">T</h2><p id="book-success-when"></p><p id="book-success-meet"></p><p id="book-success-invite"></p></div>
<script type="application/json" id="book-i18n">${island}</script>`;
    document.body.appendChild(root);
    return root;
  };

  const island = JSON.stringify({
    loading: en.book.loading,
    empty: en.book.empty,
    tzLine: en.book.tzLine,
    colombiaSuffix: en.book.colombiaSuffix,
    pickDay: en.book.pickDay,
    prevMonth: en.book.prevMonth,
    nextMonth: en.book.nextMonth,
    dayFull: en.book.dayFull,
    noTimes: en.book.noTimes,
    chosenDay: en.book.chosenDay,
    form: en.book.form,
    errors: en.book.errors,
    success: en.book.success,
  });

  const slotsFetch = (slots: string[]): typeof fetch =>
    (async (input: unknown) => {
      if (String(input).endsWith('/slots')) {
        return { ok: true, json: async () => ({ ok: true, slots }) } as Response;
      }
      throw new Error(`unexpected fetch ${String(input)}`);
    }) as typeof fetch;

  afterEach(() => {
    document.body.innerHTML = '';
    document.getElementById('cf-turnstile-api')?.remove();
  });

  it('renders the month calendar, then the picked day as radios, and unhides the form', async () => {
    const realFetch = globalThis.fetch;
    (globalThis as { fetch?: typeof fetch }).fetch = slotsFetch([
      '2026-11-20T15:00:00.000Z',
      '2026-11-21T15:00:00.000Z',
    ]);
    try {
      const root = skeleton(island);
      bindBookForm(root);
      await flush();
      expect(root.querySelector('.book-cal-grid')).not.toBe(null);
      expect(root.querySelectorAll('input[name="slot"]')).toHaveLength(0);
      const open = root.querySelector('.book-cal-day:not([aria-disabled="true"])') as HTMLButtonElement;
      expect(open).not.toBe(null);
      open.click();
      const radios = root.querySelectorAll('input[name="slot"]');
      expect(radios).toHaveLength(1);
      expect(root.querySelector('#book-form')?.hasAttribute('hidden')).toBe(false);
      expect(root.querySelector('#book-status')?.textContent).toBe('');
    } finally {
      (globalThis as { fetch?: typeof fetch }).fetch = realFetch;
    }
  });

  it('sends nothing until a slot is chosen and the fields are valid', async () => {
    const realFetch = globalThis.fetch;
    let booked = 0;
    (globalThis as { fetch?: typeof fetch }).fetch = (async (input: unknown) => {
      if (String(input).endsWith('/slots')) {
        return { ok: true, json: async () => ({ ok: true, slots: ['2026-11-20T15:00:00.000Z'] }) } as Response;
      }
      booked += 1;
      throw new Error('must not book');
    }) as typeof fetch;
    try {
      const root = skeleton(island);
      bindBookForm(root);
      await flush();
      const form = root.querySelector('#book-form') as HTMLFormElement;
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      await flush();
      expect(booked).toBe(0);
      expect(root.querySelector('#book-name-err')?.hasAttribute('hidden')).toBe(false);
      expect(root.querySelector('#book-email-err')?.hasAttribute('hidden')).toBe(false);
      expect(root.querySelector('#book-slot-err')?.hasAttribute('hidden')).toBe(false);
    } finally {
      (globalThis as { fetch?: typeof fetch }).fetch = realFetch;
    }
  });

  it('a taken slot reloads the list, keeps typed fields and shows its own message', async () => {
    const realFetch = globalThis.fetch;
    let bookCalls = 0;
    (globalThis as { fetch?: typeof fetch }).fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/slots')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            slots: ['2026-11-20T15:00:00.000Z', '2026-11-21T15:00:00.000Z'],
          }),
        } as Response;
      }
      bookCalls += 1;
      return {
        ok: false,
        json: async () => ({ ok: false, reason: 'slot-taken' }),
      } as Response;
    }) as typeof fetch;
    try {
      const root = skeleton(island);
      bindBookForm(root);
      await flush();
      const form = root.querySelector('#book-form') as HTMLFormElement;
      (root.querySelector('#book-name') as HTMLInputElement).value = 'Ada Lovelace';
      (root.querySelector('#book-email') as HTMLInputElement).value = 'ada@example.com';
      (root.querySelector('#book-note') as HTMLTextAreaElement).value = 'agents';
      const open = root.querySelector('.book-cal-day:not([aria-disabled="true"])') as HTMLButtonElement;
      open.click();
      (root.querySelector('input[name="slot"]') as HTMLInputElement).click();
      const token = document.createElement('input');
      token.name = 'cf-turnstile-response';
      token.value = 'tok';
      form.appendChild(token);
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      await flush();
      await flush();
      expect(bookCalls).toBe(1);
      expect(root.querySelector('#book-status')?.textContent).toBe(
        en.book.errors.slotTaken,
      );
      expect((root.querySelector('#book-name') as HTMLInputElement).value).toBe(
        'Ada Lovelace',
      );
      expect((root.querySelector('#book-email') as HTMLInputElement).value).toBe(
        'ada@example.com',
      );
      expect((root.querySelector('#book-note') as HTMLTextAreaElement).value).toBe(
        'agents',
      );
      // The calendar reloaded around the picked day: its times are back.
      expect(root.querySelectorAll('input[name="slot"]')).toHaveLength(1);
    } finally {
      (globalThis as { fetch?: typeof fetch }).fetch = realFetch;
    }
  });
});

describe('workbench-book privacy', () => {
  it('both privacy pages cover the booking form, the calendar and deletion', () => {
    const sectionOf = (d: { sections: { id: string; paras: string[] }[] }) =>
      d.sections.find((s) => s.id === 'first-call-booking');
    const enSection = sectionOf(privacyEn);
    const esSection = sectionOf(privacyEs);
    expect(enSection).toBeDefined();
    expect(esSection).toBeDefined();
    const enText = enSection!.paras.join(' ');
    const esText = esSection!.paras.join(' ');
    for (const word of ['name', 'email', 'note']) expect(enText).toContain(word);
    expect(enText).toContain('Google Calendar');
    expect(enText).toContain('Turnstile');
    expect(enText).toContain('{email}');
    expect(esText).toContain('nombre');
    expect(esText).toContain('correo');
    expect(esText).toContain('Google Calendar');
    expect(esText).toContain('Turnstile');
    expect(esText).toContain('{email}');
  });
});

describe('workbench-book entry points', () => {
  it('the Workbench, audits and solutions pages lead the free call to the booking section', () => {
    for (const view of [CARD, AUDITS, SOLUTIONS]) {
      expect(view).toContain('bookTarget(lang)');
      expect(view).toContain('{w.altCta}');
      // WhatsApp stays as the secondary way to write.
      expect(view).toContain('https://wa.me/573053892323');
      expect(view).toContain('encodeURIComponent(w.ctaMessage)');
    }
  });

  it('the close band still writes on WhatsApp', () => {
    for (const view of [CARD, AUDITS]) {
      expect(view).toContain('{w.close.cta}');
      expect(view).toContain('{w.close.phone}');
    }
    expect(en.workbench.altCta.length).toBeGreaterThan(0);
    expect(es.workbench.altCta.length).toBeGreaterThan(0);
  });
});

describe('workbench-book signing mode', () => {
  const ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const TOKEN = 'booking-capability-token';
  const SLOTS = ['2026-11-20T15:00:00.000Z', '2026-11-21T15:00:00.000Z'];

  const flush = async (): Promise<void> => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };

  const skeleton = (signingCopy: unknown): HTMLDivElement => {
    const island = JSON.stringify({
      loading: en.book.loading,
      empty: en.book.empty,
      tzLine: en.book.tzLine,
      colombiaSuffix: en.book.colombiaSuffix,
      pickDay: en.book.pickDay,
      prevMonth: en.book.prevMonth,
      nextMonth: en.book.nextMonth,
      dayFull: en.book.dayFull,
      noTimes: en.book.noTimes,
      chosenDay: en.book.chosenDay,
      form: en.book.form,
      errors: en.book.errors,
      success: en.book.success,
      signing: signingCopy,
    });
    const root = document.createElement('div');
    root.innerHTML =
      '<header class="book-hero"><h2>Start with a free call.</h2><p class="book-intro">Free intro.</p></header>' +
      '<form id="book-form" hidden data-api="https://x.test" data-lang="en" novalidate>' +
      '<p id="book-status" role="status"></p>' +
      '<fieldset id="book-slots"><legend>slots</legend><div id="book-cal"></div><div id="book-day-times"></div><p id="book-slot-err" hidden></p></fieldset>' +
      '<div><label for="book-name">n</label><input id="book-name" name="name" type="text" /><p id="book-name-err" hidden></p></div>' +
      '<div><label for="book-email">e</label><input id="book-email" name="email" type="email" /><p id="book-email-err" hidden></p></div>' +
      '<div><label for="book-note">t</label><textarea id="book-note" name="note"></textarea><p id="book-note-err" hidden></p></div>' +
      '<div class="cf-turnstile" data-sitekey="test"></div>' +
      '<button type="submit">Book</button>' +
      '</form>' +
      '<div id="book-success" hidden><h2 id="book-success-title">T</h2><p id="book-success-when"></p><p id="book-success-meet"></p><p id="book-success-invite"></p></div>' +
      `<script type="application/json" id="book-i18n">${island}</script>`;
    document.body.appendChild(root);
    return root;
  };

  const stubFetch = (validate: { ok: boolean; body: unknown }): typeof fetch =>
    (async (input: unknown) => {
      const url = String(input);
      if (url.includes('/slots')) {
        expect(url).toContain(`signing=${ID}`);
        expect(url).toContain(`key=${TOKEN}`);
        return { ok: true, json: async () => ({ ok: true, slots: SLOTS }) };
      }
      if (url.startsWith('/api/sign-booking')) {
        expect(url).toContain(`id=${ID}`);
        expect(url).toContain(`token=${TOKEN}`);
        return { ok: validate.ok, json: async () => validate.body };
      }
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch;

  beforeEach(() => {
    window.history.replaceState({}, '', `/workbench?signing=${ID}&key=${TOKEN}`);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    document.getElementById('cf-turnstile-api')?.remove();
    window.history.replaceState({}, '', '/workbench');
  });

  it('prefills and locks the signer identity and swaps the signing copy', async () => {
    const realFetch = globalThis.fetch;
    (globalThis as { fetch?: typeof fetch }).fetch = stubFetch({
      ok: true,
      body: { ok: true, signerName: 'María López', signerEmail: 'maria@example.com', lang: 'en', title: 'Doc' },
    });
    try {
      const root = skeleton({ title: 'Book your signing session.', intro: 'Signing intro.', successWhen: 'When {date}.' });
      bindBookForm(root);
      await flush();
      await flush();
      const name = root.querySelector('#book-name') as HTMLInputElement;
      const email = root.querySelector('#book-email') as HTMLInputElement;
      expect(name.value).toBe('María López');
      expect(email.value).toBe('maria@example.com');
      expect(name.disabled).toBe(true);
      expect(email.disabled).toBe(true);
      expect(root.querySelector('.book-hero h2')?.textContent).toBe('Book your signing session.');
      expect(root.querySelector('.book-hero .book-intro')?.textContent).toBe('Signing intro.');
      // The capability-gated slots loaded: the calendar is painted.
      expect(root.querySelector('.book-cal-grid')).not.toBe(null);
      expect(root.querySelector('#book-form')?.hasAttribute('hidden')).toBe(false);
    } finally {
      (globalThis as { fetch?: typeof fetch }).fetch = realFetch;
    }
  });

  it('a dead signing link shows the invalid message and loads no slots', async () => {
    const realFetch = globalThis.fetch;
    let slotsHit = 0;
    (globalThis as { fetch?: typeof fetch }).fetch = (async (input: unknown) => {
      const url = String(input);
      if (url.startsWith('/api/sign-booking')) {
        return { ok: false, json: async () => ({ ok: false, error: 'signed' }) };
      }
      if (url.includes('/slots')) slotsHit += 1;
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch;
    try {
      const root = skeleton({ title: 'T', intro: 'I', successWhen: 'W {date}.' });
      bindBookForm(root);
      await flush();
      await flush();
      expect(root.querySelector('#book-status')?.textContent).toBe(en.book.errors.invalid);
      expect(slotsHit).toBe(0);
      expect(root.querySelector('#book-form')?.hasAttribute('hidden')).toBe(true);
      expect(root.querySelector('.book-cal-grid')).toBe(null);
    } finally {
      (globalThis as { fetch?: typeof fetch }).fetch = realFetch;
    }
  });
});
