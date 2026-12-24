/**
 * The "Canopy in use" block of the admin panel, in both languages: the three
 * numbers and the version shares, the unavailable notice when the canopy
 * query failed, and the note. Labels come from the admin dictionaries.
 */

import { canopyLabelsOf, renderCanopyReads } from '../lib/admin/canopy-reads-view';
import { admin as en } from '../i18n/en-admin.ts';
import { admin as es } from '../i18n/es-admin.ts';

function block(dict: Record<string, string>): HTMLElement {
  const el = document.createElement('div');
  el.hidden = true;
  el.dataset['canopyTitle'] = dict['canopyReadsTitle'];
  el.dataset['canopyBusiest'] = dict['canopyReadsBusiest'];
  el.dataset['canopyAverage'] = dict['canopyReadsAverage'];
  el.dataset['canopyVersions'] = dict['canopyReadsVersions'];
  el.dataset['canopyNote'] = dict['canopyReadsNote'];
  el.dataset['canopyUnavailable'] = dict['canopyReadsUnavailable'];
  document.body.append(el);
  return el;
}

const ok = {
  canopyReads: {
    ok: true,
    busiestHour: 30,
    averagePerHour: 2.2,
    versions: [
      { version: '1.2.0', share: 63.6 },
      { version: '1.1.0', share: 36.4 },
    ],
  },
};

describe('canopy in use block', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('shows the English labels, numbers, versions and note', () => {
    const el = block(en as unknown as Record<string, string>);
    renderCanopyReads(el, ok, canopyLabelsOf(el));
    const text = el.textContent ?? '';
    expect(el.hidden).toBe(false);
    expect(text).toContain('Canopy in use');
    expect(text).toContain('Busiest hour: 30');
    expect(text).toContain('Average per hour: 2.2');
    expect(text).toContain('Versions, last 24 hours');
    expect(text).toContain('1.2.0 — 63.6%');
    expect(text).toContain('1.1.0 — 36.4%');
    expect(text).toContain(
      'Each canopy with announcements on reads the feed once an hour. This is an estimate, and it includes our own machines.',
    );
  });

  it('shows the Spanish labels, numbers, versions and note', () => {
    const el = block(es as unknown as Record<string, string>);
    renderCanopyReads(el, ok, canopyLabelsOf(el));
    const text = el.textContent ?? '';
    expect(text).toContain('Canopy en uso');
    expect(text).toContain('Hora con más uso: 30');
    expect(text).toContain('Promedio por hora: 2.2');
    expect(text).toContain('Versiones, últimas 24 horas');
    expect(text).toContain('1.2.0 — 63.6%');
    expect(text).toContain(
      'Cada Canopy con los anuncios activados consulta el servicio una vez por hora. Es una estimación e incluye nuestros propios equipos.',
    );
  });

  it('says not available, and no numbers, when canopyReads is not ok', () => {
    for (const dict of [en, es]) {
      const el = block(dict as unknown as Record<string, string>);
      renderCanopyReads(el, { canopyReads: { ok: false } }, canopyLabelsOf(el));
      const text = el.textContent ?? '';
      expect(text).toContain(dict.canopyReadsUnavailable);
      expect(text).not.toContain('Busiest hour');
      expect(text).not.toContain('Hora con más uso');
      expect(text).not.toContain('%');
      el.remove();
    }
  });

  it('leaves the block alone when there is no element', () => {
    expect(() => renderCanopyReads(null, ok, canopyLabelsOf(document.createElement('div')))).not.toThrow();
  });
});
