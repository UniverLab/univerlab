// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import docsMdLinks from './src/plugins/docs-md-links.ts';
import docsLastUpdated from './src/plugins/docs-last-updated.ts';
import { sitemapSerializeWithReleases } from './src/lib/sitemap-lastmod.ts';

/**
 * Pages that must not be advertised to crawlers. Both spellings of each path:
 * `trailingSlash: 'ignore'` means the sitemap can carry either form, and the
 * sitemap's i18n block also lists the locale alternates.
 */
const SITEMAP_EXCLUDED = new Set([
  '/admin',
  '/admin/',
  '/es/admin',
  '/es/admin/',
  '/admin/whatsapp',
  '/admin/whatsapp/',
  '/es/admin/whatsapp',
  '/es/admin/whatsapp/',
  '/newspaper',
  '/newspaper/',
  '/es/newspaper',
  '/es/newspaper/',
  '/logbook',
  '/logbook/',
  '/es/logbook',
  '/es/logbook/',
  '/audits',
  '/audits/',
  '/audit-shell',
  '/audit-shell/',
  // Signing pages are private capabilities: the shell only ever renders at
  // request time, and the owner's console sits behind Cloudflare Access.
  '/sign-shell',
  '/sign-shell/',
  '/es/sign-shell',
  '/es/sign-shell/',
  '/sign/owner',
  '/sign/owner/',
  '/es/sign/owner',
  '/es/sign/owner/',
  // The Novena gift page is `noindex` (the guide is the gift of whoever
  // writes to WhatsApp): a noindex URL in the sitemap is an "Excluded by
  // noindex" error, so the two move together, like the newspaper.
  '/novena',
  '/novena/',
  '/es/novena',
  '/es/novena/',
]);

export default defineConfig({
  trailingSlash: 'ignore',
  site: 'https://univerlab.org',
  markdown: {
    shikiConfig: {
      // Fixed dark editor theme for code blocks: keeps high contrast on both
      // light and dark circadian pages and provides colourful syntax highlighting.
      theme: 'github-dark',
    },
    // Sätteri is Astro 7's default processor, but it has to be named here to
    // take a plugin. The docs collections render sibling repos' markdown
    // verbatim, so their relative `foo.md` links would 404 on the site; the
    // second plugin adds the git-dated "Last updated" line under each docs
    // `<h1>` (see src/plugins/docs-last-updated.ts).
    processor: satteri({ hastPlugins: [docsMdLinks, docsLastUpdated] }),
  },
  i18n: {
    locales: ['en', 'es'],
    defaultLocale: 'en',
    routing: { prefixDefaultLocale: false },
  },
  // Prefetch internal links on hover for snappier navigation.
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  integrations: [
    sitemap({
      i18n: {
        defaultLocale: 'en',
        locales: { en: 'en', es: 'es' },
      },
      // Only URLs that answer 200 as indexable HTML belong in the sitemap.
      // `/newspaper/` and `/es/newspaper/` render a heading plus a client-side fetch of
      // Wikipedia's feed — nothing indexable at build time, which is what Google
      // reported as a Soft 404 — so they are `noindex` in BaseLayout and are
      // dropped here too. `/logbook/` and `/es/logbook/` are conditional in the
      // same way: when the build-time announcements read holds no entries the
      // pages are shells the edge fills, and they answer `noindex` — and the
      // sitemap filter cannot know the build outcome, so they are dropped here
      // unconditionally. A noindex URL in the sitemap is a reported
      // "Excluded by noindex" error, so the two must move together. Redirects
      // never build an HTML file, hence nothing else to exclude. Real
      // verification (every `<loc>` maps to a non-noindex file) lives in
      // scripts/check-seo.ts, which sees `dist/` where this filter cannot.
      filter: (page) => {
        const { pathname } = new URL(page);
        return !SITEMAP_EXCLUDED.has(pathname);
      },
      // `lastmod` only on the covered pages (home + experiment landings, both
      // locales), each dated by its own page file's last commit — see
      // src/lib/sitemap-lastmod.ts. Everything else keeps no date.
      serialize: sitemapSerializeWithReleases,
    }),
  ],
});
