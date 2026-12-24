// Pages 2 and 3 behave like the masthead tabs: without JS both read one
// after the other; with JS the tabs switch and the filters recompose the
// classifieds from the entries. The Logbook page filters the same way.

import {
  classifiedsHtml,
  labPageHtml,
  labPageHtml2,
  logbookFilteredHtml,
  type Entry,
  type LabPageLang,
} from './lab-page';
import { fitClassifieds, fitPaper } from './paper-fit';
import { normalizeTopic } from './field-notes';
import { hasLabQuery, parseLabQuery, type LabQuery } from './lab-query';

export interface LabSource {
  entries: Entry[];
  lang: LabPageLang;
  foundingLeft?: number | null;
}

type PageId = 'page-1' | 'lab' | 'lab2';

const store = new WeakMap<object, LabSource>();

/** Hand the binder the fetched entries so filters recompose the pages. */
export function setLabEntries(root: ParentNode, source: LabSource): void {
  store.set(root, source);
  paintLab(root);
}

/** Hand the Logbook binder its entries. */
export function setLogbookEntries(root: ParentNode, source: LabSource): void {
  store.set(root, source);
  paintLogbook(root);
}

function blank(el: Element | null): boolean {
  return !!el && !(el.textContent || '').replace(/\s/g, '');
}

/** Which pages the edge left empty: a one-page edition ships #lab2-body as a
 *  .classifieds of inert <template>s (textContent ''), so blank reads true
 *  even though the body holds markup. */
export function labPageNeeds(doc: Document): { edition: boolean; lab: boolean; lab2: boolean; read: boolean } {
  const needs = {
    edition: blank(doc.getElementById('edition')),
    lab: blank(doc.getElementById('lab-body')),
    lab2: blank(doc.getElementById('lab2-body')),
  };
  return { ...needs, read: needs.edition || needs.lab || needs.lab2 };
}

/** Fill the pages the edge left empty with the edition's rows, using the
 *  same renderers the edge uses. The EDITION's rows (not the full feed) are
 *  stored, so filter clicks stay in the edition; a failed read keeps the
 *  edge grid instead of recomposing from nothing. */
export function paintLabEdition(
  doc: Document,
  rows: Entry[],
  lang: LabPageLang,
  opts?: { unavailable?: boolean; foundingLeft?: number | null; query?: LabQuery },
): void {
  const needs = labPageNeeds(doc);
  if (needs.lab) {
    const labBody = doc.getElementById('lab-body');
    if (labBody) labBody.innerHTML = labPageHtml(rows, lang, opts);
  }
  if (needs.lab2) {
    const lab2Body = doc.getElementById('lab2-body');
    if (lab2Body) lab2Body.innerHTML = labPageHtml2(rows, lang, opts);
  }
  if (!opts?.unavailable) setLabEntries(doc, { entries: rows, lang, foundingLeft: opts?.foundingLeft });
}

function langOf(root: ParentNode, fallback: LabSource | undefined): LabPageLang {
  if (fallback) return fallback.lang;
  const el = root instanceof Document ? root.documentElement : null;
  return el && el.lang === 'es' ? 'es' : 'en';
}

const PAGE_ORDER = ['page-1', 'lab', 'lab2'] as const;

const TURN_CLASSES = ['turn-leave-next', 'turn-return-prev', 'turn-under'] as const;

/** Newest turn wins: each tabShow bumps the token its landing timeout must
 *  still match, so a turn interrupted mid-flight never hides a page the
 *  newer turn made visible or strips the classes it just added. */
const turnSeq = new WeakMap<object, number>();

/** The page whose turn is still in flight. A repeated request for it (a
 *  second binding's click listener, a double tap on the tab) must not rerun
 *  tabShow: the hidden pass would hide the leaf mid-air. */
const turnPending = new WeakMap<object, PageId>();

function clearTurns(scope: ParentNode): void {
  for (const page of PAGE_ORDER) {
    const el = scope.querySelector?.(`#${page}`) as HTMLElement | null;
    el?.classList.remove(...TURN_CLASSES);
    unpinLeaf(el);
  }
}

/** The page's own slot on the sheet, in the paper's layout pixels: where
 *  every page prints. Read from the page that reads now, before any flag
 *  changes. */
function slotOf(el: HTMLElement | null): { top: number; left: number; width: number; height: number } | null {
  if (!el || el.hidden) return null;
  return { top: el.offsetTop, left: el.offsetLeft, width: el.offsetWidth, height: el.offsetHeight };
}

/** Pin the turning leaf over the page's slot, so it turns in place instead
 *  of jumping to the paper's top or stacking under the other page. */
function pinLeaf(el: HTMLElement, slot: { top: number; left: number; width: number; height: number } | null): void {
  if (!slot) return;
  el.style.top = `${slot.top}px`;
  el.style.left = `${slot.left}px`;
  el.style.width = `${slot.width}px`;
  el.style.height = `${slot.height}px`;
}

function unpinLeaf(el: HTMLElement | null): void {
  if (!el) return;
  el.style.removeProperty('top');
  el.style.removeProperty('left');
  el.style.removeProperty('width');
  el.style.removeProperty('height');
}

/** Which page reads now: the active tab first — both sections stay visible
 *  mid-turn, so the hidden scan alone would misread — falling back to the
 *  one section not hidden, page 1 when unsure. */
function currentPage(scope: ParentNode): PageId {
  const active = scope.querySelector?.('.paper-tab.is-active') as HTMLElement | null;
  const tabPage = active?.getAttribute('data-page');
  if (tabPage === 'page-1' || tabPage === 'lab' || tabPage === 'lab2') return tabPage;
  for (const page of PAGE_ORDER) {
    const section = scope.querySelector?.(`#${page}`) as HTMLElement | null;
    if (section && !section.hidden) return page;
  }
  return 'page-1';
}

/** The pages that read: the order minus the pages with no content (paintLab
 *  hides their tabs and their section), so a missing page 3 leaves two. */
function readablePages(scope: ParentNode): PageId[] {
  const tabs = scope.querySelectorAll
    ? (Array.from(scope.querySelectorAll('.paper-tab')) as HTMLElement[])
    : [];
  const tabbed = PAGE_ORDER.filter((page) =>
    tabs.some((tab) => tab.getAttribute('data-page') === page && !tab.hidden),
  );
  return tabbed.length > 0 ? tabbed : [...PAGE_ORDER];
}

/** Which pages the newspaper prints, read from what they hold: page 2
 *  when it has classifieds (or says the lab mail did not arrive), page 3
 *  when its grid holds notices once the fit has carried page 2's overflow onto
 *  it. A page with nothing hides with all its tabs and the strip counts
 *  only the pages that read; a reader left on a page that went away lands
 *  on the nearest one before it. */
export function syncPages(scope: ParentNode): void {
  const labBody = scope.querySelector?.('#lab-body') as HTMLElement | null;
  const lab2Body = scope.querySelector?.('#lab2-body') as HTMLElement | null;
  const hasLab = !!labBody?.querySelector('.classifieds, .lab-empty');
  const grid2 = lab2Body?.querySelector('.classifieds');
  const hasLab2 =
    hasLab && !!grid2 && Array.from(grid2.children).some((k) => !k.matches('template, .coupon-note'));
  const reads: Record<'lab' | 'lab2', boolean> = { lab: hasLab, lab2: hasLab2 };
  for (const id of ['lab', 'lab2'] as const) {
    for (const tab of Array.from(scope.querySelectorAll?.(`.paper-tab[data-page="${id}"]`) ?? []) as HTMLElement[]) {
      tab.hidden = !reads[id];
    }
    const section = scope.querySelector?.(`#${id}`) as HTMLElement | null;
    if (!reads[id] && section) section.hidden = true;
  }
  const cur = currentPage(scope);
  if (cur !== 'page-1' && !reads[cur]) {
    const back: PageId = cur === 'lab2' && reads.lab ? 'lab' : 'page-1';
    const paper = scope.querySelector?.('.paper') as HTMLElement | null;
    const target = scope.querySelector?.(`#${back}`) as HTMLElement | null;
    if (target) target.hidden = false;
    for (const tab of Array.from(scope.querySelectorAll?.('.paper-tab') ?? []) as HTMLElement[]) {
      tab.classList.toggle('is-active', tab.getAttribute('data-page') === back);
    }
    if (paper) fitPaper(scope);
  }
  paintStrip(scope, currentPage(scope));
}

/** The slim strip's page count: "n / total" over the pages that read, so a
 *  missing page 3 reads "2 / 2". Ends disable their arrow; the name
 *  announces the page. */
function paintStrip(scope: ParentNode, id: PageId): void {
  const list = readablePages(scope);
  const at = Math.max(0, list.indexOf(id));
  const num = scope.querySelector?.('[data-page-num]');
  if (num) num.textContent = `${at + 1} / ${list.length}`;
  const name = scope.querySelector?.('[data-page-name]') as HTMLElement | null;
  const section = scope.querySelector?.(`#${id}`) as HTMLElement | null;
  if (name && section) name.textContent = section.getAttribute('aria-label') || '';
  const prevBtn = scope.querySelector?.('[data-page-prev]') as HTMLElement | null;
  const nextBtn = scope.querySelector?.('[data-page-next]') as HTMLElement | null;
  // The ends rest rather than hard-disable: the arrow stays focused (the
  // reader's place in the strip) but assistive tech hears it is inert.
  if (prevBtn) {
    prevBtn.classList.toggle('disabled', at <= 0);
    prevBtn.setAttribute('aria-disabled', at <= 0 ? 'true' : 'false');
  }
  if (nextBtn) {
    nextBtn.classList.toggle('disabled', at >= list.length - 1);
    nextBtn.setAttribute('aria-disabled', at >= list.length - 1 ? 'true' : 'false');
  }
}

/** The page an address opens: the hash wins (`#lab2` page 3, `#lab` page 2,
 *  any other hash page 1); with no hash, any classifieds parameter opens
 *  page 2; otherwise page 1. The before-paint script in TodaysPaper uses the
 *  same rule. */
export function pageFor(hash: string, search: string): PageId {
  if (hash === '#lab2') return 'lab2';
  if (hash === '#lab') return 'lab';
  if (hash) return 'page-1';
  return hasLabQuery(parseLabQuery(search)) ? 'lab' : 'page-1';
}

/** Show the page an arriving address opens, without a turn or a scroll: the
 *  hidden flags, the tabs and the strip are set at once. */
function showArrival(paper: HTMLElement): void {
  const scope: ParentNode = paper.ownerDocument ?? paper;
  const id = pageFor(window.location.hash, window.location.search);
  for (const page of PAGE_ORDER) {
    const section = scope.querySelector?.(`#${page}`) as HTMLElement | null;
    if (section) section.hidden = page !== id;
  }
  for (const tab of Array.from(scope.querySelectorAll?.('.paper-tab') ?? []) as HTMLElement[]) {
    tab.classList.toggle('is-active', tab.getAttribute('data-page') === id);
  }
  paintStrip(scope, id);
}

function tabShow(paper: HTMLElement, id: PageId): void {
  // The masthead tabs live inside the sheet; the slim strip outside it
  // carries arrows and a count. Sync every tab in the document.
  const scope: ParentNode = paper.ownerDocument ?? paper;
  if (turnPending.get(scope) === id) return;
  const prev = currentPage(scope);
  const slot = slotOf(scope.querySelector?.(`#${prev}`) as HTMLElement | null);
  // Both pages stay readable through the turn: only pages outside the
  // leaving/incoming pair hide, so the leaf and the sheet beneath overlap.
  for (const page of PAGE_ORDER) {
    const section = scope.querySelector?.(`#${page}`) as HTMLElement | null;
    if (section) section.hidden = page !== id && page !== prev;
  }
  const tabs = scope.querySelectorAll
    ? (Array.from(scope.querySelectorAll('.paper-tab')) as HTMLElement[])
    : [];
  for (const tab of tabs) {
    tab.classList.toggle('is-active', tab.getAttribute('data-page') === id);
  }
  paintStrip(scope, id);
  const seq = (turnSeq.get(scope) ?? 0) + 1;
  turnSeq.set(scope, seq);
  // A turn still in flight loses its leaf and its shadow at once; the
  // hidden flags above already settled which pages read.
  clearTurns(scope);
  if (prev === id) return;
  // The page-turn: the leaving leaf turns over around the spine and the
  // next page waits beneath it; coming back, the earlier page lays down
  // over the current one. The sheet keeps its fitted scale throughout;
  // only the pages animate, with transform and opacity, never layout.
  const prevEl = scope.querySelector?.(`#${prev}`) as HTMLElement | null;
  const section = scope.querySelector?.(`#${id}`) as HTMLElement | null;
  if (!prevEl || !section) {
    fitPaper(scope);
    return;
  }
  const reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    prevEl.hidden = true;
    // The newly shown page was hidden (nothing measured there): fit it now
    // that it reads. Already-fitted pages measure clean and stay untouched.
    fitPaper(scope);
    return;
  }
  const fwd = PAGE_ORDER.indexOf(id) > PAGE_ORDER.indexOf(prev);
  const leaf = fwd ? prevEl : section;
  const under = fwd ? section : prevEl;
  pinLeaf(leaf, slot);
  leaf.classList.add(fwd ? 'turn-leave-next' : 'turn-return-prev');
  under.classList.add('turn-under');
  turnPending.set(scope, id);
  window.setTimeout(() => {
    if (turnSeq.get(scope) !== seq) return;
    turnPending.delete(scope);
    leaf.classList.remove('turn-leave-next', 'turn-return-prev');
    under.classList.remove('turn-under');
    unpinLeaf(leaf);
    prevEl.hidden = true;
    fitPaper(scope);
    syncPages(scope);
  }, 640);
  // The newly shown page was hidden (nothing measured there): fit it now that
  // it reads. Already-fitted pages measure clean and stay untouched.
  fitPaper(scope);
}

/** The address this state composes the classifieds for. */
function queryOf(st: FilterState): LabQuery {
  return {
    topic: st.topic === 'all' ? null : st.topic,
    type: st.type === 'all' ? null : st.type,
    roadmap: st.roadmap,
    entry: st.entry,
  };
}

function matchState(el: HTMLElement, topic: string, type: string, roadmap: string | null): boolean {
  if (roadmap !== null && (el.getAttribute('data-roadmap') || '') !== roadmap) return false;
  if (topic !== 'all' && (el.getAttribute('data-topic') || '') !== topic) return false;
  if (type !== 'all' && (el.getAttribute('data-type') || '') !== type) return false;
  return true;
}

interface FilterState {
  topic: string;
  type: string;
  roadmap: string | null;
  /** The address's `entry`: it leads until a filter is clicked by hand. */
  entry: string | null;
}

const states = new WeakMap<object, FilterState>();

function stateOf(root: ParentNode): FilterState {
  let s = states.get(root);
  if (!s) {
    s = { topic: 'all', type: 'all', roadmap: null, entry: null };
    states.set(root, s);
  }
  return s;
}

function pressFresh(root: ParentNode, scope: string, st: FilterState): void {
  const doc = root as Document;
  if (!doc.querySelector) return;
  for (const row of Array.from(doc.querySelectorAll(`${scope} .lab-filter-row`)) as HTMLElement[]) {
    const kind = row.getAttribute('data-kind');
    const id = kind === 'topic' ? st.topic : st.type;
    for (const btn of Array.from(row.querySelectorAll('.lab-filter'))) {
      const attr = btn.hasAttribute('data-topic') ? 'data-topic' : 'data-type';
      const on = btn.getAttribute(attr) === id;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('is-active', on);
    }
  }
}

/** Recompose both classifieds pages from the stored entries, or hide
 *  non-matching notices in the edge-rendered DOM when entries are unknown. The
 *  in-place path is transient: the binders fetch once (see ensureEntries)
 *  and recompose from the matching entries when the read lands. */
function paintLab(root: ParentNode): void {
  const doc = root as Document;
  const paper = doc.querySelector?.('.paper') as HTMLElement | null;
  if (!paper) return;
  const lab = paper.querySelector('#lab') as HTMLElement | null;
  const lab2 = paper.querySelector('#lab2') as HTMLElement | null;
  if (!lab) return;
  const st = stateOf(root);
  const src = store.get(root);
  if (src) {
    const { page1, page2 } = classifiedsHtml(src.entries, src.lang, { foundingLeft: src.foundingLeft, query: queryOf(st) });
    const labBody = lab.querySelector('#lab-body') as HTMLElement | null;
    if (labBody) {
      const tmp = doc.createElement('div');
      tmp.innerHTML = page1;
      const next = tmp.querySelector('#lab-log');
      const cur = labBody.querySelector('#lab-log');
      if (next && cur) cur.replaceWith(next);
      else if (next) labBody.appendChild(next);
      else cur?.remove();
      const note = labBody.querySelector('.coupon-note');
      const tmpNote = tmp.querySelector('.coupon-note');
      if (note && tmpNote) note.replaceWith(tmpNote);
    }
    const lab2Body = lab2?.querySelector('#lab2-body') as HTMLElement | null;
    if (lab2 && lab2Body) {
      lab2Body.innerHTML = page2;
      // Page 3 shows only when it is the page being read: an inactive page
      // stays hidden, or it would stack under the active one.
      const active = paper.querySelector?.('.paper-tab.is-active')?.getAttribute('data-page');
      lab2.hidden = active != null && active !== 'lab2';
    }
    pressFresh(root, '#lab', st);
    // Recomposed grids are full grids again: trim them to the sheet, as
    // after every fill. Hidden pages and zero measurements are safe no-ops.
    fitClassifieds(root);
    syncPages(paper.ownerDocument ?? paper);
    return;
  }
  // No entries yet (the edge filled the pages): never hide in place —
  // filtering always recomposes the pages from the matching entries, so
  // wait for the one fetched read (see ensureEntries) to repaint.
  pressFresh(root, '#lab', st);
  // Recomposed grids are full grids again: trim them to the sheet, as after
  // every fill. Hidden pages and zero measurements are safe no-ops.
  fitClassifieds(root);
}

/** One read of the announcements for a root that the edge filled: the
 *  filter then recomposes from the matching entries instead of hiding the
 *  edge-rendered notices in place. Shared by the newspaper and the Logbook.
 *  Null when the read fails, so a dead API never wipes the edge content. */
function fetchLabEntries(): Promise<Entry[] | null> {
  return fetch('https://announcements.univerlab.org/?limit=100')
    .then((res) => {
      if (!res.ok) throw new Error(`API ${res.status}`);
      return res.json() as Promise<{ entries?: unknown }>;
    })
    .then((data) => (Array.isArray(data?.entries) ? (data.entries as Entry[]) : []))
    .catch(() => null);
}

const inflight = new WeakMap<object, Promise<void>>();

function ensureEntries(root: ParentNode, paint: (root: ParentNode) => void): void {
  if (store.get(root) || inflight.get(root)) return;
  const done = (): void => {
    if (inflight.get(root) === p) inflight.delete(root);
  };
  const p: Promise<void> = fetchLabEntries().then(
    (entries) => {
      done();
      // A failed read leaves the edge-rendered page (and its pressed
      // filter) in place instead of recomposing from an empty record.
      if (entries !== null && !store.get(root)) {
        store.set(root, { entries, lang: langOf(root, undefined) });
        paint(root);
      }
    },
    () => {
      done();
    },
  );
  inflight.set(root, p);
}

function paintLogbook(root: ParentNode): void {
  const doc = root as Document;
  const body = doc.querySelector?.('#logbook-body') as HTMLElement | null;
  if (!body) return;
  const st = stateOf(root);
  const src = store.get(root);
  const lang = langOf(root, src);
  if (src) {
    const rows = src.entries.filter(
      (e) =>
        (st.roadmap === null || (e.roadmap_id || '') === st.roadmap) &&
        (st.topic === 'all' || normalizeTopic(e.topic) === st.topic) &&
        (st.type === 'all' || (typeof e.type === 'string' ? e.type.toLowerCase() : '') === st.type),
    );
    // The filter rows always describe the whole record; only the list
    // follows the filter, so counts and buttons never collapse.
    body.innerHTML = logbookFilteredHtml(src.entries, rows, lang);
    pressFresh(root, '#logbook', st);
    return;
  }
  const filtered = st.topic !== 'all' || st.type !== 'all' || st.roadmap !== null;
  const entries = Array.from(body.querySelectorAll('.log-entry')) as HTMLElement[];
  for (const el of entries) {
    el.classList.toggle('is-hidden', filtered && !matchState(el, st.topic, st.type, st.roadmap));
  }
  pressFresh(root, '#logbook', st);
}

/** Wire the three tabs, the filters and the deep links under `root`. Safe to
 *  call when the edge already filled the pages: it only binds, never renders. */
export function bindLabPage(root: ParentNode = document): void {
  const doc = root as Document;
  if (!doc.querySelector) return;
  const paper = doc.querySelector('.paper') as HTMLElement | null;
  if (!paper) return;
  paper.classList.add('js');

  const page1 = paper.querySelector('#page-1') as HTMLElement | null;
  const lab = paper.querySelector('#lab') as HTMLElement | null;
  if (!page1 || !lab) return;
  const st = stateOf(root);

  const showFromHash = (): void => {
    tabShow(paper, pageFor(window.location.hash, window.location.search));
  };

  // Tabs read as plain anchors without JS. With JS the click never leaves
  // through the anchor: preventDefault keeps the window from scrolling to
  // the fragment, pushState keeps the hash in the URL without the native
  // jump, and the sheet stays fitted where it was.
  doc.addEventListener('click', (event) => {
    // The slim strip's arrows step one readable page either way, like the
    // tabs but without leaving through an anchor: pushState keeps the hash
    // without the native jump, and the sheet stays fitted where it was.
    const stepBtn = (event.target as HTMLElement).closest?.(
      'button[data-page-prev], button[data-page-next]',
    ) as HTMLButtonElement | null;
    if (stepBtn) {
      // One step per click even when the binder ran twice (the document
      // listener would otherwise step once per binding): the first handler
      // to reach the click owns it.
      const claimed = event as unknown as Record<string, unknown>;
      if (claimed.__labStripStep === true) return;
      claimed.__labStripStep = true;
      const back = stepBtn.hasAttribute('data-page-prev');
      const list = readablePages(root);
      const at = Math.max(0, list.indexOf(currentPage(root)));
      const next = list[Math.min(list.length - 1, Math.max(0, at + (back ? -1 : 1)))];
      if (next === undefined || next === currentPage(root)) return;
      event.preventDefault();
      history.pushState({}, '', `#${next}`);
      tabShow(paper, next);
      return;
    }
    const anchor = (event.target as HTMLElement).closest?.('a.paper-tab') as HTMLAnchorElement | null;
    if (!anchor) return;
    // Modified clicks keep the anchor's own meaning: new tab, new window.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const id = anchor.getAttribute('data-page');
    if (id !== 'page-1' && id !== 'lab' && id !== 'lab2') return;
    event.preventDefault();
    history.pushState({}, '', `#${id}`);
    tabShow(paper, id);
  });

  paper.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest?.('button.lab-filter');
    if (!btn) return;
    if (btn.hasAttribute('data-topic')) st.topic = btn.getAttribute('data-topic') || 'all';
    else if (btn.hasAttribute('data-type')) st.type = btn.getAttribute('data-type') || 'all';
    else return;
    // A filter clicked by hand replaces the address's `entry` lead.
    st.entry = null;
    // Without stored entries (the edge filled the pages) the paint below
    // only refreshes the pressed state; fetch once so the filter recomposes
    // the pages from the matching entries when the read lands.
    ensureEntries(root, paintLab);
    paintLab(root);
  });

  // Deep links from the roadmap board, the experiment pages and the lab
  // letters land here filtered. The edge (or the before-paint script) has
  // already shown the right page: arriving only syncs the state, never a turn.
  const query = parseLabQuery(window.location.search);
  if (query.roadmap !== null) st.roadmap = query.roadmap;
  if (query.topic !== null) st.topic = query.topic;
  if (query.type !== null) st.type = query.type;
  if (query.entry !== null) st.entry = query.entry;
  showArrival(paper);
  if (hasLabQuery(query)) ensureEntries(root, paintLab);
  paintLab(root);
  window.addEventListener('hashchange', showFromHash);
}

/** Wire the Logbook page's filters under `root`. Safe to call when the edge
 *  already filled the page: it only binds, never renders. Like bindLabPage
 *  it marks the paper `js`, which is what arms the `.is-hidden` hide rule. */
export function bindLogbook(root: ParentNode = document): void {
  const doc = root as Document;
  if (!doc.querySelector) return;
  const scope = doc.querySelector('#logbook') as HTMLElement | null;
  if (!scope) return;
  scope.classList.add('js');
  const st = stateOf(root);
  try {
    const params = new URLSearchParams(window.location.search);
    const roadmap = params.get('roadmap');
    const topic = params.get('topic');
    if (roadmap) st.roadmap = roadmap;
    if (topic) st.topic = topic;
  } catch {
    /* keep defaults */
  }
  scope.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement).closest?.('button.lab-filter');
    if (!btn) return;
    if (btn.hasAttribute('data-topic')) st.topic = btn.getAttribute('data-topic') || 'all';
    else if (btn.hasAttribute('data-type')) st.type = btn.getAttribute('data-type') || 'all';
    else return;
    // Without stored entries (the edge filled the page) the paint below
    // only hides in place; fetch once so the filter recomposes the list
    // from the matching entries instead.
    ensureEntries(root, paintLogbook);
    paintLogbook(root);
  });
  if (st.roadmap !== null || st.topic !== 'all' || st.type !== 'all') {
    ensureEntries(root, paintLogbook);
  }
  paintLogbook(root);
}
