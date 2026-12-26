import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { DATE, makeProject, runCli, spec, write } from './helpers.mjs';

describe('closeout check', () => {
  test('no specs: exit 0', (t) => {
    const result = runCli(makeProject(t, { 'docs/specs/a.md': '# A\n' }), ['check']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /No problems found\. 0 specs checked, 1 ignored/);
    assert.equal(result.stderr, '');
  });
  test('warnings only: exit 0', (t) => {
    const root = makeProject(t, { 'specs/a.md': spec('built', [], '## Outcome\n\nx') });
    const result = runCli(root, ['check']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^warning {2}specs\/INDEX\.md {2}outdated-index: /);
    assert.match(result.stdout, /2 warnings\. 1 spec checked, 0 ignored/);
    runCli(root, ['index']);
    assert.match(runCli(root, ['check']).stdout, /1 warning\. 1 spec checked, 0 ignored/);
  });
  test('errors: exit 1, errors before warnings', (t) => {
    const root = makeProject(t, { 'specs/a.md': spec('built', [], '## Outcome\n\nx'), 'specs/b.md': spec('nope') });
    const result = runCli(root, ['check']);
    assert.equal(result.status, 1);
    const lines = result.stdout.split('\n');
    assert.match(lines[0] ?? '', /^error {4}specs\/b\.md:2 {2}header: status must be/);
    assert.match(lines[2] ?? '', /^warning {2}specs\/a\.md {2}waiting: /);
    assert.match(result.stdout, /1 error, 2 warnings\. 2 specs checked/);
  });
  test('--json', (t) => {
    const result = runCli(makeProject(t, { 'specs/b.md': spec('nope') }), ['check', '--json']);
    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout);
    assert.deepEqual([report.specs, report.ignored, report.notes], [1, 0, []]);
    assert.deepEqual(Object.keys(report.memory), ['problem', 'expected']);
    assert.equal(report.findings.length, 2);
    assert.deepEqual([report.findings[0].rule, report.findings[0].file, report.findings[0].line], ['header', 'specs/b.md', 2]);
  });
  test('control characters from a document are not printed', (t) => {
    const result = runCli(makeProject(t, { 'specs/a.md': spec('draft', [], '[a](x\u001b[31m\u009b.md)') }), ['check']);
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout, /[\u001b\u009b]/);
  });
  test('the check itself failed: exit 2', (t) => {
    const result = runCli(makeProject(t, {}), ['check'], { ...process.env, GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^closeout: .*dubious ownership/);
    assert.equal(result.stdout, '');
  });
  for (const args of [[], ['nope'], ['check', 'x'], ['check', '--nope'], ['index', 'x'], ['index', '--json'],
    ['stamp'], ['stamp', 'a', 'b'], ['stamp', 'a', '--json'],
    ['check', '--memory'], ['check', '--memory='], ['index', '--memory', 'x']]) {
    test(`wrong use, ${JSON.stringify(args)}: exit 2`, (t) => {
      const result = runCli(makeProject(t, {}, { git: false }), args);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /Usage: closeout <command>/);
    });
  }
  test('--help', (t) => {
    const result = runCli(makeProject(t, {}, { git: false }), ['--help']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Usage: closeout <command>/);
  });
  test('memory: findings are marked, and the folder is named', (t) => {
    const root = makeProject(t, { 'notes/MEMORY.md': '[a](gone.md)\n', 'notes/b.md': 'x\n' });
    const result = runCli(root, ['check', '--memory', 'notes']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^error {4}\[memory\] MEMORY\.md:1 {2}broken-link: gone\.md does not exist$/m);
    assert.match(result.stdout, /^warning {2}\[memory\] b\.md {2}unlisted-note: /m);
    assert.match(result.stdout, /^1 note checked in .*notes\.$/m);
    const report = JSON.parse(runCli(root, ['check', '--memory', 'notes', '--json']).stdout);
    assert.deepEqual(report.memory, { folder: join(root, 'notes'), notes: 1 });
    assert.equal(report.findings[0].area, 'memory');
  });
  test("memory: notes of other projects are known", (t) => {
    const root = makeProject(t, { 'notes/MEMORY.md': '[[there]] [[gone]]\n', 'config/projects/two/memory/there.md': 'x' });
    const env = { ...process.env, CLAUDE_CONFIG_DIR: join(root, 'config') };
    const { stdout } = runCli(root, ['check', '--memory', 'notes'], env);
    assert.match(stdout, /unknown-note: no project has a note named gone/);
    assert.doesNotMatch(stdout, /there/);
  });
  test('memory: after the project, whatever the file names', (t) => {
    const root = makeProject(t, { 'notes/MEMORY.md': '[a](gone.md)\n', 'z/specs/a.md': spec('nope') });
    const { stdout } = runCli(root, ['check', '--memory', 'notes']);
    assert.deepEqual(stdout.split('\n').slice(0, 2).map((line) => line.split('  ')[2]?.trim()), ['z/specs/a.md:2', '[memory] MEMORY.md:1']);
  });
  test('memory: no folder found is said, and is no error', (t) => {
    const result = runCli(makeProject(t, {}), ['check']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^Memory was not checked: no memory folder was found for this project\.$/m);
  });
  test('memory: a folder given with --memory must exist', (t) => {
    const result = runCli(makeProject(t, {}), ['check', '--memory', 'nope']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /nope is not a folder/);
  });
  test('writes nothing', (t) => {
    const root = makeProject(t, { 'specs/b.md': spec('nope') });
    const snapshot = () => readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()
      .map((name) => `${name} ${statSync(join(root, name)).mtimeMs}`);
    const before = snapshot();
    runCli(root, ['check']);
    assert.deepEqual(snapshot(), before);
  });
});

describe('closeout index', () => {
  test('writes the index, then has nothing to do', (t) => {
    const root = makeProject(t, { 'specs/a.md': spec('draft') });
    const first = runCli(root, ['index']);
    assert.deepEqual([first.status, first.stdout], [0, 'Written: specs/INDEX.md\n']);
    const second = runCli(root, ['index']);
    assert.deepEqual([second.status, second.stdout], [0, 'Already up to date: specs/INDEX.md\n']);
  });
  test('no managed specs', (t) => {
    const result = runCli(makeProject(t, { 'specs/a.md': '# A\n' }), ['index']);
    assert.deepEqual([result.status, result.stdout], [0, 'No specs with a Closeout header, so there is nothing to index.\n']);
  });
  test("someone else's INDEX.md: exit 2", (t) => {
    const result = runCli(makeProject(t, { 'specs/a.md': spec('draft'), 'specs/INDEX.md': '# Mine\n' }), ['index']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /specs\/INDEX\.md was not written by Closeout/);
  });
});

describe('closeout stamp', () => {
  test('changes only the verified line, to the time now in UTC', (t) => {
    const before = spec('approved', ['# note'], 'caf\u00e9').replaceAll('\n', '\r\n');
    const root = makeProject(t, { 'docs/specs/a.md': before });
    const start = Math.floor(Date.now() / 1000) * 1000;
    const result = runCli(root, ['stamp', 'docs/specs/a.md']);
    assert.equal(result.stderr, '');
    assert.equal(result.status, 0);
    const after = readFileSync(join(root, 'docs/specs/a.md'), 'utf8');
    const stamp = /^verified: (\S+)\r$/m.exec(after)?.[1] ?? '';
    assert.match(stamp, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    assert.ok(Date.parse(stamp) >= start && Date.parse(stamp) <= Date.now(), stamp);
    assert.equal(after.replace(stamp, DATE), before);
    assert.equal(result.stdout, `Stamped docs/specs/a.md: verified ${stamp}\n`);
  });
  test('from a subfolder, and with an absolute path', (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': spec('draft') });
    assert.equal(runCli(join(root, 'docs'), ['stamp', 'specs/a.md']).status, 0);
    assert.equal(runCli(join(root, 'docs'), ['stamp', join(root, 'docs/specs/a.md')]).status, 0);
  });
  test('with other upper or lower case, where the system allows it', (t) => {
    const root = makeProject(t, { 'docs/specs/a.md': spec('draft') });
    if (!existsSync(join(root, 'DOCS'))) return t.skip('names are case-sensitive here');
    assert.match(runCli(root, ['stamp', 'DOCS/specs/A.md']).stdout, /^Stamped docs\/specs\/a\.md: /);
  });
  test('repairs an invalid date', (t) => {
    const root = makeProject(t, { 'specs/a.md': spec('draft').replace(DATE, 'yesterday') });
    assert.equal(runCli(root, ['stamp', 'specs/a.md']).status, 0);
    assert.doesNotMatch(readFileSync(join(root, 'specs/a.md'), 'utf8'), /yesterday/);
  });
  test('refuses anything that is not a managed spec of this project', (t) => {
    const files = {
      'in/specs/plain.md': '# Plain\n',
      'in/specs/broken.md': spec('draft', ['oops']),
      'in/docs/a.md': spec('draft'),
      'out/specs/a.md': spec('draft'),
    };
    const base = makeProject(t, files, { git: false });
    mkdirSync(join(base, 'in/specs/folder.md'));
    for (const [file, message] of [
      ['specs/plain.md', /specs\/plain\.md is not a spec with a Closeout header/],
      ['specs/broken.md', /Line 4: /],
      ['specs/folder.md', /is not a spec/],
      ['docs/a.md', /is not a spec/],
      ['../out/specs/a.md', /is outside the project/],
      ['specs/nope.md', /specs\/nope\.md does not exist/],
    ]) {
      const result = runCli(join(base, 'in'), ['stamp', String(file)]);
      assert.equal(result.status, 2, String(file));
      assert.match(result.stderr, /** @type {RegExp} */ (message));
    }
    for (const [name, content] of Object.entries(files)) assert.equal(readFileSync(join(base, name), 'utf8'), content);
  });
  test('stamping does not make the index out of date', (t) => {
    const root = makeProject(t, {});
    write(root, { 'specs/a.md': spec('draft') });
    runCli(root, ['index']);
    runCli(root, ['stamp', 'specs/a.md']);
    assert.match(runCli(root, ['check']).stdout, /No problems found/);
  });
});
