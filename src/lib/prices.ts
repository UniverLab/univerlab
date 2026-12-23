/**
 * Workbench prices — the single origin for every price the site shows.
 *
 * The numbers live here and nowhere else: the i18n dictionaries compose
 * their visible price lines from these values, the Workbench views feed
 * them to the schema builder, and the jest suite fails if any visible
 * price differs from this origin. A price change edits these rows;
 * no page, dictionary or test carries its own copy of a number.
 *
 * `usd` is the canonical dollar figure; `cop` is the Colombia figure in
 * pesos (no decimals — every current price is exact to the peso).
 *
 * There is one audit: isolated copy, dedicated page, PDF report, private
 * evidence repository with checksums, and one verification pass within
 * 6 months. Its figure is a starting price; the scope sets the final one.
 */
export const PRICES = {
  consultation: { usd: 45, cop: 150_000 },
  agents: { usd: 780, cop: 3_000_000 },
  audit: { usd: 400, cop: 1_500_000 },
} as const;

export type Prices = typeof PRICES;
export type PriceKey = keyof Prices;

/** Thousands grouping for a peso figure: en `3,000,000`, es `3.000.000`. */
export function formatCop(n: number, lang: 'en' | 'es'): string {
  const sep = lang === 'es' ? '.' : ',';
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/** Dollar figure as shown: `USD 45` — identical in both languages. */
export function usd(n: number): string {
  return `USD ${n}`;
}
