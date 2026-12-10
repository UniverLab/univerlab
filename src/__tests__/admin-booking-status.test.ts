// The admin room booking line: it asks the Pages door /api/admin-booking for
// today's morning-digest status and the last operator-note result. A sent
// digest, a failed one with its cause, a still-pending day and a failed note
// line each render from the one `bookingLine` template, and an unreachable
// door never reads as a healthy digest.
import { initAdminPage } from '../lib/admin/panel-client';
import type { AdminClientStrings } from '../lib/admin/panel-client';

const BOOKING_API = 'https://booking.univerlab.org';

function strings(): AdminClientStrings {
  return {
    visibilityPublic: 'public',
    visibilityPrivate: 'private',
    findingsLine: '{open}/{total}',
    publish: 'Publish',
    unpublish: 'Unpublish',
    refused: 'refused {reason}',
    remove: 'Remove',
    confirmRemove: 'remove {slug}?',
    signCounts: '{pending}/{signed}',
    bookingOk: 'Agenda operativa',
    bookingDown: 'Agenda caida',
    bookingLine: 'Servicio de agenda: {status}. {digest}',
    bookingDigestSent: 'Resumen enviado',
    bookingDigestPending: 'Resumen pendiente',
    bookingDigestFailed: 'Resumen fallido: {reason}',
    bookingDigestReason: {
      'operator-binding-missing': 'falta el enlace',
      unreachable: 'no responde',
      refused: 'rechazado',
      invalid: 'ilegible',
      'calendar-down': 'calendario caido',
      unknown: 'causa desconocida',
    },
    bookingNoteFailed: 'Aviso de cita fallido: {reason}',
    loadError: 'load error',
    auditsEmpty: 'empty',
    actionMissing: 'missing',
    actionNetwork: 'network',
    actionFailed: 'failed {status}',
  };
}

function mount(): HTMLElement {
  document.body.innerHTML =
    '<table><tbody id="admin-audits"></tbody></table>' +
    '<p id="admin-error" hidden></p>' +
    '<p id="admin-empty" hidden></p>' +
    '<p id="admin-sign-counts"></p>' +
    `<p id="admin-booking-status" data-booking-api="${BOOKING_API}"></p>`;
  return document.getElementById('admin-booking-status') as HTMLElement;
}

function flush(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

function bodyOf(value: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => value,
  } as unknown as Response;
}

function stubFetch(booking: () => Promise<unknown>): jest.Mock {
  const fetchMock = jest.fn().mockImplementation((url: string) => {
    if (url === '/api/admin-booking') return booking();
    if (url === '/api/admin-audits') return Promise.resolve(bodyOf({ audits: [] }));
    if (url === '/api/sign-request') return Promise.resolve(bodyOf({ requests: [] }));
    return Promise.reject(new Error(`unexpected fetch ${url}`));
  });
  (globalThis as Record<string, unknown>)['fetch'] = fetchMock;
  return fetchMock;
}

async function render(booking: () => Promise<unknown>): Promise<{ el: HTMLElement; fetchMock: jest.Mock }> {
  const el = mount();
  const fetchMock = stubFetch(booking);
  initAdminPage(strings(), { bookingApi: BOOKING_API });
  await flush();
  await flush();
  return { el, fetchMock };
}

beforeEach(() => {
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

describe('admin booking status line', () => {
  it('asks its own Pages door, never the booking host directly', async () => {
    const { fetchMock } = await render(() => Promise.resolve(bodyOf({ ok: true, digest: null, note: null })));
    expect(fetchMock).toHaveBeenCalledWith('/api/admin-booking');
    expect(fetchMock).not.toHaveBeenCalledWith(`${BOOKING_API}/health`);
  });

  it('shows the digest as sent when today went out', async () => {
    const { el } = await render(() =>
      Promise.resolve(
        bodyOf({ ok: true, digest: { state: 'sent', dateKey: '2026-12-10' }, note: null })
      )
    );
    expect(el.textContent).toBe('Servicio de agenda: Agenda operativa. Resumen enviado');
  });

  it('shows a failed digest with the cause the worker stored', async () => {
    const { el } = await render(() =>
      Promise.resolve(
        bodyOf({
          ok: true,
          digest: { state: 'failed', reason: 'operator-binding-missing' },
          note: null,
        })
      )
    );
    expect(el.textContent).toBe('Servicio de agenda: Agenda operativa. Resumen fallido: falta el enlace');
  });

  it('maps an unknown failure code to its fallback instead of hiding it', async () => {
    const { el } = await render(() =>
      Promise.resolve(bodyOf({ ok: true, digest: { state: 'failed', reason: 'mystery' }, note: null }))
    );
    expect(el.textContent).toBe('Servicio de agenda: Agenda operativa. Resumen fallido: causa desconocida');
  });

  it('shows a digest that has not gone out yet', async () => {
    const { el } = await render(() => Promise.resolve(bodyOf({ ok: true, digest: null, note: null })));
    expect(el.textContent).toBe('Servicio de agenda: Agenda operativa. Resumen pendiente');
  });

  it('adds the failed same-day note line beside the digest', async () => {
    const { el } = await render(() =>
      Promise.resolve(
        bodyOf({
          ok: true,
          digest: { state: 'sent', dateKey: '2026-12-10' },
          note: { state: 'failed', reason: 'unreachable' },
        })
      )
    );
    expect(el.textContent).toBe(
      'Servicio de agenda: Agenda operativa. Resumen enviado Aviso de cita fallido: no responde'
    );
  });

  it('falls to the down state and a pending digest when the door reports unavailable', async () => {
    const { el } = await render(() =>
      Promise.resolve(bodyOf({ ok: false, state: 'unavailable' }))
    );
    expect(el.textContent).toBe('Servicio de agenda: Agenda caida. Resumen pendiente');
  });

  it('falls to the down state when the door is unreachable', async () => {
    const { el } = await render(() => Promise.reject(new Error('down')));
    expect(el.textContent).toBe('Servicio de agenda: Agenda caida. Resumen pendiente');
  });
});
