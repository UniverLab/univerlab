/**
 * `get_starter_prompt` (WebMCP + `functions/mcp.ts`): the fifth tool.
 *
 * One tool id in, that tool's starter prompt out — the same entries the
 * tool pages render through `useStarterPrompts()`, read here from the same
 * `en/es-starter-prompts` modules so the surfaces can never drift. English
 * by default, Spanish on `lang: 'es'`; an unknown id answers with the valid
 * ids instead of throwing.
 */
import { starterPromptCopy as enPrompts } from '../i18n/en-starter-prompts';
import { starterPromptCopy as esPrompts } from '../i18n/es-starter-prompts';
import { buildTools, type McpTool } from '../lib/lab-tools';

const tool = (): McpTool => {
  const found = buildTools({ about: '' }).find((t) => t.name === 'get_starter_prompt');
  if (!found) throw new Error('get_starter_prompt is not registered');
  return found;
};

const IDS = Object.keys(enPrompts.prompts) as (keyof typeof enPrompts.prompts)[];

describe('get_starter_prompt registration', () => {
  it('is the fifth tool, read-only, with a closed schema', () => {
    const names = buildTools({ about: '' }).map((t) => t.name);
    expect(names).toContain('get_starter_prompt');
    expect(names).toHaveLength(6);

    const schema = tool().inputSchema as {
      type?: string;
      required?: string[];
      additionalProperties?: boolean;
    };
    expect(schema.type).toBe('object');
    expect(schema.required).toEqual(['tool']);
    expect(schema.additionalProperties).toBe(false);
    expect(tool().annotations?.readOnlyHint).toBe(true);
  });

  it('advertises the six installable ids, never quorum or astro-denoise', () => {
    expect(IDS.sort()).toEqual(
      ['canopy', 'demostage', 'facetmedia', 'ghscaff', 'gitkit', 'letria'].sort(),
    );
    expect(tool().description).toContain('canopy');
    expect(tool().description.length).toBeGreaterThan(20);
  });
});

describe('get_starter_prompt execute', () => {
  it.each(IDS)('returns the exact English prompt for %s by default', async (id) => {
    await expect(tool().execute({ tool: id })).resolves.toBe(enPrompts.prompts[id].text);
    await expect(tool().execute({ tool: id, lang: 'en' })).resolves.toBe(
      enPrompts.prompts[id].text,
    );
  });

  it.each(IDS)('returns the exact Spanish prompt for %s on lang es', async (id) => {
    await expect(tool().execute({ tool: id, lang: 'es' })).resolves.toBe(
      esPrompts.prompts[id].text,
    );
  });

  it('falls back to English for a missing or nonsense lang', async () => {
    await expect(tool().execute({ tool: 'gitkit' })).resolves.toBe(
      enPrompts.prompts.gitkit.text,
    );
    await expect(tool().execute({ tool: 'gitkit', lang: 'fr' })).resolves.toBe(
      enPrompts.prompts.gitkit.text,
    );
  });

  it('trims and lowercases the id', async () => {
    await expect(tool().execute({ tool: '  Canopy ' })).resolves.toBe(
      enPrompts.prompts.canopy.text,
    );
  });

  it('answers an unknown id with the valid ids instead of throwing', async () => {
    const md = await tool().execute({ tool: 'quorum' });
    expect(md).toContain('Unknown tool "quorum"');
    for (const id of IDS) expect(md).toContain(id);
    expect(md).not.toContain('###');

    const empty = await tool().execute({});
    expect(empty).toContain('Unknown tool ""');
    for (const id of IDS) expect(empty).toContain(id);
  });

  it('makes no network calls', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      throw new Error('must not fetch');
    }) as unknown as typeof fetch;
    const local = buildTools({ about: '', fetchImpl }).find(
      (t) => t.name === 'get_starter_prompt',
    )!;
    await expect(local.execute({ tool: 'letria' })).resolves.toBe(
      enPrompts.prompts.letria.text,
    );
    expect(calls).toEqual([]);
  });
});
