import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { checkIndexes, writeIndexes } from '../scripts/lib/index-file.mjs';
import { openProject } from '../scripts/lib/project.mjs';
import { DATE, makeProject, spec, write } from './helpers.mjs';

const INDEX = 'docs/specs/INDEX.md';
const NOTE = "<!-- Written by `closeout index`. Don't edit it: changes made by hand are lost. -->";

/** @param {string} status @param {string} title @param {string[]} [header] */
const titled = (status, title, header = []) =>
  ['---', `status: ${status}`, `verified: ${DATE}`, ...header, '---', '', title, '', 'x', ''].join('\n');

/** @param {string} root */
const run = (root) => writeIndexes(openProject(root));
/** @param {string} root @param {string} [file] */
const read = (root, file = INDEX) => readFileSync(join(root, file), 'utf8');
/** @param {string} root */
const check = (root) => checkIndexes(openProject(root)).map((f) => `${f.level} ${f.rule} ${f.file}`);

/**
 * The list entries for one spec with this title.
 * @param {import('node:test').TestContext} t @param {string} title @param {string} [name]
 */
function entry(t, title, name = 'a.md') {
  const root = makeProject(t, { [`docs/specs/${name}`]: titled('draft', title) }, { git: false });
  run(root);
  return read(root).split('\n').filter((line) => line.startsWith('- '));
}

describe('content', () => {
  test('grouped by status, open ones first, with replacements', (t) => {
    const root = makeProject(t, {
      'docs/specs/a.md': titled('abandoned', '# A'),
      'docs/specs/b.md': titled('superseded', '# B'),
      'docs/specs/c.md': titled('implemented', '# C', ['supersedes:', '  - b.md']),
      'docs/specs/d.md': titled('built', '# D'),
      'docs/specs/e.md': titled('approved', '# E'),
      'docs/specs/f.md': titled('draft', '# F'),
      'docs/specs/g.md': titled('approved', '# G'),
      'docs/specs/h.md': titled('nope', '# H'),
      'docs/specs/old.md': '# Not managed\n',
    });
    assert.deepEqual(run(root), [{ file: INDEX, result: 'written' }]);
    assert.equal(read(root), [
      NOTE, '', '# Specs', '',
      '## Status missing or invalid', '', '- [H](h.md)', '',
      '## Draft', '', '- [F](f.md)', '',
      '## Approved', '', '- [E](e.md)', '- [G](g.md)', '',
      '## Built', '', '- [D](d.md)', '',
      '## Implemented', '', '- [C](c.md)', '',
      '## Superseded', '', '- [B](b.md), replaced by [C](c.md)', '',
      '## Abandoned', '', '- [A](a.md)', '',
    ].join('\n'));
  });
  test('replaced by several specs, one in another folder', (t) => {
    const root = makeProject(t, {
      'docs/specs/old.md': titled('superseded', '# Old'),
      'docs/specs/new.md': titled('approved', '# New', ['supersedes:', '  - old.md']),
      'app/specs/x y.md': titled('approved', '# X', ['supersedes:', '  - ../../docs/specs/old.md']),
    });
    run(root);
    assert.match(read(root), /^- \[Old\]\(old\.md\), replaced by \[X\]\(\.\.\/\.\.\/app\/specs\/x%20y\.md\) and \[New\]\(new\.md\)$/m);
  });
  test('a draft, abandoned or self-naming replacement does not count', (t) => {
    const by = ['supersedes:', '  - old.md'];
    const root = makeProject(t, {
      'docs/specs/old.md': titled('approved', '# Old', by),
      'docs/specs/n1.md': titled('draft', '# N1', by),
      'docs/specs/n2.md': titled('abandoned', '# N2', by),
    });
    run(root);
    assert.doesNotMatch(read(root), /replaced by/);
  });
  test('a spec that lists the same old spec twice is named once', (t) => {
    const root = makeProject(t, {
      'docs/specs/old.md': titled('superseded', '# Old'),
      'docs/specs/new.md': titled('approved', '# New', ['supersedes:', '  - old.md', '  - ./old.md']),
    });
    run(root);
    assert.match(read(root), /, replaced by \[New\]\(new\.md\)$/m);
  });
  test('one index per folder', (t) => {
    const root = makeProject(t, { 'a/specs/a.md': spec('draft'), 'b/specs/b.md': spec('draft'), 'c/specs/c.md': '# C\n' });
    assert.deepEqual(run(root).map(({ file }) => file), ['a/specs/INDEX.md', 'b/specs/INDEX.md']);
    assert.doesNotMatch(read(root, 'a/specs/INDEX.md'), /b\.md/);
    assert.ok(!existsSync(join(root, 'c/specs/INDEX.md')));
  });
});

describe('titles and links', () => {
  /** @param {string} title @param {string} shown */
  const title = (title, shown) => test(JSON.stringify(title), (t) => assert.deepEqual(entry(t, title), [`- [${shown}](a.md)`]));
  title('# Plain', 'Plain');
  title('# Café – 日本語', 'Café – 日本語');
  title('# The `a[0] <b>` option #', 'The `a[0] <b>` option');
  title('Underlined\n===', 'Underlined');
  title('# See [the plan](x.md) ![pic](y.png)', 'See the plan pic');
  title('# A ] b [ c', 'A \\] b \\[ c');
  title('# Kept \\[ escape', 'Kept \\[ escape');
  title('# Open <!-- comment', 'Open \\<!-- comment');
  title('# Closed <!-- comment --> end', 'Closed  end');
  title('# Stray ` tick', 'Stray \\` tick');
  title('# Uneven ``a` ticks', 'Uneven \\`\\`a\\` ticks');
  title('# Control \u0000\u001b[31m\u009b\u202e end', 'Control   \\[31m   end');
  title('# Ends with \\', 'Ends with \\\\');
  title('## Only a section', 'a.md');
  title('no heading', 'a.md');
  title('#', 'a.md');
  test('file name with special characters', (t) => {
    assert.deepEqual(entry(t, '# T', 'é (1) 50% #a&b.md'), ['- [T](é%20%281%29%2050%25%20%23a%26b.md)']);
  });
});

describe('writing', () => {
  test('same specs, same file, and nothing written the second time', (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': spec('draft') });
    run(root);
    const before = statSync(join(root, INDEX)).mtimeMs;
    assert.deepEqual(run(root), [{ file: INDEX, result: 'unchanged' }]);
    assert.equal(statSync(join(root, INDEX)).mtimeMs, before);
  });
  test('Windows line endings are left alone', (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': spec('draft') });
    run(root);
    const windows = read(root).replaceAll('\n', '\r\n');
    write(root, { [INDEX]: windows });
    assert.deepEqual(check(root), []);
    assert.deepEqual(run(root), [{ file: INDEX, result: 'unchanged' }]);
    assert.equal(read(root), windows);
  });
  test('ours is still recognized with a byte order mark, which some editors add', (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': spec('draft') });
    run(root);
    write(root, { [INDEX]: `\uFEFF${read(root)}` });
    assert.deepEqual(run(root), [{ file: INDEX, result: 'unchanged' }]);
  });
  test("someone else's INDEX.md is kept, other folders are still done", (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': spec('draft'), [INDEX]: '# Mine\n', 'x/specs/a.md': spec('draft') });
    assert.deepEqual(run(root), [{ file: INDEX, result: 'not-ours' }, { file: 'x/specs/INDEX.md', result: 'written' }]);
    assert.equal(read(root), '# Mine\n');
  });
  test('an empty INDEX.md is not ours either', (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': spec('draft'), [INDEX]: '' });
    assert.deepEqual(run(root), [{ file: INDEX, result: 'not-ours' }]);
  });
  test('a link instead of a file is not followed, even to a file that does not exist yet', (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': spec('draft') });
    try {
      symlinkSync(join(root, 'outside.md'), join(root, INDEX));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EPERM') return t.skip('no right to create links');
      throw error;
    }
    assert.deepEqual(run(root), [{ file: INDEX, result: 'not-ours' }]);
    assert.ok(!existsSync(join(root, 'outside.md')));
  });
  test('a folder named INDEX.md is not ours', (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': spec('draft'), [`${INDEX}/x.txt`]: '' });
    assert.deepEqual(run(root), [{ file: INDEX, result: 'not-ours' }]);
  });
  for (const git of [true, false]) {
    test(`our index is emptied when its last spec is gone, ${git ? 'with' : 'without'} git`, (t) => {
      const root = makeProject(t, { 'docs/specs/a.md': spec('draft') }, { git });
      run(root);
      rmSync(join(root, 'docs/specs/a.md'));
      assert.deepEqual(check(root), [`warning outdated-index ${INDEX}`]);
      assert.deepEqual(run(root), [{ file: INDEX, result: 'written' }]);
      assert.equal(read(root), `${NOTE}\n\n# Specs\n\nNo specs with a Closeout header.\n`);
      assert.deepEqual(check(root), []);
    });
  }
});

describe('rule', () => {
  test('no index yet', (t) => {
    assert.deepEqual(check(makeProject(t, { 'docs/specs/a.md': spec('draft') })), [`warning outdated-index ${INDEX}`]);
  });
  test('no managed specs', (t) => {
    assert.deepEqual(check(makeProject(t, { 'docs/specs/a.md': '# A\n', [INDEX]: '# Mine\n' })), []);
  });
  test('up to date, then a status, a title or a new spec changes', (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': titled('draft', '# A') });
    run(root);
    assert.deepEqual(check(root), []);
    write(root, { 'docs/specs/a.md': titled('approved', '# A') });
    assert.deepEqual(check(root), [`warning outdated-index ${INDEX}`]);
    write(root, { 'docs/specs/a.md': titled('draft', '# B') });
    assert.deepEqual(check(root), [`warning outdated-index ${INDEX}`]);
    write(root, { 'docs/specs/a.md': titled('draft', '# A'), 'docs/specs/b.md': spec('draft') });
    assert.deepEqual(check(root), [`warning outdated-index ${INDEX}`]);
  });
  test("someone else's INDEX.md is only mentioned", (t) => {
    assert.deepEqual(check(makeProject(t, { 'docs/specs/a.md': spec('draft'), [INDEX]: '# Mine\n' })), [`info other-index ${INDEX}`]);
  });
});
