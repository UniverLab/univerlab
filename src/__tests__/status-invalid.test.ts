/**
 * loadStatus() validation branches: a bad row fails the build loudly.
 *
 * status.test.ts covers the happy path with the real data file; here the
 * data file is mocked per case so every guard clause and throw path runs.
 */
import { usd, formatCop } from '../lib/prices';

const good = (over: Record<string, unknown> = {}) => ({
  id: 'lab',
  site: '/lab/',
  version: '1.2.3',
  deployedAt: '2026-12-01',
  ...over,
});

async function loadWith(rows: unknown) {
  jest.resetModules();
  jest.doMock('../data/status.json', () => rows);
  return import('../lib/status');
}

describe('loadStatus validation', () => {
  it('rejects a non-array top level', async () => {
    const { loadStatus } = await loadWith({ id: 'lab' });
    expect(() => loadStatus()).toThrow('top-level array');
  });

  it.each([
    ['null row', null],
    ['string row', 'lab'],
    ['number row', 7],
    ['empty id', good({ id: '' })],
    ['blank id', good({ id: '   ' })],
    ['non-string id', good({ id: 7 })],
    ['non-string site', good({ site: 7 })],
    ['site without leading slash', good({ site: 'lab/' })],
    ['site without trailing slash', good({ site: '/lab' })],
    ['short version', good({ version: '1.2' })],
    ['non-string version', good({ version: 7 })],
    ['bad date shape', good({ deployedAt: '01-12-2026' })],
    ['non-string date', good({ deployedAt: 20261201 })],
    ['impossible date', good({ deployedAt: '2026-02-30' })],
  ])('rejects %s', async (_label, row) => {
    const { loadStatus } = await loadWith([row]);
    expect(() => loadStatus()).toThrow();
  });

  it('rejects a duplicate id', async () => {
    const { loadStatus } = await loadWith([good(), good({ site: '/other/' })]);
    expect(() => loadStatus()).toThrow('duplicate id');
  });

  it('sorts unsorted rows by id', async () => {
    const { loadStatus } = await loadWith([
      good({ id: 'zulu' }),
      good({ id: 'alpha', site: '/alpha/' }),
    ]);
    expect(loadStatus().map((e) => e.id)).toEqual(['alpha', 'zulu']);
  });

  it('escapes markup in row values', async () => {
    const { loadStatus, statusRowsHtml } = await loadWith([
      good({ id: 'a&b', site: '/a"b/', version: '1.2.3' }),
    ]);
    const html = statusRowsHtml(loadStatus());
    expect(html).toContain('a&amp;b');
    expect(html).toContain('/a&quot;b/');
    expect(html).not.toContain('a&b');
  });

  it('accepts PEP 440 beta spellings', async () => {
    const { loadStatus } = await loadWith([good({ version: '0.1.0b3' })]);
    expect(loadStatus()).toHaveLength(1);
  });
});

describe('prices helpers', () => {
  it('formats dollars identically in both languages', () => {
    expect(usd(45)).toBe('USD 45');
  });

  it('groups thousands per language', () => {
    expect(formatCop(550000, 'en')).toBe('550,000');
    expect(formatCop(550000, 'es')).toBe('550.000');
  });
});
