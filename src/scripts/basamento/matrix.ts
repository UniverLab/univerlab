/** Sorting of the measured matrix on the Basamento page. The rows are rendered in
 *  the order of the file; this script only reorders them, and the order rules
 *  live in src/lib/basamento-matrix.ts. The winner and tie marks come from the file. */
import { nextSort, sortMatrix, type MatrixRow, type SortDir, type SortKey } from '../../lib/basamento-matrix';

export function startBasamentoMatrix(root: HTMLElement): void {
  const rows = JSON.parse(root.dataset.rows || '[]') as MatrixRow[];
  const tbody = root.querySelector('tbody');
  if (!tbody) return;
  const trs = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr'));
  if (trs.length !== rows.length) return;

  const rowEl = new Map<MatrixRow, HTMLTableRowElement>(rows.map((r, i) => [r, trs[i]]));
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-sort]'));
  let current: { key: SortKey; dir: SortDir } | null = null;

  const apply = (key: SortKey, dir: SortDir): void => {
    for (const r of sortMatrix(rows, key, dir)) {
      const el = rowEl.get(r);
      if (el) tbody.appendChild(el);
    }
    for (const btn of buttons) {
      const th = btn.closest('th');
      const state = btn.dataset.sort === key ? (dir === 'asc' ? 'ascending' : 'descending') : 'none';
      th?.setAttribute('aria-sort', state);
    }
  };

  for (const btn of buttons) {
    btn.addEventListener('click', () => {
      current = nextSort(current, btn.dataset.sort as SortKey);
      apply(current.key, current.dir);
    });
  }
}
