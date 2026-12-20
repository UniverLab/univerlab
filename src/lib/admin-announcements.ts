// The control-room announcements client: the roadmap table (title, state,
// summary, entries roll-up) with schedule / publish / retract per row.
// Every string rides in the page dataset so both languages share this
// module; every row is built with textContent, never innerHTML, because
// titles ride in from the worker. The client never sees the worker token:
// it calls the same-origin proxy, which injects the credential from the env.
import { isPublishable, type PanelRoadmapItem } from './admin/announcement-items';

export interface AdminAnnouncementsStrings {
  announcementsEmpty: string;
  thTitle: string;
  thState: string;
  thEntries: string;
  thActions: string;
  entriesLine: string;
  schedule: string;
  publishAnn: string;
  retract: string;
  confirmRetract: string;
  ownerOkLabel: string;
  draftTitle: string;
  draftBody: string;
  needsOwnerOk: string;
  alreadyPublished: string;
  publishedOk: string;
  scheduledOk: string;
  retractedOk: string;
  loadError: string;
  actionNetwork: string;
  actionFailed: string;
  actionMissing: string;
}

/** The publish button stays dead while the item links an entry — the same
 *  rule the proxy enforces server-side before writing. */
export function publishDisabledFor(item: Pick<PanelRoadmapItem, 'entries'>): boolean {
  return !isPublishable(item);
}

/** One entries cell: `{n} entries · last {date}`, or the bare count. */
export function entriesLineFor(
  template: string,
  item: Pick<PanelRoadmapItem, 'entries'>
): string {
  const count = item.entries?.count ?? 0;
  const last = item.entries?.last_date ?? '';
  return template.split('{n}').join(String(count)).split('{date}').join(last);
}

function fill(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(v);
  return out;
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isItem(value: unknown): value is PanelRoadmapItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>)['id'] === 'string'
  );
}

/** Wire the announcements section. Bails without throwing when absent. */
export function initAdminAnnouncements(s: AdminAnnouncementsStrings): void {
  const section = document.getElementById('admin-announcements');
  const list = document.getElementById('admin-announcements-rows');
  if (!section || !list) return;
  const error = document.getElementById('admin-announcements-error');
  const empty = document.getElementById('admin-announcements-empty');
  const preview = document.getElementById('admin-announcements-preview');

  const say = (text: string): void => {
    if (error) {
      error.textContent = text;
      error.hidden = text === '';
    }
  };

  const noteFor = (res: Response, data: Record<string, unknown> | null): string => {
    if (res.status === 404) return s.actionMissing;
    const code = typeof data?.['error'] === 'string' ? (data['error'] as string) : '';
    if (code === 'already_published') return s.alreadyPublished;
    if (code === 'needs_owner_ok') return s.needsOwnerOk;
    return fill(s.actionFailed, { status: String(res.status) });
  };

  const act = async (payload: Record<string, unknown>): Promise<boolean> => {
    let res: Response;
    try {
      res = await fetch('/api/admin-announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {
      say(s.actionNetwork);
      return false;
    }
    if (!res.ok) {
      say(noteFor(res, await readJson(res)));
      return false;
    }
    say('');
    return true;
  };

  const renderPreview = (item: PanelRoadmapItem, onConfirm: (ok: boolean, draft: { title: string; body: string }) => void): void => {
    if (!preview) {
      onConfirm(false, { title: '', body: '' });
      return;
    }
    preview.textContent = '';
    preview.hidden = false;
    const heading = document.createElement('h3');
    heading.textContent = fill(s.draftTitle, { title: item.title });
    const summary = document.createElement('p');
    summary.textContent = fill(s.draftBody, { summary: item.summary ?? '' });
    const label = document.createElement('label');
    label.className = 'admin-owner-ok';
    const check = document.createElement('input');
    check.type = 'checkbox';
    const checkText = document.createElement('span');
    checkText.textContent = s.ownerOkLabel;
    label.append(check, checkText);
    const row = document.createElement('p');
    row.className = 'admin-upload-buttons';
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'sign-btn';
    confirm.textContent = s.publishAnn;
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'sign-btn-secondary';
    cancel.textContent = '×';
    cancel.setAttribute('aria-label', 'close');
    const err = document.createElement('p');
    err.className = 'admin-note';
    const close = (): void => {
      preview.textContent = '';
      preview.hidden = true;
    };
    confirm.addEventListener('click', () => {
      if (!check.checked) {
        err.textContent = s.needsOwnerOk;
        return;
      }
      const titleInput = preview.querySelector('[data-draft-title]') as HTMLInputElement | null;
      const bodyInput = preview.querySelector('[data-draft-body]') as HTMLTextAreaElement | null;
      const draft = {
        title: titleInput?.value.trim() ?? item.title,
        body: bodyInput?.value.trim() ?? item.summary ?? '',
      };
      close();
      onConfirm(true, draft);
    });
    cancel.addEventListener('click', () => {
      close();
      onConfirm(false, { title: '', body: '' });
    });
    const titleField = document.createElement('input');
    titleField.type = 'text';
    titleField.value = item.title;
    titleField.setAttribute('data-draft-title', '');
    const bodyField = document.createElement('textarea');
    bodyField.value = item.summary ?? '';
    bodyField.setAttribute('data-draft-body', '');
    preview.append(heading, summary, titleField, bodyField, label, row, err);
    row.append(confirm, cancel);
    titleField.focus();
  };

  const renderRows = (items: PanelRoadmapItem[]): void => {
    list.textContent = '';
    if (empty) empty.hidden = items.length !== 0;
    for (const item of items) {
      const tr = document.createElement('tr');
      const title = document.createElement('td');
      if (s.thTitle) title.dataset['label'] = s.thTitle;
      title.textContent = item.title;
      const state = document.createElement('td');
      if (s.thState) state.dataset['label'] = s.thState;
      state.textContent = item.state;
      const entries = document.createElement('td');
      if (s.thEntries) entries.dataset['label'] = s.thEntries;
      entries.textContent = entriesLineFor(s.entriesLine, item);
      const actions = document.createElement('td');
      if (s.thActions) actions.dataset['label'] = s.thActions;
      const buttons = document.createElement('div');
      buttons.className = 'sign-row-actions admin-row-actions';
      const note = document.createElement('p');
      note.className = 'admin-note';

      const schedule = document.createElement('button');
      schedule.type = 'button';
      schedule.className = 'sign-row-action';
      schedule.textContent = s.schedule;
      schedule.addEventListener('click', () => {
        void (async () => {
          const ok = await act({ action: 'schedule', roadmap_id: item.id });
          note.textContent = ok ? s.scheduledOk : note.textContent;
          if (ok) void load();
        })();
      });

      const publish = document.createElement('button');
      publish.type = 'button';
      publish.className = 'sign-row-action admin-publish';
      publish.textContent = s.publishAnn;
      publish.disabled = publishDisabledFor(item);
      if (publish.disabled) publish.title = s.alreadyPublished;
      publish.addEventListener('click', () => {
        renderPreview(item, (ok, draft) => {
          if (!ok) return;
          void (async () => {
            const done = await act({
              action: 'publish',
              roadmap_id: item.id,
              title: draft.title,
              body: draft.body,
              title_es: draft.title,
              body_es: draft.body,
              owner_ok: true,
            });
            note.textContent = done ? s.publishedOk : note.textContent;
            if (done) void load();
          })();
        });
      });

      const retract = document.createElement('button');
      retract.type = 'button';
      retract.className = 'sign-row-action admin-remove';
      retract.textContent = s.retract;
      retract.addEventListener('click', () => {
        if (!retract.dataset['armed']) {
          retract.dataset['armed'] = '1';
          retract.textContent = fill(s.confirmRetract, { title: item.title });
          return;
        }
        void (async () => {
          // Prefer removing the linked entry (it stays live in the feed
          // otherwise); without a known entry id, archive the item itself.
          const done = await act({
            action: 'retract',
            roadmap_id: item.id,
            entry_id: item.entries.last_id ?? undefined,
          });
          note.textContent = done ? s.retractedOk : note.textContent;
          if (done) void load();
        })();
      });

      buttons.append(schedule, publish, retract);
      actions.append(buttons, note);
      tr.append(title, state, entries, actions);
      list.appendChild(tr);
    }
  };

  const load = async (): Promise<void> => {
    let res: Response;
    try {
      res = await fetch('/api/admin-announcements');
    } catch {
      say(s.loadError);
      return;
    }
    if (!res.ok) {
      say(s.loadError);
      return;
    }
    const data = await readJson(res);
    const items = Array.isArray(data?.['items']) ? (data['items'] as unknown[]) : null;
    if (!items || !items.every(isItem)) {
      say(s.loadError);
      return;
    }
    say('');
    renderRows(items as PanelRoadmapItem[]);
  };

  // The worker fans published entries to SSE and the Atom feed at once, so
  // one refresh on any roadmap event keeps this table honest.
  const sourceUrl = section.dataset['sse'] ?? '';
  if (sourceUrl !== '' && typeof EventSource !== 'undefined') {
    try {
      const source = new EventSource(sourceUrl);
      source.addEventListener('roadmap', () => void load());
      source.addEventListener('entry', () => void load());
    } catch {
      // A dead stream leaves the table as last loaded; actions re-read anyway.
    }
  }

  void load();
}
