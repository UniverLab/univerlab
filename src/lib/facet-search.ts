import type { FacetCapability } from './catalogs';

/**
 * The findable view of the capability index: accent- and case-insensitive
 * prefix search over each capability's name, id, tool, kind, facet label
 * and summary in both languages, with an English/Spanish synonym table so
 * common words lead to the right capabilities.
 *
 * Pure: no DOM, no Node, so the Astro page shares it with the browser
 * finder and with jest.
 */

/** Lowercase with accents stripped: `subtítulos` and `SUBTITULOS` match. */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/**
 * The capability's name in plain words: its summary's first clause, cut at
 * the first `:`, `;`, `—`, `–` or `. `, with a trailing period dropped.
 */
export function plainName(summary: string): string {
  const parts = summary.split(/[:;—–]|\. /);
  return parts[0].trim().replace(/[.]+$/, '');
}

/**
 * Synonym groups: every word in a group expands to the group's other words
 * when it is typed. Keys and values are normalized (lowercase, no accents);
 * multi-word entries (`sound effect`, `floor plan`) apply when the words are
 * typed next to each other. Covers the spec's 27 terms with Spanish forms.
 */
const SYNONYM_GROUPS: string[][] = [
  ['subtitles', 'subtitle', 'subtitulos', 'subtitulo', 'subtitulado', 'captions', 'caption', 'srt', 'vtt'],
  ['transcribe', 'transcription', 'transcribir', 'transcripcion', 'transcrito', 'transcript', 'transcripto', 'stt', 'speech-to-text', 'whisper'],
  ['voice', 'voices', 'voz', 'voces', 'vocal', 'vocals'],
  ['narration', 'narrate', 'narracion', 'narrar', 'narra', 'locucion', 'tts', 'speak', 'habla'],
  ['clone', 'cloning', 'clonar', 'clon', 'clonada', 'clonado', 'clonacion', 'voice-clone'],
  ['music', 'musica', 'musical', 'song', 'cancion', 'canciones', 'instrumental', 'bed', 'pista'],
  ['sound', 'sounds', 'sonido', 'sonidos', 'effect', 'effects', 'efecto', 'efectos', 'sfx', 'foley', 'sound effect', 'efecto de sonido'],
  ['noise', 'noisy', 'ruido', 'ruidoso', 'denoise', 'denoising', 'quitar', 'suprimir', 'suprime', 'eliminar', 'limpieza', 'clean'],
  ['remove', 'removes', 'removal', 'remover', 'quitar', 'eliminar', 'eliminacion', 'cutout', 'cut-out'],
  ['thumbnail', 'thumbnails', 'miniatura', 'miniaturas', 'cover', 'portada', 'preview-image'],
  ['illustration', 'illustrations', 'illustrate', 'ilustracion', 'ilustraciones', 'ilustrar', 'dibujo', 'dibujos'],
  ['photo', 'photos', 'foto', 'fotos', 'fotografia', 'fotografias', 'photograph', 'photographs', 'imagen-fija'],
  ['background', 'backgrounds', 'fondo', 'fondos', 'backdrop', 'background-removal'],
  ['upscale', 'upscales', 'upscaling', 'upscaler', 'escalar', 'escala', 'ampliar', 'ampliacion', 'superresolution', 'superresolucion', 'enhance', 'mejora', 'mejorar'],
  ['restore', 'restores', 'restoration', 'restaurar', 'restauracion', 'repair', 'reparar', 'recover', 'recuperar'],
  ['animation', 'animations', 'animate', 'animacion', 'animaciones', 'animar', 'animada', 'animado', 'animated'],
  ['clip', 'clips', 'recorte', 'recortes', 'recortar', 'excerpt', 'fragmento', 'fragmentos', 'short', 'shorts'],
  ['3d', 'modelo', 'modelos', 'model', 'models', 'tridimensional', 'mesh', 'malla', 'blender', 'glb', 'obj'],
  ['floor', 'planta', 'plan', 'plans', 'plano', 'planos', 'architectural', 'arquitectura', 'floor plan', 'plano de planta'],
  ['chart', 'charts', 'grafico', 'graficos', 'grafica', 'graficas', 'plot', 'plots'],
  ['diagram', 'diagrams', 'diagrama', 'diagramas', 'esquema', 'esquemas', 'flowchart', 'mermaid', 'd2'],
  ['map', 'maps', 'mapa', 'mapas', 'terrain', 'terreno', 'geography'],
  ['slides', 'slide', 'diapositiva', 'diapositivas', 'deck', 'presentacion', 'presentation', 'presentaciones', 'pptx'],
  ['pdf', 'pdfs', 'document', 'documents', 'documento', 'documentos'],
  ['table', 'tables', 'tabla', 'tablas', 'spreadsheet', 'csv', 'celdas'],
  ['post', 'posts', 'postear', 'publish', 'publicar', 'publicacion', 'publicaciones', 'thread', 'hilo', 'hilos'],
  ['schedule', 'scheduling', 'draft', 'borrador', 'borradores', 'plan', 'plans', 'agenda', 'programar', 'planificar', 'calendar'],
  ['convert', 'converts', 'conversion', 'convertir', 'transformar', 'transform', 'export', 'exportar', 'extract', 'extraer'],
];

/** Query word (normalized) to its expansions, built once from the groups. */
export const SYNONYMS: Record<string, string[]> = (() => {
  const out: Record<string, Set<string>> = {};
  const add = (word: string, expansion: string) => {
    if (word === expansion || expansion.includes(' ')) return;
    (out[word] ??= new Set()).add(expansion);
  };
  for (const group of SYNONYM_GROUPS) {
    const normed = group.map((w) => normalizeText(w));
    const singles = normed.filter((w) => !w.includes(' '));
    // Singles expand to each other; a phrase key expands to every single, so
    // typing `floor plan` satisfies both `floor` and `plan` through the
    // neighbour lookup in `expansionsFor`.
    for (const word of normed) {
      for (const single of singles) add(word, single);
    }
  }
  const frozen: Record<string, string[]> = {};
  for (const [word, set] of Object.entries(out)) frozen[word] = [...set].sort();
  return frozen;
})();

/**
 * Filler words dropped from queries and haystacks alike, so `efecto de
 * sonido` matches on `efecto` + `sonido` instead of tripping on `de`.
 */
const STOPWORDS = new Set(
  'a,an,the,of,in,on,or,and,to,with,from,for,by,at,as,is,are,be,via,per,s,t,de,la,el,los,las,un,una,unos,unas,en,y,e,o,u,con,por,para,que,se,su,sus,del,al,lo,les,es,son,esta,este,esto,como,sin,sobre,entre,hasta,mas,mi,mis,tu,tus,nos,os'.split(','),
);

function wordsOf(s: string): string[] {
  return normalizeText(s)
    .split(/[^a-z0-9]+/)
    .filter((w) => w !== '' && !STOPWORDS.has(w));
}

export type GpuFilter = 'all' | 'cpu' | 'gpu';

export interface FinderQuery {
  q: string;
  facet: string;
  gpu: GpuFilter;
}

export interface FilterOptions {
  facet?: string;
  gpu?: GpuFilter;
  /** Facet labels in the page's language, for the facet-label haystack. */
  labels?: Record<string, string>;
}

interface ScoredCap {
  entry: SearchEntry;
  tier: number;
  idHit: boolean;
}

/** The findable words of one capability, shared by server and browser. */
export interface SearchEntry {
  id: string;
  facet: string;
  gpu: boolean;
  hay: string[];
  name: string[];
}

export function searchIndex(caps: FacetCapability[], labels?: Record<string, string>): SearchEntry[] {
  return caps.map((cap) => {
    const label = labels?.[cap.facet] ?? cap.facet;
    const hay = new Set<string>([
      ...wordsOf(cap.id),
      ...wordsOf(cap.tool),
      ...wordsOf(cap.kind),
      ...wordsOf(cap.facet),
      ...wordsOf(label),
      ...wordsOf(cap.summary),
      ...wordsOf(cap.i18n?.es ?? ''),
    ]);
    const name = new Set<string>([
      ...wordsOf(plainName(cap.summary)),
      ...wordsOf(plainName(cap.i18n?.es ?? '')),
      ...wordsOf(cap.id),
    ]);
    return { id: cap.id, facet: cap.facet, gpu: cap.gpu ?? false, hay: [...hay], name: [...name] };
  });
}

function expansionsFor(tokens: string[]): string[][] {
  return tokens.map((token, i) => {
    const ex = new Set<string>([token, ...(SYNONYMS[token] ?? [])]);
    const neighbours: Array<[string | undefined, string | undefined]> = [
      [tokens[i - 1], token],
      [token, tokens[i + 1]],
    ];
    for (const [a, b] of neighbours) {
      if (!a || !b) continue;
      const phrase = `${a} ${b}`;
      for (const e of SYNONYMS[phrase] ?? []) ex.add(e);
    }
    return [...ex].filter((e) => !e.includes(' '));
  });
}

/**
 * Rank one capability against the query tokens: every token must match the
 * start of a haystack word, directly or through a synonym. Returns the
 * tier (0 direct in id/name, 1 direct elsewhere, 2 synonym in id/name,
 * 3 synonym elsewhere) or -1 when a token matches nothing.
 */
function tierFor(hay: string[], name: string[], tokenLists: string[][]): number {
  let tier = 0;
  for (const expansions of tokenLists) {
    const direct = expansions[0];
    if (name.some((w) => w.startsWith(direct))) {
      continue;
    }
    if (hay.some((w) => w.startsWith(direct))) {
      tier = Math.max(tier, 1);
      continue;
    }
    const syns = expansions.slice(1);
    if (syns.some((s) => name.some((w) => w.startsWith(s)))) {
      tier = Math.max(tier, 2);
      continue;
    }
    if (syns.some((s) => hay.some((w) => w.startsWith(s)))) {
      tier = Math.max(tier, 3);
      continue;
    }
    return -1;
  }
  return tier;
}

/**
 * Index entries matching the query and filters, best tier first with ties
 * broken by id match, then id. An empty query matches everything.
 */
export function filterEntries(
  entries: SearchEntry[],
  query: string,
  opts: { facet?: string; gpu?: GpuFilter } = {},
): SearchEntry[] {
  const facet = opts.facet ?? 'all';
  const gpu = opts.gpu ?? 'all';
  const tokens = wordsOf(query);
  const tokenLists = expansionsFor(tokens);
  const scored: ScoredCap[] = [];
  for (const entry of entries) {
    if (facet !== 'all' && entry.facet !== facet) continue;
    if (gpu === 'gpu' && !entry.gpu) continue;
    if (gpu === 'cpu' && entry.gpu) continue;
    if (tokens.length === 0) {
      scored.push({ entry, tier: 0, idHit: false });
      continue;
    }
    const idTokens = wordsOf(entry.id);
    const idHit = tokenLists.some((expansions) =>
      expansions.some((e) => idTokens.some((t) => t.startsWith(e))),
    );
    const tier = tierFor(entry.hay, entry.name, tokenLists);
    if (tier >= 0) scored.push({ entry, tier, idHit });
  }
  scored.sort(
    (a, b) => a.tier - b.tier || Number(b.idHit) - Number(a.idHit) || a.entry.id.localeCompare(b.entry.id),
  );
  return scored.map((s) => s.entry);
}

/**
 * Capabilities matching the query and filters, best tier first with ties
 * broken by id match, then id. An empty query matches everything.
 */
export function filterCapabilities(
  caps: FacetCapability[],
  query: string,
  opts: FilterOptions = {},
): FacetCapability[] {
  const byId = new Map(caps.map((c) => [c.id, c]));
  return filterEntries(searchIndex(caps, opts.labels), query, opts)
    .map((e) => byId.get(e.id))
    .filter((c): c is FacetCapability => c !== undefined);
}

/** Per-facet match counts under the query and gpu filter (All included). */
export function countByFacet(
  caps: FacetCapability[],
  query: string,
  gpu: GpuFilter,
  labels?: Record<string, string>,
): { counts: Record<string, number>; total: number } {
  const entries = searchIndex(caps, labels);
  const counts: Record<string, number> = {};
  let total = 0;
  const facets = [...new Set(entries.map((e) => e.facet))].sort();
  for (const facet of facets) {
    const n = filterEntries(entries, query, { facet, gpu }).length;
    counts[facet] = n;
    total += n;
  }
  return { counts, total };
}

/** Runtime match counts under the query and facet filter. */
export function countByGpu(
  caps: FacetCapability[],
  query: string,
  facet: string,
  labels?: Record<string, string>,
): { all: number; cpu: number; gpu: number } {
  const entries = searchIndex(caps, labels);
  return {
    all: filterEntries(entries, query, { facet, gpu: 'all' }).length,
    cpu: filterEntries(entries, query, { facet, gpu: 'cpu' }).length,
    gpu: filterEntries(entries, query, { facet, gpu: 'gpu' }).length,
  };
}

/** Read `?q=`, `?facet=` and `?gpu=` from a location search string. */
export function readStateFromUrl(
  search: string,
  validFacets: string[],
  hash = '',
): FinderQuery & { openFacet: string | null } {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const q = (params.get('q') ?? '').slice(0, 200);
  const facetRaw = params.get('facet') ?? 'all';
  const facet = facetRaw === 'all' || validFacets.includes(facetRaw) ? facetRaw : 'all';
  const gpuRaw = params.get('gpu') ?? 'all';
  const gpu: GpuFilter = gpuRaw === 'cpu' || gpuRaw === 'gpu' ? gpuRaw : 'all';
  let openFacet: string | null = null;
  const hashMatch = hash.match(/^#facet-([A-Za-z0-9_-]+)$/);
  if (hashMatch && validFacets.includes(hashMatch[1])) openFacet = hashMatch[1];
  return { q, facet, gpu, openFacet };
}

/** Serialize the finder state to a query string, omitting defaults. */
export function writeStateToUrl(state: FinderQuery): string {
  const params = new URLSearchParams();
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.facet !== 'all') params.set('facet', state.facet);
  if (state.gpu !== 'all') params.set('gpu', state.gpu);
  const s = params.toString();
  return s ? `?${s}` : '';
}
