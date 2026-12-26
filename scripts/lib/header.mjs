// Reads a spec's header, and changes one field without touching anything else.
//
// This is not a YAML parser. For Closeout's own fields it accepts only the few forms the spec shows, and reports
// anything else. Fields it doesn't know belong to other tools and are skipped.

export const STATUSES = /** @type {const} */ (['draft', 'approved', 'built', 'implemented', 'superseded', 'abandoned']);

const SINGLE_FIELDS = /** @type {const} */ (['status', 'verified']);
const LIST_FIELDS = /** @type {const} */ (['supersedes', 'code', 'plans']);

/** @typedef {typeof STATUSES[number]} Status */
/** @typedef {typeof SINGLE_FIELDS[number]} SingleField */
/** @typedef {typeof LIST_FIELDS[number]} ListField */

/**
 * One result of a check. `detail` can contain text from a document, so the session-start report never shows it.
 * @typedef {object} Finding
 * @property {string} rule
 * @property {'error' | 'warning' | 'info'} level
 * @property {string} file relative to the project, or to the memory folder when `area` is `memory`
 * @property {'memory'} [area]
 * @property {number} [line]
 * @property {string} [detail]
 */

/**
 * The usable values. A field with a finding is null, or for a list, holds only its valid entries.
 * @typedef {object} Fields
 * @property {Status | null} status
 * @property {string | null} verified
 * @property {string[]} supersedes
 * @property {string[]} code
 * @property {string[]} plans
 */

/** @typedef {{ line: number, message: string }} Problem */
/** @typedef {{ line: number, text: string }} Line */
/** @typedef {{ key: string, line: number, value: string, children: Line[] }} Entry */

/**
 * `fields` is null when the header as a whole can't be read.
 * @typedef {{ managed: false } | { managed: true, fields: Fields | null, findings: Finding[] }} Header
 */

// Spaces and tabs are spelled out because `\s` also matches bytes of non-English letters in `setField`.
const FENCE = /^---[ \t]*$/;
const KEY = /^([^ \t#:][^:]*):(?=[ \t]|$)(.*)$/s;
const COMMENT = /(?:^|[ \t]+)#.*$/s;
const ITEM = /^[ \t]*-(?=[ \t]|$)(.*)$/s;
const BLANK_OR_COMMENT = /^[ \t]*(?:#.*)?$/s;
const CONTROL = /[\u0000-\u001f\u007f]/;
// Text that means something other than itself in YAML: quotes, one-line lists, nested lists, `key: value` and so on.
// Also network paths. On Windows, only looking at one signs in to its server.
export const ABSOLUTE = /^(?:[/\\]|[A-Za-z]:)/;
const NOT_PLAIN = /^["'[\]{}&*!|>%@`,]|^[-?:](?=[ \t]|$)|:(?=[ \t]|$)/;

/**
 * Reads the header at the top of a Markdown file.
 * @param {string} text
 * @param {string} file name to use in findings
 * @returns {Header}
 */
export function readHeader(text, file) {
  const header = split(text);
  if (!header) return { managed: false };

  /** @param {Problem} problem @returns {Finding} */
  const toFinding = ({ line, message }) => ({ rule: 'header', level: 'error', file, line, detail: message });
  if (header.problem) return { managed: true, fields: null, findings: [toFinding(header.problem)] };

  /** @type {Problem[]} */
  const problems = [];
  /** @type {Map<string, Entry>} */
  const known = new Map();
  for (const entry of header.entries) {
    if (!isKnown(entry.key)) continue;
    if (known.has(entry.key)) problems.push({ line: entry.line, message: `${entry.key} appears more than once` });
    else known.set(entry.key, entry);
  }

  const status = readSingle('status', known.get('status'), problems);
  const verified = readSingle('verified', known.get('verified'), problems);
  /** @type {Fields} */
  const fields = {
    status: STATUSES.find((s) => s === status) ?? null,
    verified,
    supersedes: readList('supersedes', known.get('supersedes'), problems),
    code: readList('code', known.get('code'), problems),
    plans: readList('plans', known.get('plans'), problems),
  };
  problems.sort((a, b) => a.line - b.line);
  return { managed: true, fields, findings: problems.map(toFinding) };
}

/**
 * Changes one single-value field, and returns the new file content. Every other byte stays the same.
 * Throws if the result would not be a valid value in a readable header.
 * @param {Uint8Array} bytes
 * @param {SingleField} field
 * @param {string} value
 * @returns {Buffer}
 */
export function setField(bytes, field, value) {
  const invalid = invalidValue(field, value);
  if (invalid) throw new Error(invalid);

  // One character per byte, so that content which isn't valid UTF-8 survives.
  const text = Buffer.from(bytes).toString('latin1');
  const header = split(text);
  if (!header) throw new Error('This file has no Closeout header');
  if (header.problem) throw new Error(`Line ${header.problem.line}: ${header.problem.message}`);

  const matches = header.entries.filter((entry) => entry.key === field);
  const [entry] = matches;
  if (!entry) throw new Error('This file has no Closeout header');
  if (matches.length > 1) throw new Error(`${field} appears more than once`);
  if (entry.children.length > 0) throw new Error(`${field} needs a single value on its own line`);

  const lines = text.split('\n');
  const line = lines[entry.line - 1] ?? '';
  const afterColon = line.indexOf(':', line.indexOf(field)) + 1;
  const rest = line.slice(afterColon);
  const gap = entry.value ? (/^[ \t]*/.exec(rest)?.[0] ?? '') : ' ';
  const tail = entry.value ? rest.slice(gap.length + entry.value.length) : rest;
  lines[entry.line - 1] = line.slice(0, afterColon) + gap + value + tail;
  return Buffer.from(lines.join('\n'), 'latin1');
}

/**
 * Splits a header into its top-level fields. Null when the file isn't managed.
 * @param {string} text
 * @returns {{ entries: Entry[], problem: Problem | null } | null}
 */
function split(text) {
  // The second form is how a byte order mark looks when read one character per byte.
  const lines = text.replace(/^(?:\uFEFF|\u00EF\u00BB\u00BF)/, '').split('\n').map((line) => line.replace(/\r$/, ''));
  if (!FENCE.test(lines[0] ?? '')) return null;

  const fence = lines.findIndex((line, index) => index > 0 && FENCE.test(line));
  const blank = lines.findIndex((line) => /^[ \t]*$/.test(line));
  const end = fence > 0 ? fence : blank > 0 ? blank : lines.length;
  const body = lines.slice(1, end);

  const keys = new Set(body.map((line) => KEY.exec(line)?.[1]));
  if (!SINGLE_FIELDS.every((field) => keys.has(field))) return null;
  if (fence < 0) return { entries: [], problem: { line: 1, message: 'the header never closes: its last --- is missing' } };

  /** @type {Entry[]} */
  const entries = [];
  for (const [index, text] of body.entries()) {
    const line = index + 2;
    if (BLANK_OR_COMMENT.test(text)) continue;
    const key = KEY.exec(text);
    const current = entries.at(-1);
    if (key) entries.push({ key: key[1] ?? '', line, value: clean(key[2] ?? ''), children: [] });
    else if (current && (/^[ \t]/.test(text) || ITEM.test(text))) current.children.push({ line, text });
    else if (current && !isKnown(current.key) && /^[\]}]/.test(text)) continue;
    else return { entries: [], problem: { line, message: 'this line is not part of a header: is the last --- missing?' } };
  }
  return { entries, problem: null };
}

/** Removes a comment and the space around a value. @param {string} text */
function clean(text) {
  return text.replace(COMMENT, '').replace(/^[ \t]+|[ \t]+$/g, '');
}

/** @param {string} key */
function isKnown(key) {
  return [...SINGLE_FIELDS, ...LIST_FIELDS].some((field) => field === key);
}

/**
 * @param {SingleField} field
 * @param {Entry | undefined} entry
 * @param {Problem[]} problems
 * @returns {string | null}
 */
function readSingle(field, entry, problems) {
  if (!entry) return null;
  const [child] = entry.children;
  const message = child ? `${field} needs a single value on its own line` : invalidValue(field, entry.value);
  if (!message) return entry.value;
  problems.push({ line: child && entry.value ? child.line : entry.line, message });
  return null;
}

/**
 * @param {ListField} field
 * @param {Entry | undefined} entry
 * @param {Problem[]} problems
 * @returns {string[]}
 */
function readList(field, entry, problems) {
  if (!entry) return [];
  const [first] = entry.children;
  if (entry.value === '[]' && first) {
    problems.push({ line: first.line, message: `${field} is marked empty with [], but has entries` });
    return [];
  }
  if (entry.value === '[]') return [];
  if (entry.value || !first) {
    problems.push({ line: entry.line, message: `${field} needs one entry per line, each starting with "- ", or []` });
    return [];
  }

  const values = [];
  for (const { line, text } of entry.children) {
    const item = ITEM.exec(text);
    const value = clean(item?.[1] ?? '');
    const message = item ? invalidItem(field, value) : `${field} has a line that is not an entry starting with "- "`;
    if (message) problems.push({ line, message });
    else values.push(value);
  }
  return values;
}

/**
 * Says what is wrong with a single value, or null.
 * @param {SingleField} field
 * @param {string} value
 */
function invalidValue(field, value) {
  if (field === 'status') {
    return STATUSES.some((s) => s === value) ? null : `status must be one of: ${STATUSES.join(', ')}`;
  }
  return isTimestamp(value) ? null : 'verified must be a UTC date and time like 2026-12-25T14:30:00Z';
}

/** @param {string} value */
function isTimestamp(value) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return false;
  const date = new Date(value);
  // Comparing it with itself catches dates that don't exist, such as 30 February.
  return !Number.isNaN(date.getTime()) && date.toISOString() === value.replace('Z', '.000Z');
}

/**
 * Says what is wrong with a list entry, or null.
 * @param {ListField} field
 * @param {string} value
 */
function invalidItem(field, value) {
  if (!value) return `${field} has an empty entry`;
  if (CONTROL.test(value)) return `${field} has an entry with a control character`;
  if (NOT_PLAIN.test(value)) return `${field} entries must be plain paths, without quotes, brackets or "key: value"`;
  if (ABSOLUTE.test(value)) return `${field} entries must be relative to the ${field === 'code' ? 'project root' : 'spec'}`;
  return field === 'code' ? unsafeCode(value) : null;
}

/** `code` entries are given to git, so only paths inside the project are allowed. @param {string} value */
function unsafeCode(value) {
  if (value.split(/[/\\]/).includes('..')) return 'code entries must not contain ..';
  if (/^[:-]/.test(value)) return 'code entries must not start with : or -';
  return null;
}
