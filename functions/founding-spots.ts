// The founding offer is retired: the Workbench pages carry no founding
// slot anymore, so the edge answers every page untouched. The exports stay
// with their signatures so the middleware and the announcements plumbing
// that still reference them do not change. Never throws: every failure
// answers the static page untouched.

export type FoundingLang = 'en' | 'es';

/** The workbench pages that once carried the founding offer, in either
 *  language, with or without a trailing slash. Slugs below them never
 *  match. Kept so the middleware route table does not change. */
export function foundingRoute(pathname: string): FoundingLang | null {
  const m = /^\/(es\/)?workbench(\/audits)?\/?$/.exec(pathname);
  if (!m) return null;
  return m[1] ? 'es' : 'en';
}

/** No founding slot exists in the pages anymore: the HTML passes through
 *  unchanged whatever the live count is. */
export function fillFoundingHtml(html: string, _lang: FoundingLang, _left: number | null): string {
  return html;
}

/** `next()` the page, then answer it untouched: there is no founding slot
 *  to fill. Answers the static response untouched on any failure. */
export async function rewriteFoundingSpots(
  res: Response,
  _lang: FoundingLang,
  _fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  return res;
}
