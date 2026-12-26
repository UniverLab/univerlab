// Search-answer copy (English) — split out of en.ts like the starter prompts.
// Read by `answerSearch` in src/lib/search-index.ts; `{n}` is filled in there.
export interface SearchCopy {
  title: string;
  howToAsk: string;
  truncated: string;
  none: string;
  seeLlms: string;
  unavailable: string;
}

export const enSearchCopy: SearchCopy = {
  title: 'Search results',
  howToAsk:
    'Ask with `?q=` and the words to find, for example `/.well-known/search?q=roadmap`. ' +
    'Optional `lang=en` or `lang=es` keeps one language. The same query works as a `QUERY` ' +
    'request with a `text/plain` body or a `{"q": "..."}` JSON body.',
  truncated: 'Only the first {n} different words were used.',
  none: 'Nothing was found for this query.',
  seeLlms: 'What the lab publishes is listed at https://univerlab.org/llms.txt.',
  unavailable:
    'The search index is not available right now. Try again in a minute, or read https://univerlab.org/llms.txt.',
};
