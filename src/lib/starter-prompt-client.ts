// Starter-prompt copy buttons: same morphing check and funnel event as
// the install command, plus a fallback for denied clipboards.
//
// Every `[data-starter-prompt]` block carries the prompt in its `code` and
// a `.copy` button reusing the install plate's styles. On success the button
// morphs to a check for `COPY_DONE_MS` and reports `copy_install` with
// `kind: 'prompt'`, so the funnel can tell prompt copies apart from
// install-command copies. When the clipboard write fails (non-secure
// context, denied permission), the prompt text is selected instead — the
// reader copies by hand, and the button never shows a check it didn't earn.
import { COPY_DONE_MS, setCopyState } from './copy-morph';
import { reportEvent } from './campaign';

/** Wire every starter-prompt copy button under `root` (default: document). */
export function bindStarterPromptCopy(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-starter-prompt]').forEach((box) => {
    const code = box.querySelector<HTMLElement>('code');
    const copy = box.querySelector<HTMLButtonElement>('.copy');
    copy?.addEventListener('click', async () => {
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code.textContent || '');
        // Aggregate funnel action: never blocks copy, never throws.
        try {
          reportEvent('copy_install', {
            tool: box.getAttribute('data-tool') || '',
            kind: 'prompt',
          });
        } catch {}
        copy.classList.add('done');
        setCopyState(copy, true);
        setTimeout(() => {
          copy.classList.remove('done');
          setCopyState(copy, false);
        }, COPY_DONE_MS);
      } catch {
        // Clipboard unavailable or denied — select the prompt so the
        // reader can copy it by hand. No check, no funnel event: nothing
        // was copied.
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    });
  });
}
