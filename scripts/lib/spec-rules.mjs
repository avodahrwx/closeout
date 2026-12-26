// Spec rules that need only the files, not git history.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { ABSOLUTE } from './header.mjs';
import { parseMarkdown } from './markdown.mjs';
import { lookUp, resolveIn, toProjectPath } from './project.mjs';

/** @typedef {import('./header.mjs').Finding} Finding */
/** @typedef {import('./header.mjs').Status} Status */
/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {import('./project.mjs').Spec} Spec */

/** @type {readonly (Status | null | undefined)[]} */
const CLOSED = ['implemented', 'superseded', 'abandoned'];
const OUTCOME = /^(?:\d+[.)]?[ \t]+)?outcome(?:[ \t]*[:(—–-].*)?$/i;

/** @param {Project} project @returns {Finding[]} */
export function checkSpecs(project) {
  const findings = project.specs.flatMap((spec) => [
    ...spec.findings,
    ...checkLinks(project, spec),
    ...checkSupersedes(project, spec),
    ...checkCode(project, spec),
    ...checkPlans(project, spec),
    ...checkOutcome(spec),
  ]);
  // A plan or an old spec can be reached from several specs.
  const seen = new Set();
  return findings.filter(({ rule, file, line, detail }) => {
    const key = JSON.stringify(rule === 'open-plan' || rule === 'not-superseded' ? [rule, file] : [rule, file, line, detail]);
    return !seen.has(key) && seen.add(key);
  });
}

/** Relative links in one document. @param {{ root: string }} project @param {{ file: string, text: string }} document @returns {Finding[]} */
export function checkLinks({ root }, { file, text }) {
  return parseMarkdown(text).links.flatMap(({ target, line }) => {
    const path = target.replace(/[?#].*$/s, '');
    // Websites and other schemes, headings in this file, and paths from the root of a website.
    if (!path || /^(?:[a-z][a-z0-9+.-]*:|[/\\])/i.test(path)) return [];
    const decoded = decodePath(path);
    if (ABSOLUTE.test(decoded)) return [];
    const problem = missing(root, posix.dirname(file), decoded);
    return problem ? [{ rule: 'broken-link', level: 'error', file, line, detail: `${target} ${problem}` }] : [];
  });
}

/**
 * The files this spec replaces, as project paths. A draft or abandoned spec replaces nothing, nor does a spec itself.
 * @param {Project} project @param {Spec} spec
 */
export function replacedFiles({ root }, { file, fields }) {
  if (!fields?.status || fields.status === 'draft' || fields.status === 'abandoned') return [];
  return fields.supersedes
    .map((entry) => toProjectPath(root, resolveIn(root, posix.dirname(file), entry)))
    .filter((oldFile) => oldFile !== file);
}

/** @param {Project} project @param {Spec} spec @returns {Finding[]} */
function checkSupersedes(project, spec) {
  const { file, fields } = spec;
  /** @type {Finding[]} */
  const missingFiles = (fields?.supersedes ?? []).flatMap((entry) => {
    const problem = missing(project.root, posix.dirname(file), entry);
    return problem ? [{ rule: 'missing-superseded', level: 'error', file, detail: `${entry} ${problem}` }] : [];
  });
  /** @type {Finding[]} */
  const stillOpen = replacedFiles(project, spec).flatMap((oldFile) => {
    const oldStatus = project.specs.find((other) => other.file === oldFile)?.fields?.status;
    if (!oldStatus || oldStatus === 'superseded') return [];
    return [{ rule: 'not-superseded', level: 'error', file: oldFile, detail: `status is ${oldStatus}, but ${file} replaces it` }];
  });
  return [...missingFiles, ...stillOpen];
}

/** @param {Project} project @param {Spec} spec @returns {Finding[]} */
function checkCode({ root }, { file, fields }) {
  if (fields?.status !== 'implemented') return [];
  return fields.code.flatMap((entry) => {
    const problem = missing(root, '', entry);
    return problem ? [{ rule: 'missing-code', level: 'error', file, detail: `${entry} ${problem}` }] : [];
  });
}

/** @param {Project} project @param {Spec} spec @returns {Finding[]} */
function checkPlans({ root }, { file, fields }) {
  return (fields?.plans ?? []).flatMap((entry) => {
    const problem = missing(root, posix.dirname(file), entry);
    if (problem) return [{ rule: 'missing-plan', level: 'error', file, detail: `${entry} ${problem}` }];
    if (!CLOSED.includes(fields?.status)) return [];

    return planFiles(resolveIn(root, posix.dirname(file), entry))
      .filter((path) => !parseMarkdown(readFileSync(path, 'utf8')).hasBanner)
      .map((path) => ({
        rule: 'open-plan',
        level: 'error',
        file: toProjectPath(root, path),
        detail: `no banner right after the title, but ${file} is ${fields?.status}`,
      }));
  });
}

/** The plan itself, or every Markdown file directly in a folder. @param {string} path */
function planFiles(path) {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.md$/i.test(entry.name))
    .map((entry) => join(path, entry.name))
    .sort();
}

/** @param {Spec} spec @returns {Finding[]} */
function checkOutcome({ file, text, fields }) {
  const status = fields?.status;
  if (status !== 'built' && status !== 'implemented') return [];
  /** @type {Finding[]} */
  const findings = [];
  const outcome = parseMarkdown(text).headings.filter((heading) => OUTCOME.test(heading.text));
  if (!outcome.some((heading) => heading.hasBody)) {
    const detail = outcome.length > 0 ? 'the Outcome section is empty' : `status is ${status}, but there is no Outcome section`;
    findings.push({ rule: 'no-outcome', level: 'error', file, detail });
  }
  if (status === 'built') findings.push({ rule: 'waiting', level: 'warning', file, detail: 'built, but something is still to be checked' });
  return findings;
}

/** Says what is wrong with a path, or null. @param {string} root @param {string} from @param {string} path */
function missing(root, from, path) {
  const result = lookUp(root, resolveIn(root, from, path));
  if (result === 'found') return null;
  if (result === 'network') return 'leads to the network, so it was not looked up';
  return result === 'missing' ? 'does not exist' : 'exists only with different upper or lower case';
}

/** Turns %20 into a space and so on. @param {string} path */
export function decodePath(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path; // a plain % in a file name
  }
}
