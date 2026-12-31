import { COPY_DONE_MS, setCopyState } from './copy-morph';

/**
 * Copy the facet install or capability try command behind each `.copy-btn`
 * inside `root`. On success the icon morphs to a check and the accessible name
 * reads "Copied"; when the Clipboard API is missing or the context is insecure,
 * the write rejects and the button is left untouched.
 */
export function bindFacetCopy(root: ParentNode | null): void {
  if (!root) return;
  root.querySelectorAll<HTMLButtonElement>('.copy-btn').forEach((btn) => {
    const label = btn.getAttribute('aria-label') || '';
    btn.addEventListener('click', async () => {
      const cmd = btn.getAttribute('data-cmd') || '';
      try {
        await navigator.clipboard.writeText(cmd);
      } catch {
        return;
      }
      const copied = btn.getAttribute('data-copied') || '';
      setCopyState(btn, true);
      if (copied) btn.setAttribute('aria-label', copied);
      setTimeout(() => {
        setCopyState(btn, false);
        if (label) btn.setAttribute('aria-label', label);
      }, COPY_DONE_MS);
    });
  });
}
