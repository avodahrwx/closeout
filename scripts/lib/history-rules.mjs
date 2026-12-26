// Spec rules that need git history: has a spec's code changed since the spec was last confirmed?
//
// This follows how commits build on each other, never their dates. All specs share the same few git commands, because
// starting git once for each spec would be too slow for the session-start check.

import { posix } from 'node:path';
import { startGit } from './project.mjs';

/** @typedef {import('./header.mjs').Finding} Finding */
/** @typedef {import('./project.mjs').Project} Project */
/** @typedef {{ file: string, implemented: boolean, verified: string, code: string[] }} Candidate */

/** What one commit did to the `verified` lines of a file. @typedef {{ added: Set<string>, removed: Set<string>, state: 'new' | 'deleted' | 'changed' }} Change */
/** Changes by file name. `commit` is null for changes that aren't committed. @typedef {{ commit: string | null, files: Map<string, Change> }} Step */
/** Parents by commit, newest commit first. @typedef {Map<string, string[]>} Graph */

const MARKDOWN = ':(icase)*.md';
// Fixed output, whatever the user's git settings are. Without rename detection a renamed file shows as deleted and new.
const SETTINGS = ['core.quotePath=false', 'log.showRoot=true', 'log.follow=false'];
const PATCH = ['--no-color', '--no-ext-diff', '--no-textconv', '--text', '--no-renames', '-O/dev/null', '--unified=0', '--inter-hunk-context=0',
  '--src-prefix=a/', '--dst-prefix=b/', '-G^verified:'];
const LOG = ['log', '--topo-order', '--full-history', '--no-show-signature', '--no-color', '--no-renames', '-O/dev/null'];

/**
 * @param {Project} project
 * @returns {Promise<{ findings: Finding[], notes: string[] }>}
 */
export async function checkHistory({ root, git, specs }) {
  const candidates = specs.flatMap(({ file, fields }) => {
    const { status, verified, code } = fields ?? {};
    if ((status !== 'approved' && status !== 'implemented') || !verified || !code || code.length === 0) return [];
    return [{ file, implemented: status === 'implemented', verified, code: code.map(toGitPath) }];
  });
  if (candidates.length === 0) return { findings: [], notes: [] };
  if (!git) return { findings: [], notes: ['History was not checked: this is not a git project, or git is not installed.'] };

  const history = await readHistory(root, candidates);
  /** @param {Candidate} candidate */
  const judge = (candidate) => ('problem' in history ? unknown(candidate, history.problem) : check(candidate, history));
  return { findings: candidates.flatMap(judge), notes: [] };
}

/** @param {string} path */
function toGitPath(path) {
  return posix.normalize(path.replaceAll('\\', '/')).replace(/\/$/, '');
}

/** @param {Candidate} candidate @param {string} reason @returns {Finding[]} */
function unknown({ file }, reason) {
  return [{ rule: 'unknown-history', level: 'info', file, detail: `can't tell: ${reason}` }];
}

/**
 * @typedef {{ graph: Graph, steps: Step[], codeCommits: { commit: string, files: string[] }[], shallow: boolean }} History
 * @param {string} root @param {Candidate[]} candidates @returns {Promise<History | { problem: string }>}
 */
async function readHistory(root, candidates) {
  const settings = SETTINGS.flatMap((setting) => ['-c', setting]);
  /** @param {string[]} args @param {string} [input] */
  const run = (args, input) => startGit(root, [...settings, ...args], input);
  const paths = [...new Set(candidates.flatMap(({ code }) => code))];

  const [state, ...results] = await Promise.all([
    run(['rev-parse', '--is-shallow-repository', 'HEAD']),
    run(['rev-list', '--topo-order', '--parents', 'HEAD']),
    run([...LOG, '--format=%x00%H', '--patch', ...PATCH, 'HEAD', '--', MARKDOWN]),
    run(['diff', '--patch', ...PATCH, 'HEAD', '--', MARKDOWN]),
    // The paths go through standard input, because a command line has a maximum length.
    run(['--literal-pathspecs', ...LOG, '-z', '--format=%x00%H', '--name-only', '--stdin'], ['HEAD', '--', ...paths, ''].join('\n')),
  ]);
  if (state.status !== 0 && /ambiguous argument 'HEAD'/.test(state.stderr)) return { problem: 'there are no commits yet' };
  const failed = [state, ...results].find(({ status }) => status !== 0);
  if (failed) return { problem: `git failed: ${failed.error?.message ?? failed.stderr.trim()}` };

  const [graph, stamps, uncommitted, code] = results.map(({ stdout }) => stdout);
  return {
    graph: readGraph(graph ?? ''),
    steps: [...readPatches(`\0\n${uncommitted ?? ''}`), ...readPatches(stamps ?? '')],
    codeCommits: readNames(code ?? ''),
    shallow: state.stdout.startsWith('true'),
  };
}

/** @param {string} text @returns {Graph} */
function readGraph(text) {
  return new Map(text.split('\n').filter(Boolean).map((line) => {
    const [commit = '', ...parents] = line.split(' ');
    return [commit, parents];
  }));
}

/** Commits and the files they changed, from output where every part ends with a zero byte. @param {string} text */
function readNames(text) {
  /** @type {{ commit: string, files: string[] }[]} */
  const commits = [];
  let afterZero = false;
  for (const part of text.split('\0')) {
    // A commit follows an empty part, and no file name is empty.
    if (afterZero && /^[0-9a-f]{40,64}\n?$/.test(part)) commits.push({ commit: part.trim(), files: [] });
    else if (part.trim()) commits.at(-1)?.files.push(part.replace(/^\n/, ''));
    afterZero = part === '' || part === '\n';
  }
  return commits;
}

/** The `verified` lines each commit added and removed. Merges show no changes. @param {string} text @returns {Step[]} */
function readPatches(text) {
  /** @type {Step[]} */
  const steps = [];
  /** @type {Change} */
  let change = { added: new Set(), removed: new Set(), state: 'changed' };
  let left = 0; // lines still to come in this part of the patch, so that document text is never taken for a patch header
  for (const line of text.split('\n')) {
    if (left > 0) {
      const [, sign, value = ''] = /^([+-])verified:[ \t]+(\S+)/.exec(line) ?? [];
      if (sign) (sign === '+' ? change.added : change.removed).add(value);
      if (!line.startsWith('\\')) left -= 1;
      continue;
    }
    const [, removed, added] = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line) ?? [];
    const name = /^(?:--- a|\+\+\+ b)\/([^\t]*)/.exec(line)?.[1];
    if (line.startsWith('@@')) left = Number(removed ?? 1) + Number(added ?? 1);
    else if (line.startsWith('\0')) steps.push({ commit: line.slice(1) || null, files: new Map() });
    else if (line.startsWith('diff --git ')) change = { added: new Set(), removed: new Set(), state: 'changed' };
    else if (line.startsWith('new file mode')) change.state = 'new';
    else if (line.startsWith('deleted file mode')) change.state = 'deleted';
    else if (name !== undefined) steps.at(-1)?.files.set(name, change);
  }
  return steps;
}

/** @param {Candidate} candidate @param {History} history @returns {Finding[]} */
function check(candidate, { graph, steps, codeCommits, shallow }) {
  const found = findConfirmation(candidate, steps);
  if ('problem' in found) return unknown(candidate, found.problem);
  const { commit } = found;
  if (commit === null) return []; // confirmed just now, not committed yet
  // The oldest commit of a shallow clone seems to add every file, whatever it really did.
  if (shallow && graph.get(commit)?.length === 0) return unknown(candidate, 'this is a shallow clone, without the older history');

  const { file, implemented, code } = candidate;
  const changes = codeCommits.filter(({ files }) => files.some((name) => name !== file && code.some((path) => isIn(name, path))));
  const later = laterThan(commit, graph);
  const since = changes.filter((change) => later.has(change.commit));
  if (since.length > 0) {
    const detail = `${since.length} commit${since.length === 1 ? '' : 's'} since verified, the last is ${since[0]?.commit.slice(0, 10)}`;
    return [{ rule: implemented ? 'possible-drift' : 'not-closed', level: 'warning', file, detail }];
  }
  const earlier = earlierThan(commit, graph);
  if (changes.every((change) => change.commit === commit || earlier.has(change.commit))) return [];
  return unknown(candidate, 'its code was changed on another branch, neither before nor after verified');
}

/** @param {string} name @param {string} path */
function isIn(name, path) {
  return path === '.' || name === path || name.startsWith(`${path}/`);
}

/**
 * The commit that gave `verified` its present value, following renames back. Null when that isn't committed yet.
 * @param {Candidate} candidate @param {Step[]} steps @returns {{ commit: string | null } | { problem: string }}
 */
function findConfirmation({ file, verified }, steps) {
  let name = file;
  for (const { commit, files } of steps) {
    const change = files.get(name);
    // Added and removed together: the line only moved, or its line ending changed.
    if (!change?.added.has(verified) || change.removed.has(verified)) continue;
    if (change.state !== 'new') return { commit };

    const sources = [...files].filter(([, other]) => other.state === 'deleted' && other.removed.has(verified)).map(([source]) => source);
    const sameName = sources.filter((source) => posix.basename(source) === posix.basename(name));
    // A file that only moved to another folder can't also be the source of this one.
    const moved = new Set([...files].filter(([, other]) => other.state === 'new' && other.added.has(verified)).map(([to]) => posix.basename(to)));
    const [source, ...others] = sameName.length > 0 ? sameName : sources.filter((from) => !moved.has(posix.basename(from)));
    if (source === undefined) return { commit };
    if (others.length > 0) return { problem: 'several specs were renamed at once, so its older history is unclear' };
    name = source;
  }
  return { problem: 'its history doesn\'t show when verified was set' };
}

/** Commits that build on this one. @param {string} commit @param {Graph} graph */
function laterThan(commit, graph) {
  const later = new Set([commit]);
  // Oldest first, so parents always come before the commits that build on them.
  for (const [other, parents] of [...graph].reverse()) if (parents.some((parent) => later.has(parent))) later.add(other);
  later.delete(commit);
  return later;
}

/** Commits this one builds on. @param {string} commit @param {Graph} graph */
function earlierThan(commit, graph) {
  /** @type {Set<string>} */
  const earlier = new Set();
  const open = [commit];
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    for (const parent of graph.get(next) ?? []) {
      if (earlier.has(parent)) continue;
      earlier.add(parent);
      open.push(parent);
    }
  }
  return earlier;
}
