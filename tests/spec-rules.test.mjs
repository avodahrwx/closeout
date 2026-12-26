import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { openProject } from '../scripts/lib/project.mjs';
import { checkSpecs } from '../scripts/lib/spec-rules.mjs';
import { BANNER, makeProject, spec } from './helpers.mjs';

const OUTCOME = '## Outcome\n\nBuilt as designed.';
const S = 'docs/specs/s.md';

/**
 * Findings as "level rule file:line".
 * @param {import('node:test').TestContext} t
 * @param {Record<string, string>} files
 */
function check(t, files) {
  const findings = checkSpecs(openProject(makeProject(t, files, { git: false })));
  return findings.map((f) => `${f.level} ${f.rule} ${f.file}${f.line ? `:${f.line}` : ''}`);
}

/** @param {string} name @param {Record<string, string>} files @param {string[]} [expected] */
const rule = (name, files, expected = []) => test(name, (t) => assert.deepEqual(check(t, files), expected));

describe('header', () => {
  rule('valid', { [S]: spec('approved') });
  rule('invalid', { [S]: spec('done') }, [`error header ${S}:2`]);
  rule('unreadable: links are still checked', { [S]: spec('draft', ['oops'], '[a](x.md)') },
    [`error header ${S}:4`, `error broken-link ${S}:9`]);
});

describe('links', () => {
  const others = { 'docs/specs/b c.md': '', 'docs/guide.md': '', 'docs/pics/a.png': '' };
  /** @param {string} name @param {string} body @param {string[]} [expected] */
  const link = (name, body, expected) => rule(name, { ...others, [S]: spec('draft', [], body) }, expected);
  link('existing file, folder, space, heading and query', '[a](../guide.md) [b](../pics/) [c](b%20c.md) [d](<b c.md>) [e](../guide.md#x) [f](../guide.md?plain=1)');
  link('websites, mail, headings and absolute paths are not checked', '[a](https://x.y/z.md) [b](mailto:a@b.c) [c](#here) [d](//x/y) [e](/z.md) [f]()');
  link('missing', 'x\n\n[a](nope.md)', [`error broken-link ${S}:10`]);
  link('missing, with a heading', '[a](nope.md#x)', [`error broken-link ${S}:8`]);
  link('one folder too far up', '[a](../../../../nope/guide.md)', [`error broken-link ${S}:8`]);
  link('only the case differs, in the file or a folder', '[a](../Guide.md)\n[b](../Pics/a.png)',
    [`error broken-link ${S}:8`, `error broken-link ${S}:9`]);
  link('a broken % code is taken literally', '[a](100%.md)', [`error broken-link ${S}:8`]);
  link('code is ignored', '`[a](nope.md)`\n\n```\n[a](nope.md)\n```');
});

describe('supersedes', () => {
  const OLD = 'docs/specs/old.md';
  const by = ['supersedes:', '  - old.md'];
  rule('missing file', { [S]: spec('approved', by) }, [`error missing-superseded ${S}`]);
  rule('old spec says superseded', { [S]: spec('approved', by), [OLD]: spec('superseded') });
  for (const status of ['approved', 'built', 'implemented', 'superseded']) {
    rule(`${status} replacement, old spec still open`,
      { [S]: spec(status, by, OUTCOME), [OLD]: spec('approved') },
      [`error not-superseded ${OLD}`, ...(status === 'built' ? [`warning waiting ${S}`] : [])]);
  }
  for (const status of ['draft', 'abandoned']) {
    rule(`${status} replacement does not count`, { [S]: spec(status, by), [OLD]: spec('approved') });
  }
  rule('a spec that names itself', { [S]: spec('approved', ['supersedes:', '  - s.md']) });
  rule('an unmanaged old spec is left alone', { [S]: spec('approved', by), [OLD]: '# Old\n' });
  rule('an old spec with an invalid status is reported once', { [S]: spec('approved', by), [OLD]: spec('x') },
    [`error header ${OLD}:2`]);
});

describe('code', () => {
  const code = ['code:', '  - src/', '  - src\\a.ts', '  - gone/'];
  rule('only checked once implemented', { [S]: spec('approved', code), 'src/a.ts': '' });
  rule('missing once implemented', { [S]: spec('implemented', code, OUTCOME), 'src/a.ts': '' }, [`error missing-code ${S}`]);
});

describe('plans', () => {
  const one = ['plans:', '  - ../plans/p.md'];
  const folder = ['plans:', '  - ../tickets/'];
  const P = 'docs/plans/p.md';
  const open = '# Plan\n\nDo it.\n';
  const closed = `# Plan\n\n${BANNER}\n`;
  rule('missing', { [S]: spec('approved', one) }, [`error missing-plan ${S}`]);
  for (const status of ['draft', 'approved']) rule(`open plan of a ${status} spec`, { [S]: spec(status, one), [P]: open });
  rule('open plan of a built spec', { [S]: spec('built', one, OUTCOME), [P]: open }, [`warning waiting ${S}`]);
  for (const status of ['implemented', 'superseded', 'abandoned']) {
    rule(`open plan of an ${status} spec`, { [S]: spec(status, one, OUTCOME), [P]: open }, [`error open-plan ${P}`]);
  }
  rule('closed plan', { [S]: spec('implemented', one, OUTCOME), [P]: closed });
  rule('banner further down', { [S]: spec('implemented', one, OUTCOME), [P]: `# Plan\n\nDo it.\n\n${BANNER}\n` }, [`error open-plan ${P}`]);
  rule('every Markdown file directly in a folder', {
    [S]: spec('implemented', folder, OUTCOME),
    'docs/tickets/1.md': closed, 'docs/tickets/2.md': open, 'docs/tickets/3.md': open, 'docs/tickets/x.txt': '', 'docs/tickets/sub/4.md': open,
  }, ['error open-plan docs/tickets/2.md', 'error open-plan docs/tickets/3.md']);
  rule('a plan shared by two closed specs is reported once', {
    [S]: spec('implemented', one, OUTCOME), 'docs/specs/t.md': spec('implemented', one, OUTCOME), [P]: open,
  }, [`error open-plan ${P}`]);
});

describe('outcome', () => {
  for (const status of ['draft', 'approved', 'superseded', 'abandoned']) rule(`not needed when ${status}`, { [S]: spec(status) });
  rule('missing when implemented', { [S]: spec('implemented') }, [`error no-outcome ${S}`]);
  rule('missing when built', { [S]: spec('built') }, [`error no-outcome ${S}`, `warning waiting ${S}`]);
  rule('empty', { [S]: spec('implemented', [], '## Outcome\n\n## Next\n\nx') }, [`error no-outcome ${S}`]);
  rule('only in a code block', { [S]: spec('implemented', [], `\`\`\`\n${OUTCOME}\n\`\`\``) }, [`error no-outcome ${S}`]);
  for (const heading of ['## Outcome', '### 7. Outcome', '## Outcome (2026-12-25)', '## outcome']) {
    rule(`accepts "${heading}"`, { [S]: spec('implemented', [], `${heading}\n\nx`) });
  }
});
