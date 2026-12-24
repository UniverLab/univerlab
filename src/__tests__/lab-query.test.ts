import { hasLabQuery, letterOrder, matchesQuery, NO_LAB_QUERY, parseLabQuery } from '../lib/lab-query';
import type { Entry } from '../lib/lab-feed';

const at = (id: string, date: string, type: string, topic = 'canopy', roadmap: string | null = null): Entry => ({
  id,
  date,
  title: id,
  body: `${id} body.`,
  type,
  topic,
  link: null,
  roadmap_id: roadmap,
});

const rows: Entry[] = [
  at('tex-launch', '2026-12-08T10:00:00.000Z', 'launch', 'letria'),
  at('canopy-update', '2026-12-17T10:00:00.000Z', 'update', 'canopy'),
  at('canopy-note', '2026-12-10T10:00:00.000Z', 'note', 'canopy', 'rm-1'),
];

describe('parseLabQuery', () => {
  it('reads the four parameters and nothing else', () => {
    expect(parseLabQuery('?topic=Canopy&type=LAUNCH&roadmap=rm-1&entry=e1&x=1')).toEqual({
      topic: 'Canopy',
      type: 'launch',
      roadmap: 'rm-1',
      entry: 'e1',
    });
  });

  it('reads an empty address as no query', () => {
    expect(parseLabQuery('')).toEqual(NO_LAB_QUERY);
    expect(hasLabQuery(parseLabQuery('?topic='))).toBe(false);
    expect(hasLabQuery(parseLabQuery('?entry=x'))).toBe(true);
  });
});

describe('matchesQuery', () => {
  it('applies the filters together when several come', () => {
    const q = parseLabQuery('?topic=canopy&roadmap=rm-1');
    expect(rows.filter((e) => matchesQuery(e, q)).map((e) => e.id)).toEqual(['canopy-note']);
  });

  it('treats topic all as no filter', () => {
    expect(rows.filter((e) => matchesQuery(e, parseLabQuery('?topic=all')))).toHaveLength(3);
  });
});

describe('letterOrder', () => {
  it('leads with the newest announcement of any type and no entry', () => {
    const out = letterOrder(rows, NO_LAB_QUERY);
    expect(out.entries.map((e) => e.id)).toEqual(['canopy-update', 'canopy-note', 'tex-launch']);
    expect(out.fromLetter).toBe(false);
  });

  it('puts the entry first and says so when it is not the newest of all', () => {
    const out = letterOrder(rows, parseLabQuery('?entry=tex-launch'));
    expect(out.entries[0].id).toBe('tex-launch');
    expect(out.fromLetter).toBe(true);
    expect(out.entries.map((e) => e.id)).toEqual(['tex-launch', 'canopy-update', 'canopy-note']);
  });

  it('does not call the newest announcement a letter', () => {
    const out = letterOrder(rows, parseLabQuery('?entry=canopy-update'));
    expect(out.entries[0].id).toBe('canopy-update');
    expect(out.fromLetter).toBe(false);
  });

  it('applies the filters before the entry, and ignores an entry they exclude', () => {
    const excluded = letterOrder(rows, parseLabQuery('?topic=letria&entry=canopy-update'));
    expect(excluded.entries.map((e) => e.id)).toEqual(['tex-launch']);
    expect(excluded.fromLetter).toBe(false);
  });

  it('ignores an unknown id and keeps the usual order', () => {
    const out = letterOrder(rows, parseLabQuery('?entry=nope'));
    expect(out.entries.map((e) => e.id)).toEqual(['canopy-update', 'canopy-note', 'tex-launch']);
    expect(out.fromLetter).toBe(false);
  });

  it('keeps the entry first even when it is the newest of the filtered set', () => {
    const out = letterOrder(rows, parseLabQuery('?topic=letria&entry=tex-launch'));
    expect(out.fromLetter).toBe(true);
  });
});
