/**
 * The `agent:*` entries that announce the site search (`/.well-known/search`).
 * One source for the four head tags (BaseLayout) and the Markdown twins'
 * front matter (scripts/build-md.ts), so the two cannot drift.
 */
export const AGENT_SEARCH = {
  instructions:
    'Search the whole UniverLab site with one request: GET the endpoint with q set to the words, optional lang=en or lang=es. Answers in Markdown, best first.',
  endpoint: 'https://univerlab.org/.well-known/search?q={query}',
  method: 'GET',
  documentation: 'https://univerlab.org/llms.txt',
} as const;
