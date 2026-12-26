// Finds the project's root folder and its specs, and resolves the paths they mention.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readHeader } from './header.mjs';

/** @typedef {import('./header.mjs').Fields} Fields */
/** @typedef {import('./header.mjs').Finding} Finding */

/**
 * A spec with a Closeout header. `file` is relative to the project root, with forward slashes.
 * @typedef {{ file: string, text: string, fields: Fields | null, findings: Finding[] }} Spec
 */

/**
 * `ignored` counts the files in `specs` folders that have no Closeout header. `indexes` are the INDEX.md files there.
 * @typedef {{ root: string, git: boolean, specs: Spec[], indexes: string[], ignored: number, notes: string[] }} Project
 */

// Without git, Claude Code may have been started in a home folder, which would take many seconds to search.
const MAX_ENTRIES = 20_000;

// A volume mounted in a folder also has a name starting with \\, but is on this computer.
const NETWORK = /^[\\/]{2}(?![?.][\\/]Volume\{)/i;
const MAX_LINKS = 20;

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Runs git without a shell. It starts in Closeout's own folder and is pointed at the project with -C, because Windows
 * looks for programs in the starting folder first, and a cloned project could contain its own git.exe.
 * @param {string} folder
 * @param {string[]} args
 */
export function runGit(folder, args) {
  const result = spawnSync('git', gitArgs(folder, args), { ...gitOptions(), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error: result.error };
}

/**
 * The same without waiting, so that several commands can run at once.
 * @param {string} folder
 * @param {string[]} args
 * @param {string} [input]
 * @returns {Promise<{ status: number | null, stdout: string, stderr: string, error?: Error }>}
 */
export function startGit(folder, args, input = '') {
  return new Promise((done) => {
    const child = spawn('git', gitArgs(folder, args), gitOptions());
    /** @type {Buffer[]} */
    const stdout = [];
    /** @type {Buffer[]} */
    const stderr = [];
    const output = () => ({ stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString() });
    child.stdout.on('data', (data) => stdout.push(data));
    child.stderr.on('data', (data) => stderr.push(data));
    child.on('error', (error) => done({ status: null, ...output(), error }));
    child.on('close', (status) => done({ status, ...output() }));
    child.stdin.on('error', () => {}); // git ended early; its exit code says why
    child.stdin.end(input);
  });
}

/** @param {string} folder @param {string[]} args */
function gitArgs(folder, args) {
  return ['-C', folder, '-c', 'core.fsmonitor=false', ...args];
}

/** A partial clone would otherwise download missing files during a check. */
function gitOptions() {
  return { cwd: HERE, env: { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' }, windowsHide: true };
}

/**
 * @param {string} cwd
 * @param {number} [maxEntries] how much to search without git
 * @returns {Project}
 */
export function openProject(cwd, maxEntries = MAX_ENTRIES) {
  const gitRoot = findGitRoot(cwd);
  const root = gitRoot ?? resolve(cwd);
  /** @type {string[]} */
  const notes = [];
  const files = (gitRoot === null ? walk(root, notes, maxEntries) : listWithGit(root)).filter(isInSpecsFolder).sort();
  const indexes = files.filter((file) => basename(file) === 'INDEX.md');

  /** @type {Spec[]} */
  const specs = [];
  let ignored = 0;
  for (const file of files) {
    if (basename(file) === 'INDEX.md') continue;
    const text = readFileSync(join(root, file), 'utf8');
    const header = readHeader(text, file);
    if (header.managed) specs.push({ file, text, fields: header.fields, findings: header.findings });
    else ignored += 1;
  }
  return { root, git: gitRoot !== null, specs, indexes, ignored, notes };
}

/** Null when there is no git, or no repository. @param {string} cwd */
function findGitRoot(cwd) {
  const { status, stdout, stderr, error } = runGit(cwd, ['rev-parse', '--show-toplevel']);
  if (error && 'code' in error && error.code === 'ENOENT') return null;
  if (error) throw error;
  if (status === 0) return resolve(stdout.replace(/\r?\n$/, ''));
  if (/not a git repository/.test(stderr)) return null;
  throw new Error(`git failed: ${stderr.trim()}`);
}

/** Tracked and new files, but not ignored ones. @param {string} root */
function listWithGit(root) {
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ':(glob)**/specs/*'];
  const { status, stdout, stderr, error } = runGit(root, args);
  if (error) throw error;
  if (status !== 0) throw new Error(`git failed: ${stderr.trim()}`);
  // Deleted files stay in git's list until the deletion is staged.
  return [...new Set(stdout.split('\0'))].filter((file) => file && isRegularFile(join(root, file)));
}

/** Level by level, so that a limit leaves out the deepest folders. @param {string} root @param {string[]} notes @param {number} maxEntries */
function walk(root, notes, maxEntries) {
  /** @type {string[]} */
  const files = [];
  const folders = [''];
  let seen = 0;
  // The list grows while it is read.
  for (const folder of folders) {
    if (seen >= maxEntries) {
      notes.push(`Too many files to search without git: only the first ${seen} files and folders were checked.`);
      break;
    }
    let entries;
    try {
      entries = readdirSync(join(root, folder), { withFileTypes: true });
    } catch (error) {
      // One private folder shouldn't stop the check, but the gap must be visible.
      if (!folder || !isNoAccess(error)) throw error;
      notes.push(`No access to the folder ${folder}, so specs in it were not checked.`);
      continue;
    }
    seen += entries.length;
    for (const entry of entries) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isFile()) files.push(path);
      else if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') folders.push(path);
    }
  }
  return files;
}

/** @param {unknown} error */
function isNoAccess(error) {
  return error instanceof Error && 'code' in error && (error.code === 'EACCES' || error.code === 'EPERM');
}

/** @param {string} path */
function isRegularFile(path) {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

/** @param {string} file */
function isInSpecsFolder(file) {
  return basename(dirname(file)) === 'specs' && /\.md$/i.test(file);
}

/**
 * Finds the spec a user named, or throws saying why it can't be used.
 * @param {Project} project
 * @param {string} cwd
 * @param {string} name path relative to cwd
 * @returns {Spec}
 */
export function findSpec({ root, specs }, cwd, name) {
  const path = resolve(cwd, name);
  if (!existsSync(path)) throw new Error(`${name} does not exist`);
  // The real path has the file's own upper and lower case, and no links on the way.
  const file = toProjectPath(realpathSync.native(root), realpathSync.native(path));
  if (file === '..' || file.startsWith('../') || isAbsolute(file)) throw new Error(`${name} is outside the project`);
  const spec = specs.find((other) => other.file === file);
  if (!spec) throw new Error(`${name} is not a spec with a Closeout header`);
  return spec;
}

/** A path relative to the project root, with forward slashes. @param {string} root @param {string} path */
export function toProjectPath(root, path) {
  return relative(root, path).split(sep).join('/');
}

/**
 * Resolves a path from a document, which may use either kind of slash.
 * @param {string} root
 * @param {string} from folder the path is relative to, itself relative to the root
 * @param {string} path
 */
export function resolveIn(root, from, path) {
  return resolve(root, from, path.replaceAll('\\', '/'));
}

/**
 * Whether a path from a project stays off the network. On Windows, only looking at \\server\share signs in to that server,
 * and a cloned project could name one, or contain a link to one. The project's own network share is fine.
 * @param {string} root
 * @param {string} path absolute
 * @param {number} [links] followed so far
 * @returns {boolean}
 */
export function isSafeToOpen(root, path, links = 0) {
  const volume = parse(path).root;
  if (NETWORK.test(volume) && volume.toLowerCase() !== parse(root).root.toLowerCase()) return false;
  const names = path.slice(volume.length).split(sep).filter(Boolean);
  let current = volume;
  for (const [index, name] of names.entries()) {
    const parent = current;
    current = join(parent, name);
    const target = readLink(current);
    if (target !== null) return links < MAX_LINKS && isSafeToOpen(root, resolve(parent, target, ...names.slice(index + 1)), links + 1);
  }
  return true;
}

/** Null when it isn't a link. @param {string} path */
function readLink(path) {
  try {
    const target = readlinkSync(path);
    // Windows stores some targets in a notation that Node would take for a folder on the current drive.
    return sep === '\\' ? target.replace(/^[\\/]\?\?[\\/]/, () => '\\\\?\\') : target;
  } catch {
    return null;
  }
}

/**
 * Looks a path up with exact upper and lower case, on every system, because a difference breaks on Linux. Folders above
 * the project aren't compared: their names depend on how the project was opened.
 * @param {string} root
 * @param {string} path
 * @returns {'found' | 'missing' | 'wrong-case' | 'network'} 'network' when it wasn't looked up
 */
export function lookUp(root, path) {
  if (!isSafeToOpen(root, path)) return 'network';
  if (!existsSync(path)) return hasOtherCase(root, path) ? 'wrong-case' : 'missing';
  const inside = relative(root, path);
  if (inside.startsWith('..') || isAbsolute(inside)) return 'found';
  let folder = root;
  for (const name of inside.split(sep).filter(Boolean)) {
    if (!namesIn(folder).includes(name.normalize('NFC'))) return 'wrong-case';
    folder = join(folder, name);
  }
  return 'found';
}

/** Whether a missing file exists with other upper or lower case, as Linux would report it. @param {string} root @param {string} path */
function hasOtherCase(root, path) {
  const inside = relative(root, path);
  if (inside.startsWith('..') || isAbsolute(inside)) return false;
  let folder = root;
  for (const name of inside.split(sep).filter(Boolean)) {
    const wanted = name.normalize('NFC').toLowerCase();
    const match = namesIn(folder).find((other) => other.toLowerCase() === wanted);
    if (match === undefined) return false;
    folder = join(folder, match);
    // This name can differ from the one lookUp checked, so it can be another link.
    if (!isSafeToOpen(root, folder)) return false;
  }
  return true;
}

/** @param {string} folder */
function namesIn(folder) {
  try {
    return readdirSync(folder).map((name) => name.normalize('NFC'));
  } catch {
    return []; // not a folder, or not readable: nothing can be found in it
  }
}
