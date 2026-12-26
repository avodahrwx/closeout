import assert from 'node:assert/strict';
import { mkdirSync, utimesSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, test } from 'node:test';
import { checkMemory, findMemory } from '../scripts/lib/memory-rules.mjs';
import { openProject } from '../scripts/lib/project.mjs';
import { git, makeProject, spec, write } from './helpers.mjs';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const RECENT = '2026-12-20T08:00:00.123Z';
const OLD = '2026-09-01T08:00:00.123Z';

/** A note as Claude Code writes it. @param {string} name @param {string[]} [dates] @param {string} [body] */
const note = (name, dates = [`  modified: ${RECENT}`], body = '') =>
  ['---', `name: ${name}`, 'description: "x"', 'metadata:', '  node_type: memory', ...dates, '---', '', body, ''].join('\n');

/**
 * Findings as "level rule file:line".
 * @param {import('node:test').TestContext} t @param {Record<string, string>} files
 */
function check(t, files) {
  const { findings } = checkMemory(makeProject(t, files, { git: false }), NOW);
  assert.ok(findings.every((finding) => finding.area === 'memory'));
  return findings.map((f) => `${f.level} ${f.rule} ${f.file}${f.line ? `:${f.line}` : ''}`);
}

/** @param {string} name @param {Record<string, string>} files @param {string[]} [expected] */
const rule = (name, files, expected = []) => test(name, (t) => assert.deepEqual(check(t, files), expected));

const A = { 'a.md': note('a') };
const LIST = '- [A](a.md) — x\n';

describe('links in MEMORY.md', () => {
  rule('all there', { ...A, 'MEMORY.md': LIST });
  rule('missing', { ...A, 'MEMORY.md': `${LIST}- [B](b.md)\n` }, ['error broken-link MEMORY.md:2']);
  rule('only the case differs: broken, but not also unlisted', { ...A, 'MEMORY.md': '- [A](A.md)\n' }, ['error broken-link MEMORY.md:1']);
  rule('websites are not checked', { ...A, 'MEMORY.md': `${LIST}- [B](https://x.y/b.md)\n` });
  test("a note in another project's folder: the link is checked, the note is not", (t) => {
    const base = makeProject(t, {
      'one/memory/MEMORY.md': '- [T](../../two/memory/there.md)\n- [G](../../two/memory/gone.md)\n',
      'two/memory/there.md': note('there', [`  modified: ${OLD}`], '[[nothing]]'),
    }, { git: false });
    const { findings, notes } = checkMemory(join(base, 'one/memory'), NOW);
    assert.deepEqual(findings.map((f) => `${f.rule}:${f.line}`), ['broken-link:2']);
    assert.equal(notes, 0);
  });
});

describe('unlisted notes', () => {
  rule('not listed', { ...A, 'b.md': note('b'), 'MEMORY.md': LIST }, ['warning unlisted-note b.md']);
  rule('listed with ./, %20, a heading or [[name]]', {
    'a b.md': note('a'), 'c.md': note('c'), 'd.md': note('d'), 'e_file.md': note('e'),
    'MEMORY.md': '- [A](./a%20b.md)\n- [C](c.md#x)\n- [[d]]\n- [[e]]\n',
  });
  rule('a link inside code does not list a note', { ...A, 'MEMORY.md': '`[A](a.md)`\n' }, ['warning unlisted-note a.md']);
  rule('no MEMORY.md: one finding, not one for each note', { ...A, 'b.md': note('b') }, ['warning unlisted-note MEMORY.md']);
  rule('empty folder', {});
  rule('empty MEMORY.md', { 'MEMORY.md': '' });
  rule('other files and folders are not notes', { ...A, 'MEMORY.md': LIST, 'x.html': '', 'sub/n.md': 'x', 'folder.md/x.txt': '' });
});

describe('size of MEMORY.md', () => {
  /** @param {number} count */
  const lines = (count) => LIST + 'x\n'.repeat(count - 1);
  /** @param {number} bytes */
  const wide = (bytes) => `${LIST}${'é'.repeat((bytes - Buffer.byteLength(LIST)) / 2)}`;
  const long = ['warning long-memory MEMORY.md'];
  rule('160 lines', { ...A, 'MEMORY.md': lines(160) });
  rule('161 lines', { ...A, 'MEMORY.md': lines(161) }, long);
  rule('161 lines, the last without a line ending', { ...A, 'MEMORY.md': lines(161).trimEnd() }, long);
  rule('20 KB, counted in bytes', { ...A, 'MEMORY.md': wide(20480) });
  rule('over 20 KB, but under it in letters', { ...A, 'MEMORY.md': wide(20482) }, long);
});

describe('old notes', () => {
  /** @param {string} name @param {string} text @param {boolean} old */
  const age = (name, text, old) => rule(name, { 'a.md': text, 'MEMORY.md': LIST }, old ? ['info old-note a.md'] : []);
  age('modified long ago', note('a', [`  modified: ${OLD}`]), true);
  age('modified long ago, verified lately', note('a', [`  modified: ${OLD}`, '  verified: 2026-12-01']), false);
  age('verified long ago, modified lately', note('a', ['  verified: 2026-01-01', `  modified: ${RECENT}`]), false);
  age('at the top of the header', `---\nname: a\nmodified: ${OLD}\nverified: 2026-08-01\n---\n`, true);
  age('quotes, a comment and Windows line endings', `---\r\nname: a\r\nverified: "2026-08-01" # x\r\n---\r\n`, true);
  age('exactly 90 days', note('a', ['  modified: 2026-09-26T12:00:00Z']), false);
  age('just over 90 days', note('a', ['  modified: 2026-09-26T11:59:59Z']), true);
  age('a date in another block does not count', `---\nname: a\nmodified: ${OLD}\nother:\n  modified: ${RECENT}\n---\n`, true);
  age('a date in the text does not count', note('a', [`  modified: ${OLD}`], `modified: ${RECENT}`), true);

  for (const [name, text] of [
    ['no date', note('a', [])], ['unreadable date', note('a', ['  modified: last week'])],
    ['a number', note('a', ['  modified: 5'])], ['a date above a line, but no header', `# A\nmodified: ${RECENT}\n---\n`],
    ['impossible date', note('a', ['  modified: 2026-99-99'])], ['no header', '# A\n'], ['a header that never closes', '---\nname: a\n'],
  ]) {
    test(`${name}: the file's own date is used`, (t) => {
      const root = makeProject(t, { 'a.md': String(text), 'MEMORY.md': LIST }, { git: false });
      const rules = () => checkMemory(root, NOW).findings.map((finding) => finding.rule);
      utimesSync(join(root, 'a.md'), new Date(OLD), new Date(OLD));
      assert.deepEqual(rules(), ['old-note']);
      utimesSync(join(root, 'a.md'), new Date(RECENT), new Date(RECENT));
      assert.deepEqual(rules(), []);
    });
  }
});

describe('[[links]]', () => {
  /** @param {string} name @param {string} body @param {string[]} [expected] */
  const link = (name, body, expected) =>
    rule(name, { 'a.md': note('a', undefined, body), 'b_file.md': note('b-name'), 'MEMORY.md': `${LIST}- [B](b_file.md)\n` }, expected);
  link('by name, file name, with a heading or other text, in any case', '[[b-name]] [[b_file]] [[b-name#x]] [[b-name|B]] [[B-Name]] [[b_file.md]]');
  link('no such note, named once', 'x [[nope]]\n[[nope]] [[b-name]]', ['info unknown-note a.md:9']);
  link('no such note, with a heading or other text', '[[nope#x]]\n\n[[gone|x]]', ['info unknown-note a.md:9', 'info unknown-note a.md:11']);
  rule('in MEMORY.md itself', { ...A, 'MEMORY.md': `${LIST}[[nope]]\n` }, ['info unknown-note MEMORY.md:2']);
  link('code is ignored', '`[[nope]]`\n\n```sh\nif [[ -f x ]]; then\n```');
  link('a shell test outside code is not a link', 'if [[ -f x ]]');
});

test("a [[link]] to a note in another project's folder is known by its file name", (t) => {
  const base = makeProject(t, {
    'projects/one/memory/MEMORY.md': LIST,
    'projects/one/memory/a.md': note('a', undefined, '[[there]] [[THERE]] [[inside]] [[loose]] [[gone]]'),
    'projects/two/memory/there.md': '---\nname: inside\n---\n',
    'projects/two/loose.md': 'x',
    'projects/file.txt': 'x',
  }, { git: false });
  /** @param {string} [projects] */
  const unknown = (projects) => checkMemory(join(base, 'projects/one/memory'), NOW, projects).findings.map((f) => f.detail);
  assert.deepEqual(unknown(join(base, 'projects')), ['inside', 'loose', 'gone'].map((name) => `no project has a note named ${name}`));
  assert.equal(unknown().length, 4);
  assert.equal(unknown(join(base, 'missing')).length, 4);
});

describe('finding the folder', () => {
  /** @param {string} path */
  const folderName = (path) => path.replace(/[^A-Za-z0-9]/g, '-');

  /**
   * A project and a Claude config folder, side by side.
   * @param {import('node:test').TestContext} t
   * @param {{ git?: boolean, name?: string }} [options]
   */
  function setUp(t, { git: withGit = true, name = 'my próject' } = {}) {
    const base = makeProject(t, { [`${name}/docs/specs/a.md`]: spec('draft') }, { git: false });
    const project = join(base, name);
    if (withGit) git(['init', '-q'], project);
    const config = join(base, 'config');
    const memory = join(config, 'projects', folderName(project), 'memory');
    const env = { CLAUDE_CONFIG_DIR: config, HOME: base, USERPROFILE: base };
    /** @param {string} [cwd] @param {string} [option] */
    const find = (cwd = project, option) => findMemory(openProject(cwd), cwd, option, env);
    return { base, project, config, memory, env, find };
  }

  test('default, from the main checkout and a subfolder', (t) => {
    const { project, memory, find } = setUp(t);
    mkdirSync(memory, { recursive: true });
    assert.deepEqual(find(), { folder: memory });
    assert.deepEqual(find(join(project, 'docs')), { folder: memory });
  });
  test('default, from a linked worktree', (t) => {
    const { base, project, memory } = setUp(t);
    mkdirSync(memory, { recursive: true });
    // A linked worktree as git lays it out, made by hand because the real command needs a commit.
    const admin = join(project, '.git/worktrees/w');
    write(admin, { HEAD: 'ref: refs/heads/w\n', commondir: '../..\n', gitdir: `${join(base, 'w/.git')}\n` });
    write(join(base, 'w'), { '.git': `gitdir: ${admin}\n` });
    const { CLAUDE_CONFIG_DIR } = { CLAUDE_CONFIG_DIR: join(base, 'config') };
    assert.deepEqual(findMemory(openProject(join(base, 'w')), join(base, 'w'), undefined, { CLAUDE_CONFIG_DIR }), { folder: memory });
  });
  test('without git: the current folder', (t) => {
    const { project, memory, find } = setUp(t, { git: false });
    mkdirSync(memory, { recursive: true });
    assert.deepEqual(find(), { folder: memory });
    assert.match(find(join(project, 'docs')).problem ?? '', /no memory folder was found/);
  });
  test('without CLAUDE_CONFIG_DIR: .claude in the home folder', (t) => {
    const { base, project } = setUp(t);
    const memory = join(base, '.claude/projects', folderName(project), 'memory');
    mkdirSync(memory, { recursive: true });
    assert.deepEqual(findMemory(openProject(project), project, undefined, { HOME: base, USERPROFILE: base }), { folder: memory });
  });
  test('none', (t) => {
    assert.match(setUp(t).find().problem ?? '', /^no memory folder was found/);
  });

  describe('a name too long to fit', () => {
    // Temporary folders have short paths on Linux. Windows allows about 260 characters for a whole path.
    const name = 'long'.repeat(process.platform === 'win32' ? 40 : 55);
    test('one folder fits', (t) => {
      const { config, project, find } = setUp(t, { name });
      assert.ok(folderName(project).length > 200);
      const cut = join(config, 'projects', `${folderName(project).slice(0, 200)}-1a2b3c`, 'memory');
      mkdirSync(cut, { recursive: true });
      assert.deepEqual(find(), { folder: cut });
    });
    test('two fit: not guessed', (t) => {
      const { config, project, find } = setUp(t, { name });
      for (const code of ['x1', 'x2']) mkdirSync(join(config, 'projects', `${folderName(project).slice(0, 200)}-${code}`, 'memory'), { recursive: true });
      assert.match(find().problem ?? '', /2 folders fit/);
    });
    test('none fits, or there is no projects folder', (t) => {
      assert.match(setUp(t, { name }).find().problem ?? '', /no memory folder was found/);
    });
  });

  describe('autoMemoryDirectory', () => {
    /** @param {string} value */
    const setting = (value) => JSON.stringify({ autoMemoryDirectory: value });
    test('local settings, then project, then user, all before the default', (t) => {
      const { base, project, config, memory, find } = setUp(t);
      for (const folder of ['u', 'p', 'l']) mkdirSync(join(base, folder));
      mkdirSync(memory, { recursive: true });
      write(config, { 'settings.json': setting('~/u') });
      assert.deepEqual(find(), { folder: join(base, 'u') });
      write(project, { '.claude/settings.json': setting(join(base, 'p')) });
      assert.deepEqual(find(), { folder: join(base, 'p') });
      write(project, { '.claude/settings.local.json': `\uFEFF${setting('~/l')}` });
      assert.deepEqual(find(join(project, 'docs')), { folder: join(base, 'l') });
    });
    test('settings without it change nothing', (t) => {
      const { config, memory, find } = setUp(t);
      mkdirSync(memory, { recursive: true });
      write(config, { 'settings.json': '{"model":"x"}' });
      assert.deepEqual(find(), { folder: memory });
    });
    for (const [name, content, problem] of [
      ['relative path', '{"autoMemoryDirectory":"notes"}', /must be an absolute path or start with ~\//],
      ["another user's home", '{"autoMemoryDirectory":"~other/notes"}', /must be an absolute path or start with ~\//],
      ['not text', '{"autoMemoryDirectory":5}', /must be an absolute path or start with ~\//],
      ['missing folder', '{"autoMemoryDirectory":"~/gone"}', /gone.* does not exist/],
      ['unreadable settings', '{ // no', /settings\.json can't be read/],
      ['settings that are not an object', 'null', /settings\.json can't be read/],
    ]) {
      test(`${name}: said, and the default isn't used instead`, (t) => {
        const { config, memory, find } = setUp(t);
        mkdirSync(memory, { recursive: true });
        write(config, { 'settings.json': String(content) });
        const result = find();
        assert.equal(result.folder, undefined);
        assert.match(result.problem ?? '', /** @type {RegExp} */ (problem));
      });
    }
  });

  test('--memory comes first, relative to the current folder', (t) => {
    const { base, project, config, find } = setUp(t);
    mkdirSync(join(base, 'given'));
    write(config, { 'settings.json': '{ broken' });
    assert.deepEqual(find(project, '../given'), { folder: resolve(base, 'given') });
    assert.throws(() => find(project, '../nope'), /nope is not a folder/);
  });
});
