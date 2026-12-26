/** The search-by-meaning console of the Basamento page. Browser glue only: the
 *  projection and the ranking live in src/lib/basamento-embed.ts. Nothing typed
 *  leaves the page; the script makes no network request. */
import { DIM, embedText, l2Norm, normalizeText, rankClosest, tokenize, type Section } from '../../lib/basamento-embed';

const MAX = 280;

function idLabel(id: number): string {
  return `t:${String(id).padStart(5, '0')}`;
}

export function startBasamentoConsole(root: HTMLElement): void {
  const input = root.querySelector<HTMLTextAreaElement>('[data-input]');
  const bars = root.querySelector<HTMLElement>('[data-bars]');
  const pieces = root.querySelector<HTMLElement>('[data-pieces]');
  const hits = root.querySelector<HTMLOListElement>('[data-hits]');
  const hint = root.querySelector<HTMLElement>('[data-hint]');
  const count = root.querySelector<HTMLElement>('[data-count]');
  const norm = root.querySelector<HTMLElement>('[data-norm]');
  if (!input || !bars || !pieces || !hits || !hint || !count || !norm) return;

  const corpus = JSON.parse(root.dataset.corpus || '[]') as Section[];

  // The 64 bars exist from the start, so typing never adds or removes layout.
  const cells: HTMLElement[] = [];
  for (let i = 0; i < DIM; i++) {
    const cell = document.createElement('span');
    cell.className = 'bs-bar';
    bars.appendChild(cell);
    cells.push(cell);
  }

  const render = (): void => {
    const text = input.value.slice(0, MAX);
    count.textContent = `${text.length}/${MAX}`;
    const empty = normalizeText(text) === '';

    pieces.replaceChildren();
    hits.replaceChildren();
    hits.hidden = empty;
    hint.hidden = !empty;

    if (empty) {
      for (const cell of cells) {
        cell.style.height = '0%';
        cell.className = 'bs-bar';
      }
      norm.textContent = '—';
      return;
    }

    for (const p of tokenize(text)) {
      const chip = document.createElement('span');
      chip.className = 'bs-chip';
      chip.textContent = p.piece;
      const id = document.createElement('small');
      id.textContent = idLabel(p.id);
      chip.appendChild(id);
      pieces.appendChild(chip);
    }

    const vec = embedText(text);
    // Heights are scaled to the largest value, so the bars read at any text.
    const largest = Math.max(...Array.from(vec, Math.abs)) || 1;
    vec.forEach((v, i) => {
      cells[i].style.height = `${Math.max(2, (Math.abs(v) / largest) * 100).toFixed(1)}%`;
      cells[i].className = v >= 0 ? 'bs-bar bs-pos' : 'bs-bar bs-neg';
    });
    norm.textContent = l2Norm(vec).toFixed(3);

    for (const hit of rankClosest(text, corpus, 4)) {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${hit.id}`;
      link.textContent = hit.title;
      const score = document.createElement('span');
      score.className = 'bs-score';
      score.textContent = hit.score.toFixed(3);
      li.append(link, ' ', score);
      hits.appendChild(li);
    }
  };

  input.addEventListener('input', render);
  for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-example]')) {
    btn.addEventListener('click', () => {
      input.value = btn.textContent ?? '';
      render();
    });
  }
  render();
}
