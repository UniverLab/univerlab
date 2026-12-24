// The "Canopy in use" block of the admin panel: the three numbers and the
// version shares from `canopyReads` in /api/admin-analytics. The labels ride
// in the block's data attributes (set by the page from the admin dictionary),
// so this module serves both languages unchanged.

export interface CanopyReadsPayload {
  ok?: unknown;
  busiestHour?: unknown;
  averagePerHour?: unknown;
  versions?: unknown;
}

/** The block's text, one field per data attribute. */
export interface CanopyReadsLabels {
  title: string;
  busiest: string;
  average: string;
  versions: string;
  note: string;
  unavailable: string;
}

/** Reads the labels from the block's dataset (data-canopy-title, …). */
export function canopyLabelsOf(el: HTMLElement): CanopyReadsLabels {
  const d = el.dataset;
  return {
    title: d['canopyTitle'] ?? '',
    busiest: d['canopyBusiest'] ?? '',
    average: d['canopyAverage'] ?? '',
    versions: d['canopyVersions'] ?? '',
    note: d['canopyNote'] ?? '',
    unavailable: d['canopyUnavailable'] ?? '',
  };
}

function row(doc: Document, label: string, value: string): HTMLElement {
  const p = doc.createElement('p');
  const b = doc.createElement('strong');
  b.textContent = label;
  p.append(b, ` ${value}`);
  return p;
}

/** Fills the block. `ok` false (or any missing part) shows the unavailable
 *  notice and nothing else: never zeros for a failed query. */
export function renderCanopyReads(el: HTMLElement | null, data: unknown, labels: CanopyReadsLabels): void {
  if (!el) return;
  const doc = el.ownerDocument;
  const canopy =
    data && typeof data === 'object' ? ((data as Record<string, unknown>)['canopyReads'] as CanopyReadsPayload) : null;
  el.replaceChildren();
  el.hidden = false;

  const h = doc.createElement('h3');
  h.textContent = labels.title;
  el.append(h);

  if (!canopy || typeof canopy !== 'object' || canopy.ok !== true) {
    const p = doc.createElement('p');
    p.textContent = labels.unavailable;
    el.append(p);
    return;
  }

  el.append(
    row(doc, `${labels.busiest}:`, String(Number(canopy.busiestHour) || 0)),
    row(doc, `${labels.average}:`, (Number(canopy.averagePerHour) || 0).toFixed(1)),
  );

  const versions = Array.isArray(canopy.versions) ? (canopy.versions as Record<string, unknown>[]) : [];
  if (versions.length > 0) {
    const h4 = doc.createElement('h4');
    h4.textContent = labels.versions;
    const ul = doc.createElement('ul');
    for (const v of versions) {
      const li = doc.createElement('li');
      li.textContent = `${String(v['version'] ?? '')} — ${(Number(v['share']) || 0).toFixed(1)}%`;
      ul.append(li);
    }
    el.append(h4, ul);
  }

  const note = doc.createElement('p');
  note.className = 'admin-note';
  note.textContent = labels.note;
  el.append(note);
}
