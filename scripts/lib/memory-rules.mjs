// Finds Claude Code's memory folder for a project, and checks the notes in it. Never writes there.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { parseMarkdown } from './markdown.mjs';
import { isSafeToOpen, resolveIn, runGit } from './project.mjs';
import { checkLinks, decodePath } from './spec-rules.mjs';

/** @typedef {import('./header.mjs').Finding} Finding */
/** @typedef {import('./project.mjs').Project} Project */

/**
 * The folder, or why there is none to check. `expected` marks a project that simply has no notes.
 * @typedef {{ folder: string, problem?: never, expected?: never } | { folder?: never, problem: string, expected?: true }} Memory
 */
/** @typedef {{ file: string, text: string, header: Map<string, string> }} Note */

// Claude Code loads 200 lines or 25 KB of MEMORY.md. The warning comes before anything is lost.
const MAX_LINES = 160;
const MAX_BYTES = 20 * 1024;
const MAX_AGE_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

const LIST = 'MEMORY.md';
const LONGEST_NAME = 200;

/**
 * @param {Project} project
 * @param {string} cwd
 * @param {string} [option] the folder given with --memory
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Memory}
 */
export function findMemory(project, cwd, option, env = process.env) {
  if (option !== undefined) {
    const folder = resolve(cwd, option);
    if (!isFolder(folder)) throw new Error(`${option} is not a folder`);
    return { folder };
  }
  return findInSettings(project.root, configFolder(env), homeFolder(env)) ?? findDefault(project, projectsFolder(env));
}

/** Where Claude Code keeps a folder for each project. @param {NodeJS.ProcessEnv} [env] */
export function projectsFolder(env = process.env) {
  return join(configFolder(env), 'projects');
}

/** @param {NodeJS.ProcessEnv} env */
function configFolder(env) {
  return env['CLAUDE_CONFIG_DIR'] || join(homeFolder(env), '.claude');
}

/** @param {NodeJS.ProcessEnv} env */
function homeFolder(env) {
  return (process.platform === 'win32' ? env['USERPROFILE'] : env['HOME']) || homedir();
}

/**
 * The folder set by the user, or null. Settings an organization manages aren't read.
 * @param {string} root @param {string} config @param {string} home @returns {Memory | null}
 */
function findInSettings(root, config, home) {
  const own = join(config, 'settings.json');
  const files = [join(root, '.claude/settings.local.json'), join(root, '.claude/settings.json'), own];
  for (const file of files) {
    // The others come with the project, which someone else may have written.
    if (file !== own && !isSafeToOpen(root, file)) return { problem: `${file} leads to the network, so it was not read` };
    if (!existsSync(file)) continue;
    /** @type {unknown} */
    let settings;
    try {
      settings = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      settings = null;
    }
    // It might have named another folder, so the default can't be trusted.
    if (typeof settings !== 'object' || settings === null) return { problem: `${file} can't be read as settings` };
    if (!('autoMemoryDirectory' in settings)) continue;

    const value = settings.autoMemoryDirectory;
    const path = typeof value === 'string' ? value.replace(/^~(?=[/\\])/, () => home) : '';
    if (!isAbsolute(path)) return { problem: `autoMemoryDirectory in ${file} must be an absolute path or start with ~/` };
    const folder = resolve(path);
    if (file !== own && !isSafeToOpen(root, folder)) return { problem: `${folder}, set in ${file}, is on the network, which a project can't choose` };
    return isFolder(folder) ? { folder } : { problem: `${folder}, set in ${file}, does not exist or can't be reached` };
  }
  return null;
}

/**
 * The folder Claude Code uses by itself, named after the path of the main checkout.
 * @param {Project} project @param {string} projects @returns {Memory}
 */
function findDefault(project, projects) {
  const name = mainCheckout(project).replace(/[^A-Za-z0-9]/g, '-');
  /** @type {Memory} */
  const none = { problem: 'no memory folder was found for this project', expected: true };
  if (name.length <= LONGEST_NAME) {
    const folder = join(projects, name, 'memory');
    return isFolder(folder) ? { folder } : none;
  }

  // A longer name is cut and gets a code at the end. How the code is made isn't documented.
  const start = name.slice(0, LONGEST_NAME);
  const folders = isFolder(projects)
    ? readdirSync(projects).filter((other) => other.startsWith(start)).map((other) => join(projects, other, 'memory')).filter(isFolder)
    : [];
  const [folder] = folders;
  if (!folder) return none;
  return folders.length === 1 ? { folder } : { problem: `${folders.length} folders fit this project's long path. Use --memory to choose one` };
}

/** Linked worktrees share the memory of the checkout they belong to. @param {Project} project */
function mainCheckout({ root, git }) {
  if (!git) return root;
  const { status, stdout } = runGit(root, ['rev-parse', '--git-common-dir']);
  const shared = resolve(root, stdout.replace(/\r?\n$/, ''));
  // In a submodule, for example, git's folder isn't inside the checkout and says nothing about where that is.
  return status === 0 && basename(shared) === '.git' ? dirname(shared) : root;
}

/** @param {string} path */
function isFolder(path) {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
  } catch {
    return false; // for example on a network drive that is offline
  }
}

/**
 * @param {string} folder
 * @param {number} [now]
 * @param {string} [projects] where to look for other projects' notes
 * @returns {{ findings: Finding[], notes: number }} files are relative to the memory folder
 */
export function checkMemory(folder, now = Date.now(), projects) {
  const files = readdirSync(folder)
    .filter((file) => /\.md$/i.test(file) && isSafeToOpen(folder, join(folder, file)) && statSync(join(folder, file), { throwIfNoEntry: false })?.isFile())
    .sort();
  const notes = files.filter((file) => file !== LIST).map((file) => {
    const text = readFileSync(join(folder, file), 'utf8');
    return { file, text, header: readNoteHeader(text) };
  });
  const list = files.includes(LIST) ? readFileSync(join(folder, LIST), 'utf8') : null;

  const findings = [
    ...(list === null ? [] : checkLinks({ root: folder }, { file: LIST, text: list })),
    ...checkListed(folder, notes, list),
    ...checkSize(list ?? ''),
    ...checkAge(folder, notes, now),
    ...checkNames(notes, list ?? '', projects),
  ];
  return { findings: findings.map((finding) => ({ ...finding, area: 'memory' })), notes: notes.length };
}

/** @param {string} folder @param {Note[]} notes @param {string | null} list @returns {Finding[]} */
function checkListed(folder, notes, list) {
  if (list === null) {
    if (notes.length === 0) return [];
    return [{ rule: 'unlisted-note', level: 'warning', file: LIST, detail: `does not exist, so none of the notes are listed (${notes.length})` }];
  }
  const { links, names } = parseMarkdown(list);
  // Upper and lower case are ignored here, because a difference is already reported as a broken link.
  const listed = new Set(links.map(({ target }) =>
    relative(folder, resolveIn(folder, '', decodePath(target.replace(/[?#].*$/s, '')))).toLowerCase()));
  const named = new Set(names.map(({ target }) => target.toLowerCase()));
  return notes
    .filter((note) => !listed.has(note.file.toLowerCase()) && !namesOf(note).some((name) => named.has(name)))
    .map(({ file }) => ({ rule: 'unlisted-note', level: 'warning', file, detail: `not listed in ${LIST}` }));
}

/** @param {string} list @returns {Finding[]} */
function checkSize(list) {
  const lines = list.replace(/\n$/, '').split('\n').length;
  const bytes = Buffer.byteLength(list);
  if (lines <= MAX_LINES && bytes <= MAX_BYTES) return [];
  const detail = `${lines} lines, ${(bytes / 1024).toFixed(1)} KB. Claude Code loads only the first 200 lines or 25 KB`;
  return [{ rule: 'long-memory', level: 'warning', file: LIST, detail }];
}

/** @param {string} folder @param {Note[]} notes @param {number} now @returns {Finding[]} */
function checkAge(folder, notes, now) {
  return notes.flatMap(({ file, header }) => {
    const dates = ['verified', 'modified'].map((key) => readDate(header.get(key))).filter((date) => date !== null);
    const latest = dates.length > 0 ? Math.max(...dates) : statSync(join(folder, file)).mtimeMs;
    if (now - latest <= MAX_AGE_DAYS * DAY) return [];
    const detail = `last changed or confirmed ${Math.floor((now - latest) / DAY)} days ago`;
    return [{ rule: 'old-note', level: 'info', file, detail }];
  });
}

/**
 * A project may link to another's note, so only a note that exists nowhere is reported.
 * @param {Note[]} notes @param {string} list @param {string | undefined} projects @returns {Finding[]}
 */
function checkNames(notes, list, projects) {
  const known = new Set([...notes.flatMap(namesOf), ...(projects === undefined ? [] : namesInOtherProjects(projects))]);
  return [{ file: LIST, text: list }, ...notes].flatMap(({ file, text }) => {
    /** @type {Map<string, Finding>} */
    const unknown = new Map();
    for (const { target, line } of parseMarkdown(text).names) {
      const name = target.toLowerCase();
      if (known.has(name) || unknown.has(name)) continue;
      unknown.set(name, { rule: 'unknown-note', level: 'info', file, line, detail: `no project has a note named ${target}` });
    }
    return [...unknown.values()];
  });
}

/** From file names only: what other projects' notes say is not our business. @param {string} projects */
function namesInOtherProjects(projects) {
  if (!isFolder(projects)) return [];
  return readdirSync(projects)
    .map((project) => join(projects, project, 'memory'))
    .filter(isFolder)
    .flatMap((folder) => readdirSync(folder))
    .filter((file) => /\.md$/i.test(file))
    .flatMap(namesOfFile);
}

/** @param {string} file */
function namesOfFile(file) {
  return [file, file.replace(/\.md$/i, '')].map((name) => name.toLowerCase());
}

/** What a [[link]] can call this note, in lower case. @param {Note} note */
function namesOf({ file, header }) {
  return [...namesOfFile(file), (header.get('name') ?? '').toLowerCase()];
}

/**
 * The name and dates in a note's header. Claude Code moves the dates into the `metadata` block.
 * @param {string} text
 */
function readNoteHeader(text) {
  /** @type {Map<string, string>} */
  const values = new Map();
  const lines = text.replace(/^\uFEFF/, '').split('\n').map((line) => line.trimEnd());
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end < 0) return values;

  let block = '';
  for (const line of lines.slice(1, end)) {
    const [, indent = '', key = '', rest = ''] = /^([ \t]*)([\w-]+):(.*)$/.exec(line) ?? [];
    if (!indent && key) block = key;
    if (!['name', 'verified', 'modified'].includes(key) || (indent && (block !== 'metadata' || key === 'name'))) continue;
    values.set(key, rest.replace(/[ \t]+#.*$/, '').trim().replace(/^(["'])(.*)\1$/, '$2'));
  }
  return values;
}

/** @param {string | undefined} value */
function readDate(value) {
  if (!value || !/^\d{4}-\d\d-\d\d(?:$|[T ])/.test(value)) return null;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : date;
}
