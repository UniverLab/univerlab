/**
 * The Astro side of the articles: the collection read through the same checks
 * as the node-safe module (`articles.ts`). Every page that lists articles goes
 * through `publishedArticles`, so a broken article fails the first build that
 * touches it (the footer runs on every page).
 */
import { getCollection, type CollectionEntry } from 'astro:content';
import {
  checkArticlePairs,
  compareArticles,
  type ArticleData,
  type ArticleLang,
  type ArticleSource,
} from './articles';

export interface ArticleItem {
  slug: string;
  lang: ArticleLang;
  data: ArticleData;
  entry: CollectionEntry<'articles'>;
}

/** Every language file of the collection, checked as pairs (drafts included). */
export async function allArticles(): Promise<ArticleItem[]> {
  const entries = await getCollection('articles');
  const items: ArticleItem[] = entries.map((entry) => {
    const [slug, lang] = entry.id.split('/');
    return { slug, lang: lang as ArticleLang, data: entry.data as ArticleData, entry };
  });
  const sources: ArticleSource[] = items.map(({ slug, lang, data }) => ({ slug, lang, data }));
  checkArticlePairs(sources);
  return items;
}

/** The published (`draft: false`) articles in one language, in index order. */
export async function publishedArticles(lang: ArticleLang): Promise<ArticleItem[]> {
  return (await allArticles())
    .filter((a) => a.lang === lang && !a.data.draft)
    .sort(compareArticles);
}

/** The published articles in one language whose `tool` is the given experiment id. */
export async function articlesForTool(tool: string, lang: ArticleLang): Promise<ArticleItem[]> {
  return (await publishedArticles(lang)).filter((a) => a.data.tool === tool);
}

/**
 * `getStaticPaths` for `/articles/[...path]` in one language: the index plus
 * one page per published article. With no published article it returns nothing,
 * so neither the index nor any article page is built.
 */
export async function articleRoutes(lang: ArticleLang) {
  const list = await publishedArticles(lang);
  if (list.length === 0) return [];
  return [
    { params: { path: undefined }, props: { list } },
    ...list.map((article) => ({ params: { path: article.slug }, props: { article, list } })),
  ];
}
