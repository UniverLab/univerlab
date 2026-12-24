// The newspaper's live render for the edge: the edition (facts and lab
// classifieds) composed for one language and date, filtered by the address's
// classifieds parameters. Lives beside the middleware so both files stay
// under their line budget; the middleware passes the request's API init.

import {
  otdUrl,
  todayEditionHtml,
  todayEditionMarkdown,
  type TodayLang,
} from '../src/lib/today-edition';
import { buildPool } from '../src/lib/science-filter';
import { entriesUpTo, loadEntries } from '../src/lib/lab-feed';
import { labPageHtml, labPageHtml2, labPageMarkdown } from '../src/lib/lab-page';
import { fetchFoundingLeft } from '../src/lib/founding-spots';
import { NO_LAB_QUERY, type LabQuery } from '../src/lib/lab-query';

/** Both public reads for the newspaper, in parallel, rendered for `lang`.
 *  Rejects on any failure — the caller's catch is what degrades to the
 *  static page. The Wikipedia read carries the project's User-Agent and is
 *  edge-cached one hour per language and day; the lab read reuses the API
 *  policy. Both share one 3 s deadline. Page 2 (the logbook) does not depend
 *  on the edition's date: any edition prints the same logbook. */
export async function liveTodayEdition(
  lang: TodayLang,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
  date: Date,
  init: RequestInit | undefined,
  query: LabQuery = NO_LAB_QUERY,
): Promise<{ html: string; labHtml: string; lab2Html: string; markdown: string }> {
  // Both reads run together: the shared 3 s deadline must not be spent twice,
  // and a slow Wikipedia response must not push the lab mail past it.
  const otd = fetchImpl(otdUrl(lang, date), {
    headers: { 'User-Agent': 'UniverLab/1.0 (https://univerlab.org)' },
    cf: { cacheTtl: 3600, cacheEverything: true },
    signal,
  } as RequestInit).then((res) => {
    if (!res.ok) throw new Error(`otd ${res.status}`);
    return res.json() as Promise<Parameters<typeof buildPool>[0]>;
  });
  const entries = loadEntries({ fetchImpl, init, signal }).catch(() => null);
  const founding = fetchFoundingLeft(fetchImpl).catch(() => null);
  const [data, labEntries, foundingLeft] = await Promise.all([otd, entries, founding]);
  // An old edition prints only the news it could have carried.
  const lab = entriesUpTo(labEntries ?? [], date);
  const unavailable = labEntries === null;
  const feed = { facts: buildPool(data, lang), lab };
  return {
    html: todayEditionHtml(feed, lang, date),
    labHtml: labPageHtml(lab, lang, { unavailable, foundingLeft, query }),
    lab2Html: labPageHtml2(lab, lang, { unavailable, foundingLeft, query }),
    markdown: `${todayEditionMarkdown(feed, lang, date)}\n${labPageMarkdown(lab, lang, { unavailable, foundingLeft })}\n`,
  };
}
