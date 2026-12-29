/**
 * facet-search: accent/case-insensitive prefix search over the capability
 * index, the EN/ES synonym table, cross-filtered counts, plain names and
 * the finder URL state. The ranked checks below run against the live
 * registry: every query must put its capability among the first three.
 */
import { readFacetCatalog, facetLabelsFor, type FacetCapability } from '../lib/catalogs';
import {
  SYNONYMS,
  countByFacet,
  countByGpu,
  filterCapabilities,
  filterEntries,
  normalizeText,
  plainName,
  queryTokens,
  readStateFromUrl,
  searchIndex,
  writeStateToUrl,
} from '../lib/facet-search';

const { caps, facets } = readFacetCatalog();
const labelsEn = facetLabelsFor(facets, 'en');
const labelsEs = facetLabelsFor(facets, 'es');

function toyCaps(): FacetCapability[] {
  return [
    { id: 'whisper.transcribe', tool: 'whisper', kind: 'audio', facet: 'voice', summary: 'Transcript, subtitles and timed words from an audio file' },
    { id: 'rembg.cutout', tool: 'rembg', kind: 'image', facet: 'image', gpu: false, summary: 'Background removal from a photo' },
    { id: 'blender.scene', tool: 'blender', kind: 'scene', facet: 'video', gpu: true, summary: 'A still from the agent Blender script' },
  ];
}

describe('facet-search helpers', () => {
  it('normalizes accents and case', () => {
    expect(normalizeText('Subtítulos VOZ')).toBe('subtitulos voz');
    expect(normalizeText('DIAGRAMA')).toBe('diagrama');
  });

  it('matches the start of a word, never the middle', () => {
    const caps = toyCaps();
    expect(filterCapabilities(caps, 'sub', {}).map((c) => c.id)).toContain('whisper.transcribe');
    // `ack` sits inside `background`, not at a word start: no match.
    expect(filterCapabilities(caps, 'ack', {})).toHaveLength(0);
  });

  it('requires every word to match', () => {
    const caps = toyCaps();
    expect(filterCapabilities(caps, 'background photo', {}).map((c) => c.id)).toEqual(['rembg.cutout']);
    // `blender audio` matches nothing fully: the closest come back flagged
    // partial instead of an empty list.
    const close = filterEntries(searchIndex(caps), 'blender audio', {});
    expect(close.partial).toBe(true);
    expect(close.entries.map((e) => e.id).sort()).toEqual(['blender.scene', 'whisper.transcribe']);
  });

  it('treats small words as empty, in both languages', () => {
    const caps = toyCaps();
    const all = filterCapabilities(caps, '', {}).map((c) => c.id);
    for (const q of ['quiero hacer crear', 'make a do find', 'de la en', 'yo me i']) {
      expect(queryTokens(q)).toEqual([]);
      const { entries, partial } = filterEntries(searchIndex(caps), q, {});
      expect(partial).toBe(false);
      expect(entries.map((e) => e.id)).toEqual(all);
    }
    expect(queryTokens('quiero una canción')).toEqual(['cancion']);
  });

  it('weighs id, tool and first-clause words above the rest', () => {
    const caps: FacetCapability[] = [
      { id: 'zzz.rest', tool: 'zzz', kind: 'k', facet: 'f', summary: 'A calm pond: qux swims here' },
      { id: 'qux.first', tool: 'qux', kind: 'k', facet: 'f', summary: 'qux at dawn' },
    ];
    expect(filterCapabilities(caps, 'qux', {}).map((c) => c.id)).toEqual(['qux.first', 'zzz.rest']);
  });

  it('weighs a typed word above its synonym', () => {
    const caps: FacetCapability[] = [
      { id: 'aaa.syn', tool: 'aaa', kind: 'k', facet: 'f', summary: 'A photo of the sea' },
      { id: 'bbb.direct', tool: 'bbb', kind: 'k', facet: 'f', summary: 'A foto of the sea' },
    ];
    // `foto` is typed: the literal match outranks the synonym expansion.
    expect(filterCapabilities(caps, 'foto', {}).map((c) => c.id)).toEqual(['bbb.direct', 'aaa.syn']);
  });

  it('marks closest matches, and stays empty only with zero matches', () => {
    const entries = searchIndex(toyCaps());
    expect(filterEntries(entries, 'xyzzy', {})).toEqual({ entries: [], partial: false });
    const close = filterEntries(entries, 'blender audio', {});
    expect(close.partial).toBe(true);
    expect(close.entries.length).toBeGreaterThan(0);
  });

  it('ignores filler words in Spanish and English', () => {
    const caps = toyCaps();
    expect(filterCapabilities(caps, 'removal of the background', {}).map((c) => c.id)).toEqual([
      'rembg.cutout',
    ]);
  });

  it('takes the plain name from the summary first clause', () => {
    expect(plainName('2D plan from an ezdxf script: DXF with an audit, SVG and PNG views')).toBe(
      '2D plan from an ezdxf script',
    );
    expect(plainName('Convert a whisper sidecar into a validated SRT file.')).toBe(
      'Convert a whisper sidecar into a validated SRT file',
    );
    expect(plainName('Sound effect or foley cue, at most 30 s.')).toBe(
      'Sound effect or foley cue, at most 30 s',
    );
  });

  it('keeps the structured data complete: every capability stays findable', () => {
    expect(caps.length).toBeGreaterThan(0);
    expect(filterCapabilities(caps, '', {}).map((c) => c.id).sort()).toEqual(
      caps.map((c) => c.id).sort(),
    );
  });
});

describe('facet-search synonyms', () => {
  const esForms: Array<[string, string]> = [
    ['subtitles', 'subtitulos'],
    ['transcribe', 'transcribir'],
    ['voice', 'voz'],
    ['narration', 'narracion'],
    ['clone', 'clonar'],
    ['music', 'musica'],
    ['sound effect', 'sonido'],
    ['noise', 'ruido'],
    ['thumbnail', 'miniatura'],
    ['illustration', 'ilustracion'],
    ['photo', 'foto'],
    ['background', 'fondo'],
    ['upscale', 'escalar'],
    ['restore', 'restaurar'],
    ['animation', 'animacion'],
    ['clip', 'recorte'],
    ['3d', 'modelo'],
    ['floor plan', 'plano'],
    ['chart', 'grafico'],
    ['diagram', 'diagrama'],
    ['map', 'mapa'],
    ['slides', 'diapositiva'],
    ['pdf', 'documento'],
    ['table', 'tabla'],
    ['post', 'publicar'],
    ['schedule', 'borrador'],
    ['convert', 'convertir'],
  ];

  it.each(esForms)('covers %s with the Spanish form %s', (term, es) => {
    const key = normalizeText(term);
    expect(SYNONYMS[key]).toBeDefined();
    expect(SYNONYMS[key]).toContain(normalizeText(es));
  });

  it('sends schedule to draft and plan', () => {
    expect(SYNONYMS['schedule']).toContain('draft');
    expect(SYNONYMS['schedule']).toContain('borrador');
    expect(SYNONYMS['schedule']).toContain('plan');
  });

  it('does not treat quitar and eliminar as noise words', () => {
    expect(SYNONYMS['quitar']).toBeDefined();
    expect(SYNONYMS['quitar']).not.toContain('ruido');
    expect(SYNONYMS['quitar']).not.toContain('noise');
    expect(SYNONYMS['ruido']).toContain('noise');
    expect(SYNONYMS['ruido']).not.toContain('quitar');
    expect(SYNONYMS['ruido']).not.toContain('eliminar');
  });

  it('lets common words reach capabilities through synonyms', () => {
    // `remove` is not a prefix of `removal`, yet the query must match.
    expect(filterCapabilities(toyCaps(), 'remove background', {}).map((c) => c.id)).toEqual([
      'rembg.cutout',
    ]);
  });
});

describe('facet-search filters and counts', () => {
  it('combines search with the facet and runtime filters', () => {
    const caps = toyCaps();
    expect(filterCapabilities(caps, '', { facet: 'voice' }).map((c) => c.id)).toEqual([
      'whisper.transcribe',
    ]);
    expect(filterCapabilities(caps, '', { gpu: 'gpu' }).map((c) => c.id)).toEqual(['blender.scene']);
    expect(filterCapabilities(caps, '', { gpu: 'cpu' }).map((c) => c.id)).toEqual([
      'rembg.cutout',
      'whisper.transcribe',
    ]);
    expect(filterCapabilities(caps, 'blender', { gpu: 'cpu' })).toHaveLength(0);
  });

  it('counts follow the search and the other filter', () => {
    const caps = toyCaps();
    const { counts, total } = countByFacet(caps, '', 'all');
    expect(total).toBe(3);
    expect(counts).toEqual({ image: 1, video: 1, voice: 1 });
    // GPU-only: the voice and image rows drop out of every facet count.
    expect(countByFacet(caps, '', 'gpu').total).toBe(1);
    expect(countByGpu(caps, '', 'all')).toEqual({ all: 3, cpu: 2, gpu: 1 });
    expect(countByGpu(caps, 'blender', 'all')).toEqual({ all: 1, cpu: 0, gpu: 1 });
  });
});

describe('facet-search URL state', () => {
  it('reads ?q=, ?facet= and ?gpu=, and opens #facet-<name> groups', () => {
    expect(readStateFromUrl('?q=voz&facet=voice&gpu=gpu', ['voice', 'image'], '')).toEqual({
      q: 'voz',
      facet: 'voice',
      gpu: 'gpu',
      openFacet: null,
    });
    expect(readStateFromUrl('', ['voice', 'image'], '#facet-image')).toEqual({
      q: '',
      facet: 'all',
      gpu: 'all',
      openFacet: 'image',
    });
    // Unknown facets and runtimes fall back instead of filtering everything out.
    expect(readStateFromUrl('?facet=nope&gpu=tpu', ['voice'], '').facet).toBe('all');
    expect(readStateFromUrl('?facet=nope&gpu=tpu', ['voice'], '').gpu).toBe('all');
  });

  it('writes the state back, omitting defaults', () => {
    expect(writeStateToUrl({ q: '', facet: 'all', gpu: 'all' })).toBe('');
    expect(writeStateToUrl({ q: 'voz clonada', facet: 'all', gpu: 'all' })).toBe('?q=voz+clonada');
    expect(writeStateToUrl({ q: '', facet: 'voice', gpu: 'cpu' })).toBe('?facet=voice&gpu=cpu');
  });
});

describe('facet-search everyday words against the live registry', () => {
  const everyday: Array<[string, string, 'en' | 'es']> = [
    ['subtítulos', 'whisper-subs.subtitles', 'es'],
    ['subtítulos para un video', 'video-ops.burn-subs', 'es'],
    ['quitar ruido', 'deepfilter.enhance', 'es'],
    ['clonar mi voz', 'voicestudio.clone', 'es'],
    ['ampliar una foto', 'upscale.enhance', 'es'],
    ['quitar el fondo', 'rembg.cutout', 'es'],
    ['quiero una canción', 'acestep.bed', 'es'],
    ['plano de casa', 'cad.drawing', 'es'],
    ['video de una imagen', 'comfy.clip', 'es'],
    ['publicar en linkedin', 'linkedin.post', 'es'],
    ['pasar audio a texto', 'whisper.transcribe', 'es'],
    ['diapositivas', 'deck.slides', 'es'],
    ['make a logo move', 'svganim.bake', 'en'],
    ['turn a photo into a video', 'comfy.clip', 'en'],
    ['upscale a picture', 'upscale.enhance', 'en'],
    ['read a pdf', 'docling.extract', 'en'],
  ];

  it.each(everyday)('puts %s on %s for "%s"', (query, want, lang) => {
    const labels = lang === 'es' ? labelsEs : labelsEn;
    const top3 = filterCapabilities(caps, query, { labels }).slice(0, 3).map((c) => c.id);
    expect(top3).toContain(want);
  });
});

describe('facet-search ranked checks against the live registry', () => {
  const cases: Array<[string, string, 'en' | 'es']> = [
    ['subtitles', 'whisper-subs.subtitles', 'en'],
    ['remove background', 'rembg.cutout', 'en'],
    ['floor plan', 'cad.drawing', 'en'],
    ['sound effect', 'earshot.sfx', 'en'],
    ['upscale', 'upscale.enhance', 'en'],
    ['slides', 'deck.slides', 'en'],
    ['subtitulos', 'whisper-subs.subtitles', 'es'],
    ['clonar voz', 'voicestudio.clone', 'es'],
    ['quitar ruido', 'deepfilter.enhance', 'es'],
    ['diagrama', 'd2.diagram', 'es'],
    ['grafico', 'charts.render', 'es'],
    ['pdf tablas', 'docling.extract', 'es'],
  ];

  it.each(cases)('puts %s on %s for "%s"', (query, want, lang) => {
    const labels = lang === 'es' ? labelsEs : labelsEn;
    const top3 = filterCapabilities(caps, query, { labels }).slice(0, 3).map((c) => c.id);
    expect(top3).toContain(want);
  });
});
