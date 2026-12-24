import { classifiedsHtml, type Entry } from '../lib/lab-page';
import { paintLabEdition } from '../lib/lab-page-client';
import { parseLabQuery } from '../lib/lab-query';

const at = (id: string, date: string, type: string, topic = 'canopy'): Entry => ({
  id,
  date,
  title: `Title ${id}`,
  body: `${id} body.`,
  type,
  topic,
  link: null,
});

const rows: Entry[] = [
  at('tex-launch', '2026-12-08T10:00:00.000Z', 'launch', 'letria'),
  at('canopy-update', '2026-12-17T10:00:00.000Z', 'update', 'canopy'),
  at('canopy-note', '2026-12-10T10:00:00.000Z', 'note', 'canopy'),
];

const kicker = (html: string): string => /<p class="lead-kicker">([^<]*)<\/p>/.exec(html)?.[1] ?? '';
const leadTitle = (html: string): string => /class="log-entry display-notice[^"]*"[\s\S]*?<h3[^>]*>([^<]*)<\/h3>/.exec(html)?.[1] ?? '';

describe('classifiedsHtml lead and kicker', () => {
  it('leads with the newest entry of any type, kicked "Latest news" when it is not a launch', () => {
    const { page1 } = classifiedsHtml(rows, 'en');
    expect(leadTitle(page1)).toBe('Title canopy-update');
    expect(kicker(page1)).toBe('Latest news');
  });

  it('kicks a launch that leads as "Latest launch"', () => {
    const { page1 } = classifiedsHtml([at('only-launch', '2026-12-08T10:00:00.000Z', 'launch')], 'en');
    expect(kicker(page1)).toBe('Latest launch');
  });

  it('puts the letter entry first and kicks it "From your letter" when it is not the newest', () => {
    const { page1 } = classifiedsHtml(rows, 'en', { query: parseLabQuery('?entry=tex-launch') });
    expect(leadTitle(page1)).toBe('Title tex-launch');
    expect(kicker(page1)).toBe('From your letter');
  });

  it('kicks the letter entry as the usual lead when it is the newest of all', () => {
    const { page1 } = classifiedsHtml(rows, 'en', { query: parseLabQuery('?entry=canopy-update') });
    expect(kicker(page1)).toBe('Latest news');
  });

  it('gives Spanish kickers in Spanish', () => {
    const { page1 } = classifiedsHtml(rows, 'es', { query: parseLabQuery('?entry=tex-launch') });
    expect(kicker(page1)).toBe('De tu carta');
  });

  it('filters by the address and keeps the rest of the order', () => {
    const { page1 } = classifiedsHtml(rows, 'en', { query: parseLabQuery('?topic=letria') });
    expect(page1).toContain('Title tex-launch');
    expect(page1).not.toContain('Title canopy-note');
  });
});

describe('browser fallback with the same address', () => {
  it('fills the lab pages with the letter entry first and the same kicker as the edge', () => {
    document.body.innerHTML = '<div id="lab-body"></div><div id="lab2-body"></div>';
    paintLabEdition(document, rows, 'en', { query: parseLabQuery('?entry=tex-launch') });
    const page2 = document.getElementById('lab-body')?.innerHTML ?? '';
    expect(page2).toContain('Title tex-launch');
    expect(kicker(page2)).toBe('From your letter');
    const first = /Title ([\w-]+)/.exec(page2)?.[1];
    expect(first).toBe('tex-launch');
  });
});
