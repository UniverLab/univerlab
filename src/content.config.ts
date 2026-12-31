import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { DOCS_BASES, DOCS_EXCLUDE } from './data/docs-bases';
import { ARTICLE_KINDS } from './lib/articles';

// Documentation is the single source of truth inside each experiment's repo.
// Locally we glob the sibling repositories' docs/ folders; in production this
// base would point at the checked-out repos in the build. Docs are English-only.
// Design records (DOCS_EXCLUDE) never build: docs/ is published documentation
// only, so the negations below are spread from the shared list, never literals.
const docSchema = z.object({
  // title is optional on purpose: sibling docs/ checkouts track other repos'
  // default branches, and a frontmatter-less published file must not fail the
  // landing build. Pages fall back to the entry id. See [...slug].astro.
  title: z.string().optional(),
  description: z.string().optional(),
  order: z.number().default(99),
});

const docsCollection = (base: string) =>
  defineCollection({
    loader: glob({ pattern: ['**/*.md', ...DOCS_EXCLUDE.map((p) => `!${p}`)], base }),
    schema: docSchema,
  });

// One collection per entry in DOCS_BASES, which is also what the link-rewrite
// plugin and the redirects generator read — see src/data/docs-bases.ts.
const docCollections = Object.fromEntries(
  Object.entries(DOCS_BASES).map(([id, base]) => [`docs-${id}`, docsCollection(base)]),
);

// Evergreen articles (guides, comparisons, use cases): one folder per slug with
// an `en.md` and an `es.md`. Shape is checked here; the cross-file rules (both
// languages present, matching kind/tool/dates/draft, lengths, updated >= published,
// a known tool) are checked by `checkArticlePairs` in src/lib/articles.ts.
const articleSchema = z.object({
  title: z.string(),
  description: z.string(),
  kind: z.enum(ARTICLE_KINDS),
  tool: z.string().optional(),
  published: z.coerce.date(),
  updated: z.coerce.date(),
  draft: z.boolean().default(true),
});

export const collections = {
  ...docCollections,
  articles: defineCollection({
    loader: glob({ pattern: ['*/en.md', '*/es.md'], base: './src/content/articles' }),
    schema: articleSchema,
  }),
};
