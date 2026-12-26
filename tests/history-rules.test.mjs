import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkHistory } from '../scripts/lib/history-rules.mjs';
import { openProject } from '../scripts/lib/project.mjs';
import { git, makeProject, runCli, spec, write } from './helpers.mjs';

const BUNDLE = fileURLToPath(new URL('fixtures/history.bundle', import.meta.url));
const code = ['code:', '  - a/'];

/** The prepared history. @param {import('node:test').TestContext} t @param {string} ref @param {string[]} [options] */
function clone(t, ref, options = []) {
  const base = makeProject(t, {}, { git: false });
  git(['clone', '-q', '--no-checkout', BUNDLE, 'full'], base);
  git(['checkout', '-q', '--detach', ref === 'main' ? 'origin/main' : ref], join(base, 'full'));
  if (options.length === 0) return join(base, 'full');
  git(['checkout', '-q', '-B', 'here'], join(base, 'full'));
  git(['clone', '-q', ...options, '--branch', 'here', `file://${join(base, 'full').replaceAll('\\', '/').replace(/^(?!\/)/, '/')}`, 'part'], base);
  return join(base, 'part');
}

/** Findings by spec name. @param {string} root */
async function check(root) {
  const { findings } = await checkHistory(openProject(root));
  return Object.fromEntries(findings.map((f) => [f.file, `${f.level} ${f.rule}`]));
}

/** @param {string} text */
const stamped = (text) => text.replace(/verified: \S+/, 'verified: 2026-04-01T00:00:00Z');
/** @param {string} root @param {string} file @param {(text: string) => string} change */
const edit = (root, file, change) => write(root, { [file]: change(readFileSync(join(root, file), 'utf8')) });

const DRIFT = 'warning possible-drift';
const UNKNOWN = 'info unknown-history';

describe('one line of work', () => {
  const expected = {
    'specs/accent.md': DRIFT, // a folder name with a space and an accent
    'specs/approved.md': 'warning not-closed',
    'specs/drift.md': DRIFT, // despite a later typo fix in the spec
    'specs/example.md': DRIFT, // despite a later change to an example in the text
    'specs/renamed.md': DRIFT,
    'docs/specs/moved-1.md': DRIFT,
  }; // not: same (one commit), quiet (no commits), file (only a longer name), none, draft, built
  test('every case', async (t) => assert.deepEqual(await check(clone(t, 'main')), expected));
  test("the user's git settings change nothing", async (t) => {
    const root = clone(t, 'main');
    const settings = [
      '[color]', 'ui = always', '[core]', 'quotePath = true', '[log]', 'showSignature = true', 'showRoot = false', 'follow = true',
      '[diff]', 'external = false', 'noprefix = true', 'mnemonicPrefix = true', 'renames = copies', 'context = 9', 'interHunkContext = 9',
      'relative = true', 'orderFile = nope', '[format]', 'pretty = short',
    ].join('\n');
    write(root, { '../config': settings });
    edit(root, 'specs/approved.md', stamped); // so that the uncommitted changes aren't empty
    const before = process.env['GIT_CONFIG_GLOBAL'];
    process.env['GIT_CONFIG_GLOBAL'] = join(root, '../config');
    try {
      const { 'specs/approved.md': _, ...others } = expected;
      assert.deepEqual(await check(root), others);
    } finally {
      process.env['GIT_CONFIG_GLOBAL'] = before;
    }
  });
  test('the detail names the number of commits and the last one', async (t) => {
    const { findings } = await checkHistory(openProject(clone(t, 'main')));
    assert.match(findings.find((f) => f.file === 'specs/drift.md')?.detail ?? '', /^1 commit since verified, the last is [0-9a-f]{7,}$/);
  });
});

describe('code entries', () => {
  // The header is read from the files, so these need no commits of their own.
  for (const [entry, expected] of [
    ['.', DRIFT], ['./a', DRIFT], ['d é\\x.txt', DRIFT], ['a/y.txt', undefined], ['specs/quiet.md', undefined], ['a/*.txt', undefined],
  ]) {
    test(String(entry), async (t) => {
      const root = clone(t, 'main');
      edit(root, 'specs/quiet.md', (text) => text.replace('- c/', `- ${entry}`));
      assert.equal((await check(root))['specs/quiet.md'], expected);
    });
  }
  test('a file, while another spec has its folder', async (t) => {
    const root = clone(t, 'main');
    edit(root, 'specs/quiet.md', (text) => text.replace('- c/', '- sub/'));
    const found = await check(root);
    assert.deepEqual([found['specs/quiet.md'], found['specs/file.md']], [DRIFT, undefined]);
  });
  test("a later edit of the spec is not a change to its code, even if it lists itself", async (t) => {
    const root = clone(t, 'main');
    edit(root, 'specs/drift.md', (text) => text.replace('- a/', '- specs/drift.md'));
    assert.equal((await check(root))['specs/drift.md'], undefined);
  });
  test('an invalid verified is left to the header rule', async (t) => {
    const root = clone(t, 'main');
    edit(root, 'specs/drift.md', (text) => text.replace(/verified: \S+/, 'verified: soon'));
    assert.equal((await check(root))['specs/drift.md'], undefined);
  });
});

describe('not committed', () => {
  test('a changed verified counts as just confirmed, staged or not', async (t) => {
    const root = clone(t, 'main');
    edit(root, 'specs/drift.md', stamped);
    edit(root, 'specs/approved.md', stamped);
    git(['add', 'specs/approved.md'], root);
    const found = await check(root);
    assert.equal(found['specs/drift.md'], undefined);
    assert.equal(found['specs/approved.md'], undefined);
    assert.equal(found['specs/example.md'], DRIFT);
  });
  test('another change to the spec, or to an example in it, does not', async (t) => {
    const root = clone(t, 'main');
    edit(root, 'specs/drift.md', (text) => `${text}more\n`);
    edit(root, 'specs/example.md', (text) => text.replace('verified: 2020-01-02', 'verified: 2021-01-02'));
    const found = await check(root);
    assert.equal(found['specs/drift.md'], DRIFT);
    assert.equal(found['specs/example.md'], DRIFT);
  });
  test('Windows line endings are no change', async (t) => {
    const root = clone(t, 'main');
    git(['config', 'core.autocrlf', 'true'], root);
    edit(root, 'specs/drift.md', (text) => text.replaceAll('\n', '\r\n'));
    assert.equal((await check(root))['specs/drift.md'], DRIFT);
  });
  test('nor are they with conversion off, when git sees every line as changed', async (t) => {
    const root = clone(t, 'main');
    edit(root, 'specs/drift.md', (text) => text.replaceAll('\n', '\r\n'));
    assert.equal((await check(root))['specs/drift.md'], DRIFT);
  });
  for (const name of ['new-name.md', 'nëw name.md']) {
    test(`a staged rename to ${name} keeps its history`, async (t) => {
      const root = clone(t, 'main');
      git(['mv', 'specs/drift.md', `specs/${name}`], root);
      assert.equal((await check(root))[`specs/${name}`], DRIFT);
    });
  }
  test('two specs moved to another folder at once', async (t) => {
    const root = clone(t, 'main');
    for (const name of ['drift.md', 'quiet.md']) git(['mv', `specs/${name}`, `docs/specs/${name}`], root);
    const found = await check(root);
    assert.deepEqual([found['docs/specs/drift.md'], found['docs/specs/quiet.md']], [DRIFT, undefined]);
  });
  test('a spec set to the date of one deleted at the same time was still confirmed', async (t) => {
    const root = clone(t, 'main');
    git(['rm', '-q', 'specs/quiet.md'], root);
    edit(root, 'specs/same.md', (text) => text.replace('2026-03-01', '2026-02-01'));
    assert.equal((await check(root))['specs/same.md'], undefined);
  });
  test("two renames at once with the same date: can't tell which was which", async (t) => {
    const root = clone(t, 'main');
    git(['mv', 'specs/drift.md', 'specs/n1.md'], root);
    git(['mv', 'specs/quiet.md', 'specs/n2.md'], root);
    const found = await check(root);
    assert.deepEqual([found['specs/n1.md'], found['specs/n2.md']], [UNKNOWN, UNKNOWN]);
  });
  test("a spec git doesn't know yet", async (t) => {
    const root = clone(t, 'main');
    write(root, { 'specs/new.md': spec('approved', code) });
    assert.equal((await check(root))['specs/new.md'], UNKNOWN);
  });
});

describe('branches', () => {
  test('code changed beside the stamp: can\'t tell. Specs confirmed before the split are still judged', async (t) => {
    const found = await check(clone(t, 'merge'));
    assert.equal(found['specs/drift.md'], UNKNOWN);
    assert.equal(found['specs/approved.md'], 'warning not-closed');
  });
  test('code changed after the merge: a warning', async (t) => {
    assert.equal((await check(clone(t, 'origin/merged')))['specs/drift.md'], DRIFT);
  });
});

describe('incomplete history', () => {
  test('a shallow clone', async (t) => {
    const found = await check(clone(t, 'main', ['--depth', '1']));
    for (const file of ['specs/drift.md', 'specs/quiet.md', 'specs/same.md']) assert.equal(found[file], UNKNOWN, file);
    assert.equal(found['specs/none.md'], undefined);
  });
  test('a shallow clone that reaches back far enough for one spec', async (t) => {
    const found = await check(clone(t, 'main', ['--depth', '2']));
    assert.equal(found['specs/same.md'], undefined);
    assert.equal(found['specs/drift.md'], UNKNOWN);
  });
  test('no commits yet', async (t) => {
    const root = makeProject(t, { 'specs/a.md': spec('approved', code) });
    const { findings } = await checkHistory(openProject(root));
    assert.deepEqual(findings.map((f) => [f.rule, f.detail]), [['unknown-history', "can't tell: there are no commits yet"]]);
  });
  test('a history git can\'t read is said', async (t) => {
    const root = makeProject(t, { 'specs/a.md': spec('approved', code), '.git/HEAD': 'x' }, { git: false });
    const { findings } = await checkHistory({ ...openProject(root), git: true });
    assert.match(findings[0]?.detail ?? '', /^can't tell: git failed/);
  });
});

describe('without git', () => {
  test('not a git project: skipped, and said', async (t) => {
    const project = openProject(makeProject(t, { 'specs/a.md': spec('approved', code) }, { git: false }));
    assert.deepEqual(await checkHistory(project), { findings: [], notes: ['History was not checked: this is not a git project, or git is not installed.'] });
  });
  test('nothing to check, nothing to say', async (t) => {
    const project = openProject(makeProject(t, { 'specs/a.md': '# A\n' }, { git: false }));
    assert.deepEqual(await checkHistory(project), { findings: [], notes: [] });
  });
  test('git not installed: the rest of the check still works', (t) => {
    const root = makeProject(t, { 'specs/a.md': spec('approved', code) }, { git: false });
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH'));
    const result = runCli(root, ['check'], { ...env, PATH: root });
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /^History was not checked: /m);
    assert.match(result.stdout, /1 spec checked/);
  });
});

test('closeout check includes the history', (t) => {
  const { stdout, status } = runCli(clone(t, 'main'), ['check']);
  assert.equal(status, 0);
  assert.match(stdout, /^warning {2}specs\/drift\.md {2}possible-drift: 1 commit since verified/m);
});
