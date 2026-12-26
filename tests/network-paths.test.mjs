// On Windows, only looking at a path like \\server\share signs in to that server. A cloned project must not cause that.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs, { mkdirSync, readlinkSync, symlinkSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { readHeader } from '../scripts/lib/header.mjs';
import { checkMemory, findMemory } from '../scripts/lib/memory-rules.mjs';
import { isSafeToOpen, lookUp, openProject } from '../scripts/lib/project.mjs';
import { checkLinks, checkSpecs } from '../scripts/lib/spec-rules.mjs';
import { makeProject, spec, write } from './helpers.mjs';

const SERVER = '\\\\closeout-test.invalid\\share'; // .invalid never exists
const windows = { skip: process.platform !== 'win32' };

/** False when this account may not create links. @param {string} target @param {string} path @param {'dir' | 'file'} type */
function link(target, path, type) {
  try {
    symlinkSync(target, path, type);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EPERM') return false;
    throw error;
  }
}

describe('header', () => {
  for (const field of ['plans', 'supersedes']) {
    for (const entry of ['//server/share/a.md', '\\\\server\\share\\a.md', '/etc/a.md', 'C:/a.md', 'c:a.md', '\\a.md']) {
      test(`${field}: rejects ${entry}`, () => {
        const header = readHeader(spec('draft', [`${field}:`, `  - ${entry}`]), 'a.md');
        assert.ok(header.managed);
        assert.match(header.findings.map(({ detail }) => detail).join(), new RegExp(`${field} entries must be relative`));
        assert.deepEqual(header.fields?.[/** @type {'plans' | 'supersedes'} */ (field)], []);
      });
    }
  }
});

test('links: an encoded absolute path is treated like a plain one, and not looked up', (t) => {
  const root = makeProject(t, {});
  for (const target of ['%5C%5Ccloseout-test.invalid%5Cshare', '%2F%2Fcloseout-test.invalid/share', '%2Fetc/x', '%43:/x', '%5Cx']) {
    assert.deepEqual(checkLinks({ root }, { file: 'a.md', text: `[x](${target})` }), [], target);
  }
  assert.equal(checkLinks({ root }, { file: 'a.md', text: '[x](my%20file.md)' }).length, 1);
});

describe('isSafeToOpen', () => {
  test('ordinary paths, existing or not', (t) => {
    const root = makeProject(t, { 'a/b.md': '' });
    for (const path of ['', 'a/b.md', 'a/none.md', '../elsewhere']) assert.equal(isSafeToOpen(root, join(root, path)), true, path);
  });
  test('network paths, unless the project itself is there', windows, () => {
    assert.equal(isSafeToOpen('C:\\p', `${SERVER}\\a`), false);
    assert.equal(isSafeToOpen('C:\\p', '\\\\?\\UNC\\closeout-test.invalid\\share\\a'), false);
    assert.equal(isSafeToOpen('\\\\other.invalid\\share\\p', `${SERVER}\\a`), false);
    assert.equal(lookUp('C:\\p', `${SERVER}\\a`), 'network');
  });
  test('links to the network, also through another link', windows, (t) => {
    const root = makeProject(t, { 'real/a.md': '' });
    if (!link(SERVER, join(root, 'net'), 'dir')) return t.skip('no right to create links');
    link('net', join(root, 'hop'), 'dir');
    link('real', join(root, 'fine'), 'dir');
    assert.equal(isSafeToOpen(root, join(root, 'net')), false);
    assert.equal(isSafeToOpen(root, join(root, 'hop/x/a.md')), false);
    assert.equal(isSafeToOpen(root, join(root, 'fine/a.md')), true);
    write(root, { 'specs/a.md': spec('draft', ['plans:', '  - ../hop/x']) });
    assert.match(checkSpecs(openProject(root))[0]?.detail ?? '', /network/);
  });
  test('a link whose name only JavaScript sees as the same in lower case', windows, (t) => {
    const root = makeProject(t, {});
    if (!link(SERVER, join(root, '\u00df'), 'dir')) return t.skip('no right to create links');
    const listed = t.mock.method(fs, 'readdirSync');
    syncBuiltinESMExports();
    t.after(() => {
      listed.mock.restore();
      syncBuiltinESMExports();
    });
    assert.equal(lookUp(root, join(root, '\u1e9e', 'a.md')), 'missing');
    assert.deepEqual(listed.mock.calls.map((call) => call.arguments[0]), [root]);
  });
  test("links in Windows' own notation, made by git as in a clone", windows, (t) => {
    const root = makeProject(t, {});
    /** @param {string[]} args @param {string} [input] */
    const git = (args, input = '') => execFileSync('git', ['-C', root, '-c', 'core.symlinks=true', ...args], { input, encoding: 'utf8', stdio: 'pipe' }).trim();
    const targets = ['\\??\\GLOBALROOT\\Device\\Mup\\', '/??/GLOBALROOT/Device/Mup/', '\\\\?\\GLOBALROOT\\Device\\Mup\\', '/??/UNC/', '//./UNC/', '//?/UNC/', '//'];
    for (const [index, start] of targets.entries()) {
      const target = `${start}closeout-test.invalid/share`;
      git(['update-index', '--add', '--cacheinfo', `120000,${git(['hash-object', '-w', '--stdin'], target)},link${index}`]);
      const path = join(root, `link${index}`);
      try {
        git(['checkout-index', '-f', `link${index}`]);
        readlinkSync(path);
      } catch {
        return t.skip('no right to create links');
      }
      assert.equal(isSafeToOpen(root, path), false, target);
    }
  });
  test('links that go in circles', (t) => {
    const root = makeProject(t, {});
    if (!link('two', join(root, 'one'), 'dir')) return t.skip('no right to create links');
    link('one', join(root, 'two'), 'dir');
    assert.equal(isSafeToOpen(root, join(root, 'one')), false);
  });
});

describe('memory', () => {
  /** @param {import('node:test').TestContext} t */
  function setUp(t) {
    const root = makeProject(t, { 'specs/a.md': spec('draft') });
    const config = join(makeProject(t, {}, { git: false }), 'config');
    mkdirSync(config);
    return { root, config, find: () => findMemory(openProject(root), root, undefined, { CLAUDE_CONFIG_DIR: config, HOME: config, USERPROFILE: config }) };
  }
  const setting = JSON.stringify({ autoMemoryDirectory: SERVER });

  for (const name of ['settings.json', 'settings.local.json']) {
    test(`a project's ${name} can't choose a network folder`, windows, (t) => {
      const { root, find } = setUp(t);
      write(root, { [`.claude/${name}`]: setting });
      assert.match(find().problem ?? '', /network/);
    });
  }
  test("the user's own settings can", windows, (t) => {
    const { config, find } = setUp(t);
    write(config, { 'settings.json': setting });
    assert.match(find().problem ?? '', /does not exist/);
  });
  test('a settings file that is a link to the network is not read', windows, (t) => {
    const { root, find } = setUp(t);
    if (!link(SERVER, join(root, '.claude'), 'dir')) return t.skip('no right to create links');
    assert.match(find().problem ?? '', /network/);
  });
  test('nor is such a note', windows, (t) => {
    const folder = makeProject(t, { 'MEMORY.md': '' }, { git: false });
    if (!link(`${SERVER}\\n.md`, join(folder, 'n.md'), 'file')) return t.skip('no right to create links');
    assert.deepEqual(checkMemory(folder), { findings: [], notes: 0 });
  });
});
