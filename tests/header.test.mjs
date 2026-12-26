import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readHeader, setField } from '../scripts/lib/header.mjs';

const DATE = '2026-12-25T14:30:00Z';

/** @param {string[]} lines */
const doc = (...lines) => ['---', ...lines, '---', '', '# Title', ''].join('\n');

/** A header with valid `status` and `verified`, plus the given lines. @param {string[]} lines */
const managed = (...lines) => doc('status: approved', `verified: ${DATE}`, ...lines);

/** @param {string} text */
function fieldsOf(text) {
  const header = readHeader(text, 'a.md');
  assert.ok(header.managed);
  assert.deepEqual(header.findings, []);
  assert.ok(header.fields);
  return header.fields;
}

/**
 * Expects exactly one finding, on the given line.
 * @param {string} text
 * @param {number} line
 * @param {RegExp} detail
 */
function assertOneFinding(text, line, detail) {
  const header = readHeader(text, 'a.md');
  assert.ok(header.managed);
  assert.equal(header.findings.length, 1, JSON.stringify(header.findings));
  const [finding] = header.findings;
  assert.ok(finding);
  assert.equal(finding.rule, 'header');
  assert.equal(finding.level, 'error');
  assert.equal(finding.file, 'a.md');
  assert.equal(finding.line, line);
  assert.match(finding.detail ?? '', detail);
}

describe('readHeader: accepted forms', () => {
  const full = managed(
    'supersedes:', '  - 2026-10-09-old-design.md',
    'code:', '  - src/install/', '  - src/setup.ts',
    'plans:', '  - ../plans/2026-12-20-setup.md',
  );
  const expected = {
    status: 'approved',
    verified: DATE,
    supersedes: ['2026-10-09-old-design.md'],
    code: ['src/install/', 'src/setup.ts'],
    plans: ['../plans/2026-12-20-setup.md'],
  };

  test('single values and lists', () => assert.deepEqual(fieldsOf(full), expected));
  test('Windows line endings', () => assert.deepEqual(fieldsOf(full.replaceAll('\n', '\r\n')), expected));
  test('a byte order mark before the header', () => assert.deepEqual(fieldsOf(`\uFEFF${full}`), expected));
  test('empty lists', () => {
    const fields = fieldsOf(managed('supersedes: []', 'code: []', 'plans: []'));
    assert.deepEqual([fields.supersedes, fields.code, fields.plans], [[], [], []]);
  });
  test('missing lists count as empty', () => assert.deepEqual(fieldsOf(managed()).code, []));
  test('list items without indentation', () => assert.deepEqual(fieldsOf(managed('code:', '- src/')).code, ['src/']));
  test('comments and blank lines', () => {
    const fields = fieldsOf(managed('# note', '', 'code: # governed', '  # more', '  - src/a#b.ts # why'));
    assert.deepEqual(fields.code, ['src/a#b.ts']);
  });
  test('spaces and non-English letters in paths', () => {
    assert.deepEqual(fieldsOf(managed('code:', '  - src/my café/日本.ts')).code, ['src/my café/日本.ts']);
  });
  for (const status of ['draft', 'approved', 'built', 'implemented', 'superseded', 'abandoned']) {
    test(`status ${status}`, () => {
      assert.equal(fieldsOf(doc(`status: ${status}`, `verified: ${DATE}`)).status, status);
    });
  }
  test('a header that is the whole file', () => {
    assert.equal(fieldsOf(`---\nstatus: draft\nverified: ${DATE}\n---`).status, 'draft');
  });
});

describe('readHeader: not managed', () => {
  /** @type {[string, string][]} */
  const cases = [
    ['an empty file', ''],
    ['no header', '# Title\n\nText\n'],
    ['only status', doc('status: whatever')],
    ['only verified', doc(`verified: ${DATE}`)],
    ['status inside another field', doc('metadata:', '  status: approved', `verified: ${DATE}`)],
    ['a header that is not at the top', `\n${managed()}`],
    ['a horizontal rule at the top', '---\n\n# Title\n\nText\n'],
    ['fields named only in the body', `---\n\n# Title\n\nstatus: x\nverified: y\n`],
  ];
  for (const [name, text] of cases) {
    test(name, () => assert.deepEqual(readHeader(text, 'a.md'), { managed: false }));
  }
});

describe('readHeader: errors, one finding with its line', () => {
  test('invalid status', () => assertOneFinding(doc('status: done', `verified: ${DATE}`), 2, /status/));
  test('empty status', () => assertOneFinding(doc('status:', `verified: ${DATE}`), 2, /status/));
  test('quoted status', () => assertOneFinding(doc('status: "built"', `verified: ${DATE}`), 2, /status/));
  for (const date of ['2026-12-25', 'yesterday', '2026-02-30T00:00:00Z', '2026-12-25T14:30:00', '2026-12-25T25:00:00Z', '']) {
    test(`invalid date "${date}"`, () => assertOneFinding(doc('status: draft', `verified: ${date}`), 3, /verified/));
  }
  test('a list where a single value belongs', () => {
    assertOneFinding(doc('status:', '  - built', '  - draft', `verified: ${DATE}`), 2, /status/);
  });
  test('a list after a single value', () => {
    assertOneFinding(doc('status: built', '  - draft', `verified: ${DATE}`), 3, /status/);
  });
  test('a single value where a list belongs', () => assertOneFinding(managed('code: src/'), 4, /code/));
  test('a list on one line', () => assertOneFinding(managed('code: [a, b]'), 4, /code/));
  test('a list field left empty', () => assertOneFinding(managed('code:', 'plans: []'), 4, /code/));
  test('an empty list item', () => assertOneFinding(managed('code:', '  -', '  - src/'), 5, /code/));
  test('items after an empty list', () => assertOneFinding(managed('code: []', '  - src/'), 5, /code/));
  for (const item of ['"src/"', "'src/'", 'path: src/', '[a]', '{a: b}', '*x', '- a']) {
    test(`an item that is not plain text: ${item}`, () => {
      assertOneFinding(managed('plans:', `  - ${item}`), 5, /plans/);
    });
  }
  test('a control character in an item', () => assertOneFinding(managed('plans:', '  - a\u0000b.md'), 5, /plans/));
  test('a repeated field', () => assertOneFinding(managed('status: built'), 4, /status/));
  test('a header that never closes', () => {
    assertOneFinding(`---\nstatus: draft\nverified: ${DATE}\n\n# Title\n\nText\n`, 1, /never closes/);
  });
  test('a header closed only by a rule in the body', () => {
    const text = `---\nstatus: draft\nverified: ${DATE}\nplans:\n  - a.md\n\n# Title\n\nSome text\n\n- "item"\n\n---\n`;
    assertOneFinding(text, 9, /not part of a header/);
  });
  test('line numbers with Windows line endings', () => {
    assertOneFinding(managed('code: src/').replaceAll('\n', '\r\n'), 4, /code/);
  });
  test('two separate mistakes give two findings', () => {
    const header = readHeader(doc('status: done', 'verified: soon'), 'a.md');
    assert.ok(header.managed);
    assert.deepEqual(header.findings.map((f) => f.line), [2, 3]);
  });
});

describe('readHeader: order and stray lines', () => {
  test('findings are sorted by line', () => {
    const header = readHeader(doc('status: draft', 'verified: soon', 'status: built', 'code: x'), 'a.md');
    assert.ok(header.managed);
    assert.deepEqual(header.findings.map((f) => f.line), [3, 4, 5]);
  });
  test('a closing bracket after a Closeout field is not skipped', () => {
    assertOneFinding(managed('code: [', ']'), 5, /not part of a header/);
  });
});

describe('readHeader: unknown fields are skipped', () => {
  test('single, nested, multi-line and list forms', () => {
    const fields = fieldsOf(managed(
      'title: "Anything: goes"', 'tags: [a, b]', 'owner:', '  name: x', '  status: nonsense', '  code:', '    - /abs',
      'notes: |', '  free text', '', '  - more', 'many: [', '  a', ']', 'list:', '- "x"', 'code:', '  - src/',
    ));
    assert.deepEqual(fields.code, ['src/']);
    assert.equal(fields.status, 'approved');
  });
  test('an unknown field may repeat', () => assert.equal(fieldsOf(managed('x: 1', 'x: 2')).status, 'approved'));
});

describe('readHeader: unsafe code entries', () => {
  const unsafe = ['/etc', '\\server\\x', 'C:/x', 'c:\\x', 'C:x', '..', '../x', 'a/../b', 'a\\..\\b', 'a/..', ':x', ':(glob)a', '-x', '--output=x'];
  for (const entry of unsafe) {
    test(`rejects ${entry}`, () => {
      assertOneFinding(managed('code:', `  - ${entry}`), 5, /code/);
      const header = readHeader(managed('code:', `  - ${entry}`, '  - src/'), 'a.md');
      assert.ok(header.managed && header.fields);
      assert.deepEqual(header.fields.code, ['src/'], 'only the safe entry is kept');
    });
  }
  for (const entry of ['.', 'src\\a', 'app/[...slug].ts', 'a..b', '.github/', 'a-b:c']) {
    test(`accepts ${entry}`, () => assert.deepEqual(fieldsOf(managed('code:', `  - ${entry}`)).code, [entry]));
  }
  test('plans may use ..', () => assert.deepEqual(fieldsOf(managed('plans:', '  - ../p.md')).plans, ['../p.md']));
});

describe('setField', () => {
  const NEW = '2027-01-02T03:04:05Z';

  /** @param {string} before @param {string} after */
  function assertVerifiedChange(before, after) {
    assert.deepEqual(setField(Buffer.from(before), 'verified', NEW), Buffer.from(after));
  }

  /** @type {[string, string][]} */
  const texts = [
    ['Unix line endings', managed('code: []')],
    ['Windows line endings', managed('code: []').replaceAll('\n', '\r\n')],
    ['mixed line endings', managed('code: []').replace('\n', '\r\n')],
    ['a byte order mark', `\uFEFF${managed()}`],
    ['no newline at the end', managed().trimEnd()],
    ['odd spacing and a comment', managed().replace(`verified: ${DATE}`, `verified:   ${DATE}  # by hand `)],
    ['the same date elsewhere', `${managed(`other: ${DATE}`, 'nested:', `  verified: ${DATE}`)}\nverified: ${DATE}\n`],
    ['non-English text', `${managed('title: à 日本')}\nà é\n`],
  ];
  for (const [name, text] of texts) {
    test(`changes only the value: ${name}`, () => {
      const at = text.search(/^verified:/m) + text.slice(text.search(/^verified:/m)).indexOf(DATE);
      assertVerifiedChange(text, text.slice(0, at) + NEW + text.slice(at + DATE.length));
    });
  }
  test('keeps bytes that are not valid UTF-8', () => {
    const tail = Buffer.from([0xff, 0xfe, 0x00, 0xe9]);
    const result = setField(Buffer.concat([Buffer.from(managed()), tail]), 'verified', NEW);
    assert.deepEqual(result.subarray(-4), tail);
  });
  test('does not change its input', () => {
    const input = Buffer.from(managed());
    setField(input, 'verified', NEW);
    assert.deepEqual(input, Buffer.from(managed()));
  });
  test('fills in an empty value', () => {
    assertVerifiedChange(doc('status: draft', 'verified:'), doc('status: draft', `verified: ${NEW}`));
    assertVerifiedChange(doc('status: draft', 'verified: # soon'), doc('status: draft', `verified: ${NEW} # soon`));
  });
  test('replaces an invalid value', () => {
    assertVerifiedChange(doc('status: draft', 'verified: last week'), doc('status: draft', `verified: ${NEW}`));
  });
  test('changes status', () => {
    assert.equal(setField(Buffer.from(managed()), 'status', 'built').toString(), managed().replace('approved', 'built'));
  });
  test('refuses an invalid new value', () => {
    assert.throws(() => setField(Buffer.from(managed()), 'status', 'done'), /status/);
    assert.throws(() => setField(Buffer.from(managed()), 'verified', `${NEW}\nx: 1`), /verified/);
  });
  test('refuses a file that is not managed, or a header it cannot change safely', () => {
    assert.throws(() => setField(Buffer.from('# Title\n'), 'verified', NEW), /no Closeout header/);
    assert.throws(() => setField(Buffer.from(`---\nstatus: draft\nverified: ${DATE}\n`), 'verified', NEW), /never closes/);
    assert.throws(() => setField(Buffer.from(managed(`verified: ${DATE}`)), 'verified', NEW), /more than once/);
    assert.throws(() => setField(Buffer.from(doc('status: draft', 'verified:', '  - x')), 'verified', NEW), /verified/);
  });
});
