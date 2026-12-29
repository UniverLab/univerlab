/**
 * @jest-environment node
 */
import { TARGETS, WS_PROBE_TIMEOUT_MS, probeWebSocket, runProbes } from '../src/probes';
import type { ProbeTarget } from '../src/probes';

const NOW = '2026-06-01T12:00:00.000Z';
const T0 = Date.parse(NOW);
const TARGET: ProbeTarget = {
  id: 'remote-websocket',
  group: 'public',
  url: 'wss://remote.univerlab.org/ws/probe',
};

type Listener = (event: unknown) => void;

class FakeSocket {
  listeners = new Map<string, Listener[]>();
  accepted = false;
  closed = false;

  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  accept(): void {
    this.accepted = true;
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string, event: unknown = {}): void {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }

  tick(n: number): void {
    this.emit('message', { data: JSON.stringify({ t: 'tick', n }) });
  }

  closeWith(code: number, reason: string): void {
    this.emit('close', { code, reason });
  }
}

function wsFetch(sock: FakeSocket, onCall?: (url: string, init: unknown) => void): typeof fetch {
  return (async (url: unknown, init: unknown) => {
    onCall?.(String(url), init);
    return { webSocket: sock } as unknown as Response;
  }) as typeof fetch;
}

async function flush(times = 5): Promise<void> {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(T0);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('websocket probe registration', () => {
  it('registers the relay probe target with a 40s limit', () => {
    expect(TARGETS).toContainEqual({
      id: 'remote-websocket',
      group: 'public',
      url: 'wss://remote.univerlab.org/ws/probe',
    });
    expect(WS_PROBE_TIMEOUT_MS).toBe(40000);
  });
});

describe('probeWebSocket', () => {
  it('six ticks and a clean close give ok, 101 and the handshake latency', async () => {
    const sock = new FakeSocket();
    let seenUrl = '';
    let seenInit: unknown;
    // The handshake takes 120ms; the six ticks take 30s more.
    const fetchImpl = wsFetch(sock, (url, init) => {
      jest.setSystemTime(T0 + 120);
      seenUrl = url;
      seenInit = init;
    });
    const pending = probeWebSocket(TARGET, fetchImpl, NOW);
    await flush();
    expect(seenUrl).toBe('https://remote.univerlab.org/ws/probe');
    expect(seenInit).toEqual({ headers: { Upgrade: 'websocket' } });
    expect(sock.accepted).toBe(true);
    for (let n = 1; n <= 6; n += 1) {
      jest.setSystemTime(T0 + 120 + n * 5000);
      sock.tick(n);
    }
    sock.closeWith(1000, 'done');
    const result = await pending;
    expect(result).toEqual({
      id: 'remote-websocket',
      group: 'public',
      ok: true,
      status_code: 101,
      latency_ms: 120,
      checked_at: NOW,
    });
  });

  it('a close after two ticks reports cut after 10s', async () => {
    const sock = new FakeSocket();
    const pending = probeWebSocket(
      TARGET,
      wsFetch(sock, () => jest.setSystemTime(T0 + 80)),
      NOW
    );
    await flush();
    jest.setSystemTime(T0 + 80 + 5000);
    sock.tick(1);
    jest.setSystemTime(T0 + 80 + 10000);
    sock.tick(2);
    sock.closeWith(1000, '');
    const result = await pending;
    expect(result).toMatchObject({
      ok: false,
      status_code: 101,
      latency_ms: 80,
      error: 'cut after 10s',
    });
  });

  it('a socket error after two ticks reports cut after 10s', async () => {
    const sock = new FakeSocket();
    const pending = probeWebSocket(TARGET, wsFetch(sock), NOW);
    await flush();
    sock.tick(1);
    sock.tick(2);
    jest.setSystemTime(T0 + 10000);
    sock.emit('error', {});
    const result = await pending;
    expect(result).toMatchObject({ ok: false, status_code: 101, error: 'cut after 10s' });
  });

  it('a response without a socket reports no websocket', async () => {
    const fetchImpl = (async () => ({ status: 101 }) as Response) as typeof fetch;
    const result = await probeWebSocket(TARGET, fetchImpl, NOW);
    expect(result).toMatchObject({ ok: false, status_code: 0, error: 'no websocket' });
  });

  it('a close with code 1011 reports unexpected close 1011', async () => {
    const sock = new FakeSocket();
    const pending = probeWebSocket(TARGET, wsFetch(sock), NOW);
    await flush();
    for (let n = 1; n <= 6; n += 1) sock.tick(n);
    sock.closeWith(1011, '');
    const result = await pending;
    expect(result).toMatchObject({ ok: false, status_code: 101, error: 'unexpected close 1011' });
  });

  it('silence for 40s reports timeout and closes the socket', async () => {
    const sock = new FakeSocket();
    const pending = probeWebSocket(TARGET, wsFetch(sock), NOW);
    await flush();
    await jest.advanceTimersByTimeAsync(WS_PROBE_TIMEOUT_MS);
    const result = await pending;
    expect(result).toMatchObject({ ok: false, status_code: 101, error: 'timeout' });
    expect(sock.closed).toBe(true);
  });

  it('an out-of-order tick reports error on the clean close', async () => {
    const sock = new FakeSocket();
    const pending = probeWebSocket(TARGET, wsFetch(sock), NOW);
    await flush();
    sock.tick(1);
    sock.tick(2);
    sock.tick(2);
    for (let n = 3; n <= 6; n += 1) sock.tick(n);
    sock.closeWith(1000, 'done');
    const result = await pending;
    expect(result).toMatchObject({ ok: false, status_code: 101, error: 'error' });
  });

  it('a handshake throw reports error with status 0', async () => {
    const fetchImpl = (async () => {
      throw new Error('down');
    }) as typeof fetch;
    const result = await probeWebSocket(TARGET, fetchImpl, NOW);
    expect(result).toMatchObject({ ok: false, status_code: 0, error: 'error' });
  });
});

describe('runProbes with the websocket target', () => {
  it('a cut websocket alone makes the run degraded and leaves http targets ok', async () => {
    const sock = new FakeSocket();
    const fetchImpl = (async (url: unknown) => {
      if (String(url).includes('/ws/probe')) return { webSocket: sock } as unknown as Response;
      return new Response('ok', { status: 200 });
    }) as typeof fetch;
    const running = runProbes({}, fetchImpl, NOW);
    await flush();
    sock.tick(1);
    sock.tick(2);
    jest.setSystemTime(T0 + 10000);
    sock.closeWith(1006, '');
    const { results, overall } = await running;
    expect(results).toHaveLength(9);
    const wsResult = results.find((r) => r.id === 'remote-websocket');
    expect(wsResult).toMatchObject({ ok: false, error: 'cut after 10s' });
    for (const r of results) {
      if (r.id !== 'remote-websocket') expect(r.ok).toBe(true);
    }
    expect(overall).toBe('degraded');
  });
});
