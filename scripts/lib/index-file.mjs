// Builds INDEX.md, the overview of a folder's specs, and notices when it is out of date.

import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { STATUSES } from './header.mjs';
import { parseMarkdown } from './markdown.mjs';
import { replacedFiles } from './spec-rules.mjs';
import { printable } from './text.mjs';

/** @typedef {import('./header.mjs').Finding} Finding */
/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Spec} Spec */

/**
 * An index as it is and as it should be. `current` is null when there is none, `ours` is false when someone else wrote it.
 * @typedef {{ file: string, wanted: string, current: string | null, ours: boolean }} Index
 */

// An index is recognized by the first part only, so that the rest can be reworded later.
const MARK = '<!-- Written by `closeout index`.';
const NOTE = `${MARK} Don't edit it: changes made by hand are lost. -->`;

/** @param {Project} project @returns {Finding[]} */
export function checkIndexes(project) {
  return findIndexes(project).flatMap(/** @returns {Finding[]} */ ({ file, wanted, current, ours }) => {
    if (!ours) return [{ rule: 'other-index', level: 'info', file, detail: 'not written by Closeout, so it is left alone' }];
    if (isSame(current, wanted)) return [];
    const problem = current === null ? 'there is no index yet' : 'the index is out of date';
    return [{ rule: 'outdated-index', level: 'warning', file, detail: `${problem}; closeout index writes it` }];
  });
}

/**
 * Writes every index that is missing or out of date, except where someone else's file is in the way.
 * @param {Project} project
 * @returns {{ file: string, result: 'written' | 'unchanged' | 'not-ours' }[]}
 */
export function writeIndexes(project) {
  return findIndexes(project).map(({ file, wanted, current, ours }) => {
    if (!ours) return { file, result: 'not-ours' };
    if (isSame(current, wanted)) return { file, result: 'unchanged' };
    writeFileSync(join(project.root, file), wanted);
    return { file, result: 'written' };
  });
}

/** Git may change line endings when it checks a file out. @param {string | null} current @param {string} wanted */
function isSame(current, wanted) {
  return current?.replaceAll('\r\n', '\n') === wanted;
}

/** @param {Project} project @returns {Index[]} */
function findIndexes(project) {
  const replacements = findReplacements(project);
  const withSpecs = new Set(project.specs.map(({ file }) => posix.dirname(file)));
  const folders = new Set([...withSpecs, ...project.indexes.map((file) => posix.dirname(file))]);

  return [...folders].sort().flatMap((folder) => {
    const file = posix.join(folder, 'INDEX.md');
    const { current, ours } = readIndex(join(project.root, file));
    // Our own index stays, now empty, when its last spec is gone. Anyone else's is not our business there.
    if (!ours && !withSpecs.has(folder)) return [];
    const specs = project.specs.filter((spec) => posix.dirname(spec.file) === folder);
    return [{ file, wanted: build(folder, specs, replacements), current, ours }];
  });
}

/** @param {string} path @returns {{ current: string | null, ours: boolean }} */
function readIndex(path) {
  const stats = lstatSync(path, { throwIfNoEntry: false });
  if (!stats) return { current: null, ours: true };
  // Writing through a link could change a file outside the project.
  if (!stats.isFile()) return { current: null, ours: false };
  const current = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  return { current, ours: current.startsWith(MARK) };
}

/** The specs that replace each file. @param {Project} project */
function findReplacements(project) {
  /** @type {Map<string, Spec[]>} */
  const replacements = new Map();
  for (const spec of project.specs) {
    for (const file of new Set(replacedFiles(project, spec))) {
      replacements.set(file, [...(replacements.get(file) ?? []), spec]);
    }
  }
  return replacements;
}

/** @param {string} folder @param {Spec[]} specs @param {Map<string, Spec[]>} replacements */
function build(folder, specs, replacements) {
  const groups = [null, ...STATUSES].flatMap((status) => {
    const entries = specs
      .filter((spec) => (spec.fields?.status ?? null) === status)
      .map((spec) => {
        const newer = (replacements.get(spec.file) ?? []).map((other) => link(folder, other));
        return `- ${link(folder, spec)}${newer.length > 0 ? `, replaced by ${newer.join(' and ')}` : ''}`;
      });
    const heading = status === null ? 'Status missing or invalid' : `${status.charAt(0).toUpperCase()}${status.slice(1)}`;
    return entries.length > 0 ? [`## ${heading}\n\n${entries.join('\n')}`] : [];
  });
  if (groups.length === 0) groups.push('No specs with a Closeout header.');
  return `${[NOTE, '# Specs', ...groups].join('\n\n')}\n`;
}

/** @param {string} folder @param {Spec} spec */
function link(folder, { file, text }) {
  const title = linkText(parseMarkdown(text).title) || linkText(posix.basename(file));
  // Only what would break the link is encoded, so that names in other languages stay readable.
  const target = posix.relative(folder, file).replace(/[\s%()<>\\#?&:`]/g, encodeCharacter);
  return `[${title}](${target})`;
}

/** @param {string} character */
function encodeCharacter(character) {
  return character === '(' ? '%28' : character === ')' ? '%29' : encodeURIComponent(character);
}

/**
 * Makes a title safe to use as the text of a link: no links inside it, and no brackets or comments that end the link or
 * hide what follows. Inline code is kept as it is.
 * @param {string} title
 */
function linkText(title) {
  const CODE = /((?<![`\\])(?:`+)(?!`).*?(?<!`)`+(?!`))/;
  return printable(title, ' ')
    .split(CODE)
    .map((part, index) => (index % 2 === 1 && sameTicks(part) ? part : escape(part)))
    .join('')
    .trim();
}

/** Whether inline code starts and ends with the same number of backticks. @param {string} code */
function sameTicks(code) {
  return /^`+/.exec(code)?.[0] === /`+$/.exec(code)?.[0];
}

/** @param {string} text */
function escape(text) {
  return text
    .replace(/<!--.*?-->/g, '')
    .replace(/!?\[([^[\]]*)\]\([^()]*\)/g, '$1')
    .replace(/\\[!-/:-@[-`{-~]|[\\[\]<`]/g, (match) => (match.length === 2 ? match : `\\${match}`));
}
