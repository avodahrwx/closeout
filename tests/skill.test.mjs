import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { STATUSES } from '../scripts/lib/header.mjs';
import { makeProject, runCli } from './helpers.mjs';

const skill = readFileSync(new URL('../skills/close-out/SKILL.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

/** @param {string} language */
function block(language) {
  const text = new RegExp(`\`\`\`${language}\\n([^]*?)\`\`\``).exec(skill)?.[1];
  assert.ok(text, `no ${language} block`);
  return text;
}

test('the header and banner that the skill tells Claude to write pass the check', (t) => {
  const header = block('yaml').replace('status: built', 'status: implemented');
  const files = {
    'docs/specs/2026-12-20-setup-design.md': `${header}\n# Setup\n\n## Outcome\n\nBuilt as designed.\n`,
    'src/install/a.js': '',
  };
  const plan = 'docs/plans/2026-12-20-setup.md';
  const closed = makeProject(t, { ...files, [plan]: `# Plan\n\n${block('markdown')}\nDo it.\n` });
  assert.equal(runCli(closed, ['index']).status, 0);
  const result = runCli(closed, ['check']);
  assert.equal(result.status, 0, result.stdout);
  assert.match(runCli(makeProject(t, { ...files, [plan]: '# Plan\n' }), ['check']).stdout, /open-plan/);
});

test('the skill names every status it can choose, and a script that exists', () => {
  for (const status of STATUSES) if (status !== 'draft') assert.ok(skill.includes(`\`${status}\``), status);
  const paths = [...skill.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w/.-]+)/g)].map((match) => String(match[1]));
  assert.ok(paths.length > 0);
  for (const path of paths) assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
});
