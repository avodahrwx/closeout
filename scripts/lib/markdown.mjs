// Finds headings, links and the plan banner in Markdown, ignoring anything inside code or comments.
//
// This is not a full Markdown parser. It covers what specs and plans use, and works line by line.

/** @typedef {{ level: number, text: string, line: number, hasBody: boolean }} Heading */
/** @typedef {{ target: string, line: number }} Link */
/** `title` keeps its Markdown, and is empty when there is none. `names` are the [[links]] memory notes use. */
/** @typedef {{ title: string, headings: Heading[], links: Link[], names: Link[], hasBanner: boolean }} Markdown */

const BLANK = /^[ \t]*$/;
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]/;
const OPEN_FENCE = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?(`{3,}|~{3,})(.*)$/s;
const CLOSE_FENCE = /^[ \t>]*(`{3,}|~{3,})[ \t]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t](.*))?$/s;
const NOT_A_PARAGRAPH = /^[ \t]*(?:[#>|]|(?:[-*+]|\d+[.)])[ \t])/;
const INLINE_LINK = /(?<!\\)\]\([ \t]*(<[^<>]*>|[^ \t()]*(?:\([^ \t()]*\)[^ \t()]*)*)(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^()]*\)))?[ \t]*\)/g;
const DEFINITION = /^ {0,3}\[(?!\^)[^\]]+\]:[ \t]*(<[^<>]*>|[^ \t]+)/;
const BANNER = /^ {0,3}>[ \t]*\*\*Status: (?:completed|superseded|abandoned), \d{4}-\d\d-\d\d\.\*\*/;

/** @param {string} text @returns {Markdown} */
export function parseMarkdown(text) {
  const original = text.replace(/^\uFEFF/, '').split('\n').map((line) => line.replace(/\r$/, ''));
  const { lines, inCode } = hideCodeAndComments(hideFileHeader(original));

  const headings = findHeadings(lines, inCode);
  return {
    title: findTitle(original, headings),
    headings,
    links: findLinks(lines),
    names: findNames(lines),
    hasBanner: startsWithBanner(lines, inCode, headings),
  };
}

/** The first top-level heading as written, because `headings` has inline code blanked. @param {string[]} original @param {Heading[]} headings */
function findTitle(original, headings) {
  const line = headings.find((heading) => heading.level === 1)?.line;
  if (line === undefined) return '';
  const match = HEADING.exec(original[line - 1] ?? '');
  return match ? headingText(match) : (original[line - 2] ?? '').trim();
}

/** Without the # marks that may also close a heading. @param {RegExpExecArray} match from HEADING */
function headingText(match) {
  return (match[2] ?? '').trim().replace(/(?:^|[ \t]+)#+$/, '');
}

/** Blanks the block between --- lines at the top, so that line numbers stay right. @param {string[]} lines */
function hideFileHeader(lines) {
  if (!/^---[ \t]*$/.test(lines[0] ?? '')) return lines;
  const end = lines.findIndex((line, index) => index > 0 && /^---[ \t]*$/.test(line));
  return end < 0 ? lines : lines.map((line, index) => (index <= end ? '' : line));
}

/** Blanks code and comments. `inCode` marks lines that belong to a code block. @param {string[]} source */
function hideCodeAndComments(source) {
  const lines = [...source];
  /** @type {boolean[]} */
  const inCode = source.map(() => false);
  /** @param {number} index */
  const hide = (index) => {
    lines[index] = '';
    inCode[index] = true;
  };

  let fence = '';
  let inList = false;
  for (const [index, line] of source.entries()) {
    if (fence) {
      const close = CLOSE_FENCE.exec(line)?.[1] ?? '';
      hide(index);
      if (close.startsWith(fence)) fence = '';
      continue;
    }
    const [, marks = '', info = ''] = OPEN_FENCE.exec(line) ?? [];
    if (marks && !(marks.startsWith('`') && info.includes('`'))) {
      fence = marks;
      hide(index);
      continue;
    }
    if (BLANK.test(line)) continue;

    const afterBreak = index === 0 || BLANK.test(source[index - 1] ?? '') || inCode[index - 1] === true;
    if (/^(?: {4}| {0,3}\t)/.test(line)) {
      // In a list, an indented paragraph is text. Elsewhere it is code.
      if (!inList && afterBreak) hide(index);
    } else if (LIST_ITEM.test(line)) inList = true;
    else if (/^[^ ]/.test(line) && afterBreak) inList = false;
  }

  for (const [start, end] of paragraphs(lines)) {
    const joined = lines.slice(start, end).join('\n').replace(/(?<![`\\])(`+)(?!`)(.*?)(?<!`)\1(?!`)/gs, blankOut);
    lines.splice(start, end - start, ...joined.split('\n'));
  }
  return { lines: lines.join('\n').replace(/<!--.*?-->/gs, blankOut).split('\n'), inCode };
}

/** @param {string} text */
function blankOut(text) {
  return text.replace(/[^\n]/g, ' ');
}

/** Ranges of lines that inline code can't reach out of. @param {string[]} lines @returns {[number, number][]} */
function paragraphs(lines) {
  /** @type {[number, number][]} */
  const ranges = [];
  let start = 0;
  for (let index = 1; index <= lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (index < lines.length && !BLANK.test(line) && !NOT_A_PARAGRAPH.test(line)) continue;
    ranges.push([start, index]);
    start = index;
  }
  return ranges;
}

/** @param {string[]} lines @param {boolean[]} inCode @returns {Heading[]} */
function findHeadings(lines, inCode) {
  /** @type {Heading[]} */
  const headings = [];
  for (const [index, line] of lines.entries()) {
    const match = HEADING.exec(line);
    if (match) {
      headings.push({ level: match[1]?.length ?? 1, text: headingText(match), line: index + 1, hasBody: false });
      continue;
    }
    const above = lines[index - 1] ?? '';
    if (/^ {0,3}(?:=+|-+)[ \t]*$/.test(line) && !BLANK.test(above) && !NOT_A_PARAGRAPH.test(above)) {
      headings.push({ level: line.includes('=') ? 1 : 2, text: above.trim(), line: index + 1, hasBody: false });
    }
  }
  for (const [index, heading] of headings.entries()) {
    const next = headings.slice(index + 1).find((other) => other.level <= heading.level);
    const end = next ? next.line - 1 : lines.length;
    heading.hasBody = lines.slice(heading.line, end).some((line, offset) => !BLANK.test(line) || inCode[heading.line + offset]);
  }
  return headings;
}

/** @param {string[]} lines @returns {Link[]} */
function findLinks(lines) {
  return lines.flatMap((line, index) => {
    const found = [...line.matchAll(INLINE_LINK)].map((match) => match[1] ?? '');
    const definition = DEFINITION.exec(line)?.[1];
    if (definition) found.push(definition);
    return found.map((raw) => ({ target: plainTarget(raw), line: index + 1 }));
  });
}

/** Without a heading or other text after the name, as in [[name#heading|text]]. @param {string[]} lines @returns {Link[]} */
function findNames(lines) {
  return lines.flatMap((line, index) =>
    [...line.matchAll(/\[\[([^\s[\]|#][^[\]|#]*)(?:[|#][^[\]]*)?\]\]/g)].map((match) => ({ target: (match[1] ?? '').trim(), line: index + 1 })));
}

/** Removes angle brackets and Markdown's escapes. @param {string} raw */
function plainTarget(raw) {
  return raw.replace(/^<(.*)>$/s, '$1').replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

/**
 * Whether the first thing after the title is the banner. Without a title, the first thing in the file.
 * @param {string[]} lines @param {boolean[]} inCode @param {Heading[]} headings
 */
function startsWithBanner(lines, inCode, headings) {
  const title = headings.find((heading) => heading.level === 1);
  const first = lines.findIndex((line, index) => index >= (title?.line ?? 0) && (!BLANK.test(line) || inCode[index]));
  return BANNER.test(lines[first] ?? '');
}
