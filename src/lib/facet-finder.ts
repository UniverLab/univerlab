import {
  filterEntries,
  readStateFromUrl,
  writeStateToUrl,
  type FinderQuery,
  type SearchEntry,
} from './facet-search';

/**
 * The capability finder: search box, facet and runtime chips, match count,
 * empty state, one-open-row details, collapsed facet groups and URL sync.
 *
 * The page renders everything open; this binding collapses it on init, so
 * without JavaScript every group shows all its content. State (search,
 * filters) is read from `?q=`, `?facet=` and `?gpu=`; a `#facet-<name>`
 * hash opens and scrolls to that group.
 */
export function bindFacetFinder(root: ParentNode | null): void {
  if (!root) return;
  const rootEl = root as HTMLElement;
  const controls = rootEl.querySelector('[data-fm-controls]');
  if (!controls) return;
  const input = controls.querySelector<HTMLInputElement>('#fm-q');
  const facetBox = controls.querySelector('[data-fm-facets]');
  const gpuBox = controls.querySelector('[data-fm-gpu]');
  const count = rootEl.querySelector('#fm-count');
  const empty = rootEl.querySelector('#fm-empty');
  const clearBtn = rootEl.querySelector<HTMLButtonElement>('#fm-clear');
  const indexEl = rootEl.querySelector('#fm-index');
  if (!input || !facetBox || !gpuBox || !count || !empty) return;
  const searchInput: HTMLInputElement = input;
  const facetBoxEl: HTMLElement = facetBox as HTMLElement;
  const gpuBoxEl: HTMLElement = gpuBox as HTMLElement;
  const countEl: HTMLElement = count as HTMLElement;
  const emptyEl: HTMLElement = empty as HTMLElement;

  let entries: SearchEntry[] = [];
  try {
    entries = JSON.parse(indexEl?.textContent ?? '[]') as SearchEntry[];
  } catch {
    entries = [];
  }
  const total = entries.length;
  const facets = [...new Set(entries.map((e) => e.facet))].sort();
  const groups = [...rootEl.querySelectorAll<HTMLElement>('.fm-group')];
  const byFacet = new Map(groups.map((g) => [g.dataset.facet ?? '', g]));

  const state: FinderQuery = { q: '', facet: 'all', gpu: 'all' };
  const fromUrl = readStateFromUrl(
    window.location.search,
    facets,
    window.location.hash,
  );
  state.q = fromUrl.q;
  state.facet = fromUrl.facet;
  state.gpu = fromUrl.gpu;
  searchInput.value = state.q;
  controls.removeAttribute('hidden');

  const countTemplate = countEl.getAttribute('data-template') ?? '{n} / {total}';

  function syncUrl(): void {
    const qs = writeStateToUrl(state);
    const hash = state.facet !== 'all' ? `#facet-${state.facet}` : '';
    window.history.replaceState(null, '', `${window.location.pathname}${qs}${hash}`);
  }

  function closeRows(except?: HTMLElement): void {
    for (const toggle of rootEl.querySelectorAll<HTMLButtonElement>('.fm-cap-toggle[aria-expanded="true"]')) {
      if (except && toggle === except) continue;
      toggle.setAttribute('aria-expanded', 'false');
      document.getElementById(toggle.getAttribute('aria-controls') ?? '')?.setAttribute('hidden', '');
    }
  }

  function setGroupOpen(group: HTMLElement, open: boolean): void {
    group.dataset.collapsed = open ? 'false' : 'true';
    group.querySelector('.fm-group-toggle')?.setAttribute('aria-expanded', String(open));
  }

  function apply(opts: { syncUrl?: boolean } = {}): void {
    const filtering = state.q.trim() !== '' || state.facet !== 'all' || state.gpu !== 'all';
    const matched = filterEntries(entries, state.q, { facet: state.facet, gpu: state.gpu });
    const visible = new Set(matched.map((e) => e.id));

    let shown = 0;
    for (const group of groups) {
      const facet = group.dataset.facet ?? '';
      const rows = [...group.querySelectorAll<HTMLElement>('.fm-cap')];
      let groupShown = 0;
      for (const row of rows) {
        const hit = visible.has(row.dataset.id ?? '');
        row.toggleAttribute('hidden', !hit);
        if (hit) groupShown += 1;
      }
      group.toggleAttribute('hidden', groupShown === 0);
      // Filtering opens every group with matches; the idle page shows each
      // group collapsed to its first three capabilities.
      setGroupOpen(group, filtering ? true : false);
      shown += groupShown;
    }

    // Cross-filtered chip counts: facet chips follow q+gpu, gpu chips are
    // static per facet+q (they are the alternatives, so they stay comparable).
    const forFacetCounts = filterEntries(entries, state.q, { facet: 'all', gpu: state.gpu });
    const perFacet = new Map<string, number>();
    for (const e of forFacetCounts) perFacet.set(e.facet, (perFacet.get(e.facet) ?? 0) + 1);
    for (const chip of facetBoxEl.querySelectorAll<HTMLButtonElement>('[data-facet]')) {
      const f = chip.dataset.facet ?? 'all';
      const n = f === 'all' ? forFacetCounts.length : (perFacet.get(f) ?? 0);
      chip.setAttribute('aria-pressed', String(state.facet === f));
      chip.querySelector('.fm-chip-count')!.textContent = `(${n})`;
    }
    for (const chip of gpuBoxEl.querySelectorAll<HTMLButtonElement>('[data-gpu]')) {
      chip.setAttribute('aria-pressed', String(state.gpu === (chip.dataset.gpu ?? 'all')));
    }

    countEl.textContent = countTemplate
      .replace('{n}', String(shown))
      .replace('{total}', String(total));
    emptyEl.toggleAttribute('hidden', shown !== 0);
    closeRows();
    if (opts.syncUrl !== false) syncUrl();
  }

  function setFacet(facet: string): void {
    state.facet = facet;
    apply();
  }

  function setGpu(gpu: FinderQuery['gpu']): void {
    state.gpu = gpu;
    apply();
  }

  searchInput.addEventListener('input', () => {
    state.q = searchInput.value;
    apply();
  });
  facetBox.addEventListener('click', (ev) => {
    const chip = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-facet]');
    if (chip) setFacet(chip.dataset.facet ?? 'all');
  });
  gpuBox.addEventListener('click', (ev) => {
    const chip = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-gpu]');
    if (!chip) return;
    const g = chip.dataset.gpu ?? 'all';
    setGpu(g === 'cpu' || g === 'gpu' ? g : 'all');
  });
  clearBtn?.addEventListener('click', () => {
    state.q = '';
    state.facet = 'all';
    state.gpu = 'all';
    searchInput.value = '';
    apply();
    searchInput.focus();
  });

  rootEl.addEventListener('click', (ev) => {
    const groupToggle = (ev.target as HTMLElement).closest<HTMLButtonElement>('.fm-group-toggle');
    if (groupToggle) {
      const group = groupToggle.closest<HTMLElement>('.fm-group');
      if (group) setGroupOpen(group, group.dataset.collapsed === 'true');
      return;
    }
    const rowToggle = (ev.target as HTMLElement).closest<HTMLButtonElement>('.fm-cap-toggle');
    if (!rowToggle) return;
    const open = rowToggle.getAttribute('aria-expanded') === 'true';
    const body = document.getElementById(rowToggle.getAttribute('aria-controls') ?? '');
    closeRows(rowToggle);
    rowToggle.setAttribute('aria-expanded', String(!open));
    if (!open) body?.removeAttribute('hidden');
    else body?.setAttribute('hidden', '');
  });

  apply({ syncUrl: false });

  // A `#facet-<name>` link opens that group and brings it into view.
  if (fromUrl.openFacet && state.facet === 'all' && !state.q.trim()) {
    const group = byFacet.get(fromUrl.openFacet);
    if (group && !group.hasAttribute('hidden')) {
      setGroupOpen(group, true);
      group.scrollIntoView({ block: 'start' });
    }
  }
}
