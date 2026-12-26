/**
 * The matrix table, tested on its own fixture. The published file is never
 * used here: it ships empty, and the build validates it on import.
 */
import { defaultDir, nextSort, sortMatrix, validateMatrix, type MatrixRow } from '../lib/basamento-matrix';

function row(over: Partial<MatrixRow> & { name: string }): MatrixRow & { name: string } {
  const { name, ...rest } = over;
  return {
    name,
    settings: { chunk: 'markdown', embed: 'onnx' },
    recall: 0.5,
    mrr: 0.5,
    ndcg: 0.5,
    interval: [0.4, 0.6],
    tied: false,
    p50_ms: 10,
    p95_ms: 20,
    passages: 100,
    index_bytes: 1000,
    winner: false,
    ...rest,
  };
}

const fixture = [
  row({ name: 'a', ndcg: 0.7, recall: 0.6, mrr: 0.5, p95_ms: 30 }),
  row({ name: 'b', ndcg: 0.9, recall: 0.8, mrr: 0.7, p95_ms: 10, winner: true }),
  row({ name: 'c', ndcg: 0.7, recall: 0.9, mrr: 0.4, p95_ms: 30, tied: true }),
  row({ name: 'd', ndcg: 0.7, recall: 0.9, mrr: 0.4, p95_ms: 5, tied: true }),
];
const names = (rows: { name: string }[]) => rows.map((r) => r.name);

function file(combinations: unknown[]) {
  return { json_version: 1, k: 5, questions: 40, weak: 2, invalid: 1, combinations };
}

describe('basamento matrix: sorting', () => {
  it('keeps the order of the file when nothing is sorted', () => {
    expect(names(fixture)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('defaults nDCG, recall and MRR to high first, and p95 to low first', () => {
    expect(defaultDir('ndcg')).toBe('desc');
    expect(defaultDir('recall')).toBe('desc');
    expect(defaultDir('mrr')).toBe('desc');
    expect(defaultDir('p95_ms')).toBe('asc');
    expect(names(sortMatrix(fixture, 'ndcg'))).toEqual(['b', 'a', 'c', 'd']);
    expect(names(sortMatrix(fixture, 'p95_ms'))).toEqual(['d', 'b', 'a', 'c']);
  });

  it('reverses the direction when asked and keeps equal values in file order', () => {
    expect(names(sortMatrix(fixture, 'ndcg', 'asc'))).toEqual(['a', 'c', 'd', 'b']);
    expect(names(sortMatrix(fixture, 'p95_ms', 'desc'))).toEqual(['a', 'c', 'b', 'd']);
    // a, c and d share nDCG 0.7 in the file order a, c, d.
    expect(names(sortMatrix(fixture, 'ndcg', 'desc')).slice(1)).toEqual(['a', 'c', 'd']);
  });

  it('does not change the rows it is given', () => {
    const before = names(fixture);
    sortMatrix(fixture, 'recall', 'asc');
    expect(names(fixture)).toEqual(before);
  });

  it('turns a header press into best first, then the reverse on the next press', () => {
    let state = nextSort(null, 'recall');
    expect(state).toEqual({ key: 'recall', dir: 'desc' });
    state = nextSort(state, 'recall');
    expect(state).toEqual({ key: 'recall', dir: 'asc' });
    state = nextSort(state, 'p95_ms');
    expect(state).toEqual({ key: 'p95_ms', dir: 'asc' });
  });
});

describe('basamento matrix: the shape of the file', () => {
  it('accepts an empty list', () => {
    const parsed = validateMatrix(file([]));
    expect(parsed.combinations).toEqual([]);
    expect(parsed.k).toBe(5);
  });

  it('accepts a file with exactly one winner', () => {
    const parsed = validateMatrix(file(fixture));
    expect(parsed.combinations).toHaveLength(4);
    expect(parsed.combinations.filter((r) => r.winner)).toHaveLength(1);
  });

  it('rejects a list with no winner', () => {
    expect(() => validateMatrix(file([row({ name: 'x' })]))).toThrow(/exactly one row with winner/);
  });

  it('rejects a list with two winners', () => {
    const two = [row({ name: 'x', winner: true }), row({ name: 'y', winner: true })];
    expect(() => validateMatrix(file(two))).toThrow(/found 2/);
  });

  it('rejects a missing top-level field and a non-object file', () => {
    const noK: Record<string, unknown> = { ...file([]) };
    delete noK.k;
    expect(() => validateMatrix(noK)).toThrow(/k must be/);
    expect(() => validateMatrix([])).toThrow(/the file must be an object/);
    expect(() => validateMatrix(null)).toThrow();
  });

  it('rejects rates outside 0 to 1 and an unordered interval', () => {
    expect(() => validateMatrix(file([{ ...fixture[1], ndcg: 1.4 }]))).toThrow(/ndcg/);
    expect(() => validateMatrix(file([{ ...fixture[1], interval: [0.9, 0.1] }]))).toThrow(/interval/);
  });

  it('rejects settings that are not primitives and a missing tied flag', () => {
    const noTied: Record<string, unknown> = { ...fixture[1] };
    delete noTied.tied;
    expect(() => validateMatrix(file([noTied]))).toThrow(/tied must be a boolean/);
    expect(() => validateMatrix(file([{ ...fixture[1], settings: { nested: { a: 1 } } }]))).toThrow(/settings\.nested/);
  });
});
