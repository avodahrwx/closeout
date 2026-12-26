import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { openProject } from '../scripts/lib/project.mjs';
import { git, makeProject, spec, write } from './helpers.mjs';

/** @param {string} cwd */
const names = (cwd) => openProject(cwd).specs.map((s) => s.file);

const tree = {
  'specs/root.md': spec('draft'),
  'docs/specs/a.md': spec('draft'),
  'docs/specs/plain.md': '# No header\n',
  'docs/specs/INDEX.md': spec('draft'),
  'docs/specs/notes.txt': spec('draft'),
  'docs/specs/deep/b.md': spec('draft'),
  'docs/myspecs/c.md': spec('draft'),
  'docs/other.md': spec('draft'),
  'näme with space/specs/é.md': spec('draft'),
};
const expected = ['docs/specs/a.md', 'näme with space/specs/é.md', 'specs/root.md'];

describe('finding specs with git', () => {
  test('only Markdown directly inside a folder named specs', (t) => {
    const project = openProject(makeProject(t, tree));
    assert.deepEqual(project.specs.map((s) => s.file), expected);
    assert.equal(project.ignored, 1);
    assert.equal(project.git, true);
  });
  test('from a subfolder, the whole project', (t) => {
    const root = makeProject(t, tree);
    assert.deepEqual(names(join(root, 'docs', 'myspecs')), expected);
  });
  test('new files count, ignored and deleted ones do not', (t) => {
    const root = makeProject(t, { 'specs/a.md': spec('draft'), 'specs/gone.md': spec('draft') });
    git(['add', '.'], root);
    rmSync(join(root, 'specs/gone.md'));
    write(root, { 'specs/new.md': spec('draft'), 'specs/secret.md': spec('draft'), '.gitignore': 'secret.md\n' });
    assert.deepEqual(names(root), ['specs/a.md', 'specs/new.md']);
  });
  test('a git failure other than "not a repository" is an error', (t) => {
    const root = makeProject(t, tree);
    process.env['GIT_TEST_ASSUME_DIFFERENT_OWNER'] = '1'; // makes real git refuse the folder
    t.after(() => delete process.env['GIT_TEST_ASSUME_DIFFERENT_OWNER']);
    assert.throws(() => openProject(root), /dubious ownership/);
  });
  test('a program named git inside the project is never run', { skip: process.platform !== 'win32' }, (t) => {
    const root = makeProject(t, tree);
    copyFileSync(join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'whoami.exe'), join(root, 'git.exe'));
    const before = process.cwd();
    // Claude Code sets this variable, and it hides the problem. A plain terminal doesn't have it.
    const variable = 'NoDefaultCurrentDirectoryInExePath';
    const saved = process.env[variable];
    t.after(() => {
      process.chdir(before);
      if (saved !== undefined) process.env[variable] = saved;
    });
    delete process.env[variable];
    process.chdir(root);
    assert.deepEqual(names(root), expected);
    process.chdir(before);
  });
});

describe('finding specs without git', () => {
  test('walks folders, skipping hidden ones and node_modules', (t) => {
    const files = { ...tree, '.hidden/specs/x.md': spec('draft'), 'node_modules/p/specs/y.md': spec('draft') };
    const project = openProject(makeProject(t, files, { git: false }));
    assert.deepEqual(project.specs.map((s) => s.file), expected);
    assert.equal(project.ignored, 1);
    assert.equal(project.git, false);
  });
  test('does not follow links to folders', (t) => {
    const root = makeProject(t, { 'specs/a.md': spec('draft') }, { git: false });
    mkdirSync(join(root, 'x'));
    symlinkSync(root, join(root, 'x', 'loop'), 'junction');
    assert.deepEqual(names(root), ['specs/a.md']);
  });
  test('git is not installed', (t) => {
    const root = makeProject(t, tree);
    const saved = process.env['PATH'];
    t.after(() => { process.env['PATH'] = saved; });
    process.env['PATH'] = '';
    const project = openProject(root);
    process.env['PATH'] = saved;
    assert.equal(project.git, false);
    assert.deepEqual(project.specs.map((s) => s.file), expected);
  });
  test('an empty folder', (t) => assert.deepEqual(names(makeProject(t, {}, { git: false })), []));
});

test('without git, a search that grows too large stops, deepest folders last, and says so', (t) => {
  const files = { 'a/b/c/d/specs/deep.md': spec('draft'), 'z/specs/near.md': spec('draft') };
  const root = makeProject(t, files, { git: false });
  const project = openProject(root, 6);
  assert.deepEqual(project.specs.map((s) => s.file), ['z/specs/near.md']);
  assert.match(project.notes.join(), /^Too many files to search without git: only the first \d+ /);
  assert.deepEqual(openProject(root).notes, []);
  const flat = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`${i}.txt`, '']));
  assert.deepEqual(openProject(makeProject(t, { ...flat, 'specs/a.md': spec('draft') }, { git: false }), 6).specs, []);
});
