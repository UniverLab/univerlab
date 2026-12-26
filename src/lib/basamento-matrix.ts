/** The measured matrix of Basamento combinations: the shape of `eval --matrix --json`.
 *
 *  The page computes neither the winner nor the ties: both come from the file
 *  (`winner: true`, `tied: true`). `validateMatrix` throws on any other shape, so a
 *  bad `src/data/basamento-matrix.json` fails the build instead of shipping a table.
 */

export type SortKey = 'ndcg' | 'recall' | 'mrr' | 'p95_ms';
export type SortDir = 'asc' | 'desc';
export type Settings = Record<string, string | number | boolean>;

export interface MatrixRow {
  settings: Settings;
  recall: number;
  mrr: number;
  ndcg: number;
  interval: [number, number];
  tied: boolean;
  p50_ms: number;
  p95_ms: number;
  passages: number;
  index_bytes: number;
  winner: boolean;
}

export interface MatrixFile {
  json_version: number;
  k: number;
  questions: number;
  weak: number;
  invalid: number;
  combinations: MatrixRow[];
}

export const SORT_KEYS: readonly SortKey[] = ['ndcg', 'recall', 'mrr', 'p95_ms'];

function fail(path: string, expected: string): never {
  throw new Error(`basamento-matrix.json: ${path} must be ${expected}`);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finite(v: unknown, path: string, min = 0, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
    fail(path, `a finite number between ${min} and ${max}`);
  }
  return v;
}

function integer(v: unknown, path: string, min: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min) fail(path, `an integer >= ${min}`);
  return v;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') fail(path, 'a boolean');
  return v;
}

function settings(v: unknown, path: string): Settings {
  if (!isObject(v)) fail(path, 'an object of settings');
  const out: Settings = {};
  for (const [key, value] of Object.entries(v)) {
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      fail(`${path}.${key}`, 'a string, number or boolean');
    }
    out[key] = value;
  }
  return out;
}

function row(v: unknown, path: string): MatrixRow {
  if (!isObject(v)) fail(path, 'an object');
  const interval = v.interval;
  if (!Array.isArray(interval) || interval.length !== 2) fail(`${path}.interval`, 'a pair [low, high]');
  const low = finite(interval[0], `${path}.interval[0]`);
  const high = finite(interval[1], `${path}.interval[1]`);
  if (low > high) fail(`${path}.interval`, 'ordered, low <= high');
  return {
    settings: settings(v.settings, `${path}.settings`),
    recall: finite(v.recall, `${path}.recall`, 0, 1),
    mrr: finite(v.mrr, `${path}.mrr`, 0, 1),
    ndcg: finite(v.ndcg, `${path}.ndcg`, 0, 1),
    interval: [low, high],
    tied: bool(v.tied, `${path}.tied`),
    p50_ms: finite(v.p50_ms, `${path}.p50_ms`),
    p95_ms: finite(v.p95_ms, `${path}.p95_ms`),
    passages: integer(v.passages, `${path}.passages`, 0),
    index_bytes: integer(v.index_bytes, `${path}.index_bytes`, 0),
    winner: bool(v.winner, `${path}.winner`),
  };
}

/** Checks the parsed JSON and returns it typed. Throws on any mismatch. */
export function validateMatrix(value: unknown): MatrixFile {
  if (!isObject(value)) fail('the file', 'an object');
  if (!Array.isArray(value.combinations)) fail('combinations', 'an array');
  const combinations = value.combinations.map((r, i) => row(r, `combinations[${i}]`));
  if (combinations.length > 0) {
    const winners = combinations.filter((r) => r.winner).length;
    if (winners !== 1) fail('combinations', `exactly one row with winner: true (found ${winners})`);
  }
  return {
    json_version: integer(value.json_version, 'json_version', 1),
    k: integer(value.k, 'k', 1),
    questions: integer(value.questions, 'questions', 0),
    weak: integer(value.weak, 'weak', 0),
    invalid: integer(value.invalid, 'invalid', 0),
    combinations,
  };
}

/** Best first: nDCG, recall and MRR high to low, p95 low to high. */
export function defaultDir(key: SortKey): SortDir {
  return key === 'p95_ms' ? 'asc' : 'desc';
}

/** A new array in the requested order. Equal values keep the order they had in the file, in both directions. */
export function sortMatrix<T extends MatrixRow>(rows: readonly T[], key: SortKey, dir: SortDir = defaultDir(key)): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const d = (a.row[key] - b.row[key]) * sign;
      return d !== 0 ? d : a.index - b.index;
    })
    .map(({ row }) => row);
}

/** What a header press does: a new column starts best first, the same column reverses. */
export function nextSort(current: { key: SortKey; dir: SortDir } | null, key: SortKey): { key: SortKey; dir: SortDir } {
  if (current && current.key === key) {
    return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  }
  return { key, dir: defaultDir(key) };
}
