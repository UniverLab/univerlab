/**
 * @jest-environment node
 *
 * Every workflow and composite action must parse as YAML. GitHub rejects a
 * file that does not, and a scheduled workflow then never runs and nothing
 * else turns red.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';

const GITHUB = resolve(__dirname, '..', '..', '.github');
const workflows = readdirSync(join(GITHUB, 'workflows')).filter((f) => /\.ya?ml$/.test(f));
const actions = readdirSync(join(GITHUB, 'actions'));

describe('GitHub workflow files', () => {
  it.each(workflows)('%s parses and declares its triggers and jobs', (file) => {
    const doc = parse(readFileSync(join(GITHUB, 'workflows', file), 'utf8'));
    expect(doc).toHaveProperty('on');
    expect(Object.keys(doc.jobs).length).toBeGreaterThan(0);
  });

  it.each(actions)('the %s action parses and declares its steps', (dir) => {
    const doc = parse(readFileSync(join(GITHUB, 'actions', dir, 'action.yml'), 'utf8'));
    expect(doc.runs.steps.length).toBeGreaterThan(0);
  });
});
