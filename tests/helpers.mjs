import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Real git, but without the user's settings, and never finding a repository above the temporary folder.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];
process.env['GIT_CONFIG_GLOBAL'] = '/dev/null'; // git accepts this name on Windows too
process.env['GIT_CONFIG_NOSYSTEM'] = '1';
process.env['GIT_CEILING_DIRECTORIES'] = realpathSync.native(tmpdir());

// Never the user's real settings or memory notes: a folder that doesn't exist.
process.env['CLAUDE_CONFIG_DIR'] = join(realpathSync.native(tmpdir()), 'closeout-tests-no-claude-config');

export const DATE = '2026-12-25T14:30:00Z';
export const BANNER = "> **Status: completed, 2026-12-25.** This is an archival record, not a work order. Don't carry out\n> this plan.";
export const CLI = fileURLToPath(new URL('../scripts/closeout.mjs', import.meta.url));

/** @param {string[]} args @param {string} cwd */
export function git(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

/**
 * Makes a project in a temporary folder, removed after the test. Keys are paths, values are content.
 * @param {import('node:test').TestContext} t
 * @param {Record<string, string>} files
 * @param {{ git?: boolean }} [options]
 */
export function makeProject(t, files, options = {}) {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'closeout tést-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  write(root, files);
  if (options.git ?? true) git(['init', '-q'], root);
  return root;
}

/** @param {string} root @param {Record<string, string>} files */
export function write(root, files) {
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}

/** A spec with a valid header. @param {string} status @param {string[]} [header] @param {string} [body] */
export function spec(status, header = [], body = '') {
  return ['---', `status: ${status}`, `verified: ${DATE}`, ...header, '---', '', '# Spec', '', body, ''].join('\n');
}

/** @param {string} cwd @param {string[]} args @param {NodeJS.ProcessEnv} [env] */
export function runCli(cwd, args, env = process.env) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: 'utf8' });
}
