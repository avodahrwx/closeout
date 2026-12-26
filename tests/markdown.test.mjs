import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseMarkdown } from '../scripts/lib/markdown.mjs';
import { BANNER } from './helpers.mjs';

/** @param {string} text */
const targets = (text) => parseMarkdown(text).links.map((link) => link.target);
/** @param {string} text */
const headings = (text) => parseMarkdown(text).headings.map((h) => `${h.level} ${h.text}`);

describe('links', () => {
  /** @type {[string, string, string[]][]} */
  const cases = [
    ['a plain link', '[a](b.md)', ['b.md']],
    ['two on a line, and an image', '[a](b.md) ![c](d.png)', ['b.md', 'd.png']],
    ['an image inside a link', '[![c](d.png)](b.md)', ['d.png', 'b.md']],
    ['a title', `[a](b.md "T") [c](d.md 'T')`, ['b.md', 'd.md']],
    ['angle brackets with spaces', '[a](<b c.md>)', ['b c.md']],
    ['brackets in the name', '[a](b_(c).md)', ['b_(c).md']],
    ['escaped characters', '[a](b\\_c.md)', ['b_c.md']],
    ['a reference definition', '[a][x]\n\n[x]: b.md "T"', ['b.md']],
    ['a footnote is not a link', 'a[^1]\n\n[^1]: b.md', []],
    ['an escaped bracket is not a link', '\\[a\\](b.md)', []],
    ['text over two lines', '[a\nb](c.md)', ['c.md']],
    ['inline code', '`[a](b.md)` and ``x ` [a](b.md)`` [c](d.md)', ['d.md']],
    ['inline code over two lines', '`x\n[a](b.md)` [c](d.md)', ['d.md']],
    ['a lone backtick does not hide a later paragraph', 'a ` b\n\n[a](b.md) ` c', ['b.md']],
    ['a lone backtick does not hide the next list item', '- a ` b\n- [a](b.md) ` c', ['b.md']],
    ['a fenced block', '```md\n[a](b.md)\n```\n[c](d.md)', ['d.md']],
    ['a tilde fence holding backticks', '~~~\n```\n[a](b.md)\n~~~\n[c](d.md)', ['d.md']],
    ['a longer fence holding a shorter one', '````\n```\n[a](b.md)\n```\n[a](b.md)\n````\n[c](d.md)', ['d.md']],
    ['a fence in a list', '- x\n\n  ```\n  [a](b.md)\n  ```\n\n  [c](d.md)', ['d.md']],
    ['a fence that never closes', '```\n[a](b.md)', []],
    ['an indented block', 'x\n\n    [a](b.md)\n\n[c](d.md)', ['d.md']],
    ['an indented paragraph in a list', '- x\n\n    [a](b.md)', ['b.md']],
    ['a comment', '<!-- [a](b.md)\n[a](b.md) --> [c](d.md)', ['d.md']],
    ['a comment mark in inline code', '`<!--` [a](b.md)\n\n-->', ['b.md']],
    ['the file header', '---\nx: "[a](b.md)"\n---\n[c](d.md)', ['d.md']],
  ];
  for (const [name, text, expected] of cases) {
    test(name, () => assert.deepEqual(targets(text), expected));
    test(`${name}, Windows line endings`, () => assert.deepEqual(targets(text.replaceAll('\n', '\r\n')), expected));
  }
  test('line numbers count the header', () => {
    assert.deepEqual(parseMarkdown('---\na: b\n---\n\nx [a](b.md)').links, [{ target: 'b.md', line: 5 }]);
  });
});

describe('headings', () => {
  test('levels, closing marks and underlined headings', () => {
    assert.deepEqual(headings('# A\n## B ##\n#no\nC\n===\n\nD\n---\n\n---\n'), ['1 A', '2 B', '1 C', '2 D']);
  });
  test('not in code', () => assert.deepEqual(headings('```\n# A\n```\n# B'), ['1 B']));
  test('hasBody', () => {
    const { headings: found } = parseMarkdown('## A\n\n## B\n\n### C\n\n## D\n<!-- x -->\n## E\n```\nx\n```\n## F\n\ntext');
    assert.deepEqual(found.map((h) => h.hasBody), [false, true, false, false, true, true]);
  });
});

describe('banner', () => {
  /** @type {[string, string, boolean][]} */
  const cases = [
    ['straight after the title', `# T\n\n${BANNER}\n\nText`, true],
    ['without a blank line', `# T\n${BANNER}`, true],
    ['superseded', '# T\n\n> **Status: superseded, 2026-12-25.** This', true],
    ['abandoned', '# T\n\n> **Status: abandoned, 2026-12-25.** This', true],
    ['after a file header', `---\na: b\n---\n# T\n\n${BANNER}`, true],
    ['at the top of a file without a title', `${BANNER}\n\nText`, true],
    ['none', '# T\n\nText', false],
    ['further down', `# T\n\nText\n\n${BANNER}`, false],
    ['after another quote', `# T\n\n> Do this now\n\n${BANNER}`, false],
    ['before the title', `${BANNER}\n\n# T\n\nText`, false],
    ['after a code block', `# T\n\n\`\`\`\nx\n\`\`\`\n\n${BANNER}`, false],
    ['in a code block', `# T\n\n\`\`\`\n${BANNER}\n\`\`\``, false],
    ['an open status', '# T\n\n> **Status: started, 2026-12-25.** This', false],
    ['no date', '# T\n\n> **Status: completed.** This', false],
  ];
  for (const [name, text, expected] of cases) {
    test(name, () => assert.equal(parseMarkdown(text).hasBanner, expected));
    test(`${name}, Windows line endings`, () => {
      assert.equal(parseMarkdown(text.replaceAll('\n', '\r\n')).hasBanner, expected);
    });
  }
});
