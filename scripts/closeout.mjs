#!/usr/bin/env node
// Command line: reads options, prints results, sets the exit code.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { setField } from './lib/header.mjs';
import { checkHistory } from './lib/history-rules.mjs';
import { checkIndexes, writeIndexes } from './lib/index-file.mjs';
import { checkMemory, findMemory, projectsFolder } from './lib/memory-rules.mjs';
import { findSpec, openProject } from './lib/project.mjs';
import { checkSpecs } from './lib/spec-rules.mjs';
import { printable } from './lib/text.mjs';

/** @typedef {import('./lib/header.mjs').Finding} Finding */

const USAGE = `Usage: closeout <command>

  check            Report problems in the project's specs and Claude's memory notes. Changes nothing.
  index            Write INDEX.md, an overview by status, in each folder with specs.
  stamp <spec>     Record that a spec was confirmed now, by setting its verified date.

Options for check:
  --json           Print the result as JSON.
  --memory <dir>   Check this memory folder instead of the project's own.

Exit code: 1 if check finds errors, 2 if a command failed or was refused, otherwise 0.
`;

const LEVELS = /** @type {const} */ (['error', 'warning', 'info']);

class UsageError extends Error {}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`closeout: ${printable(message)}\n${error instanceof UsageError ? `\n${USAGE}` : ''}`);
  process.exitCode = 2;
}

/** @param {string[]} args @returns {Promise<number>} exit code */
async function main(args) {
  const { values, positionals } = readArgs(args);
  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const [command, ...rest] = positionals;
  if (command !== 'check' && command !== 'index' && command !== 'stamp') {
    throw new UsageError(command ? `unknown command: ${command}` : 'no command given');
  }
  if (command !== 'check' && (values.json || values.memory !== undefined)) {
    throw new UsageError('--json and --memory work only with check');
  }
  if (values.memory === '') throw new UsageError('--memory needs a folder');
  if (command === 'stamp') {
    const [name] = rest;
    if (!name || rest.length > 1) throw new UsageError('stamp needs one spec');
    return stamp(name);
  }
  if (rest.length > 0) throw new UsageError(`${command} takes no file names`);
  return command === 'index' ? index() : check(values.json, values.memory);
}

/** @param {string[]} args */
function readArgs(args) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h', default: false },
        json: { type: 'boolean', default: false },
        memory: { type: 'string' },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

/** @param {boolean} json @param {string | undefined} memoryFolder */
async function check(json, memoryFolder) {
  const project = openProject(process.cwd());
  const { folder, problem, expected = false } = findMemory(project, process.cwd(), memoryFolder);
  const memory = folder === undefined ? null : checkMemory(folder, Date.now(), projectsFolder());
  const history = await checkHistory(project);
  const findings = [...checkSpecs(project), ...history.findings, ...checkIndexes(project), ...(memory?.findings ?? [])].sort(byLevelThenPlace);
  const { ignored } = project;
  const notes = [...project.notes, ...history.notes];
  const about = memory ? `${plural(memory.notes, 'note')} checked in ${folder}.` : `Memory was not checked: ${problem}.`;

  if (json) process.stdout.write(`${JSON.stringify({ findings, specs: project.specs.length, ignored, notes, incomplete: project.notes.length > 0, memory: memory ? { folder, notes: memory.notes } : { problem, expected } })}\n`);
  else process.stdout.write(report(findings, project.specs.length, ignored, [...notes, about]));
  return findings.some((finding) => finding.level === 'error') ? 1 : 0;
}

/** @returns {number} */
function index() {
  const project = openProject(process.cwd());
  const results = writeIndexes(project);
  /** @param {string} line */
  const print = (line) => process.stdout.write(`${printable(line)}\n`);

  project.notes.forEach(print);
  if (results.length === 0) print('No specs with a Closeout header, so there is nothing to index.');
  for (const { file, result } of results) {
    if (result !== 'not-ours') print(`${result === 'written' ? 'Written' : 'Already up to date'}: ${file}`);
    else process.stderr.write(`closeout: ${printable(file)} was not written by Closeout, so it was left alone. Rename it to get an index.\n`);
  }
  return results.some(({ result }) => result === 'not-ours') ? 2 : 0;
}

/** @param {string} name */
function stamp(name) {
  const project = openProject(process.cwd());
  const { file } = findSpec(project, process.cwd(), name);
  const path = join(project.root, file);
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  writeFileSync(path, setField(readFileSync(path), 'verified', now));
  process.stdout.write(`${printable(`Stamped ${file}: verified ${now}`)}\n`);
  return 0;
}

/** @param {Finding} a @param {Finding} b */
function byLevelThenPlace(a, b) {
  return LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level)
    || Number(a.area === 'memory') - Number(b.area === 'memory')
    || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)
    || (a.line ?? 0) - (b.line ?? 0);
}

/** @param {Finding[]} findings @param {number} specs @param {number} ignored @param {string[]} notes */
function report(findings, specs, ignored, notes) {
  const lines = findings.map(({ rule, level, file, area, line, detail }) => {
    const place = `${area ? `[${area}] ` : ''}${file}${line === undefined ? '' : `:${line}`}`;
    return `${level.padEnd(7)}  ${place}  ${rule}${detail ? `: ${detail}` : ''}`;
  });
  const counts = LEVELS
    .map((level) => ({ level, count: findings.filter((finding) => finding.level === level).length }))
    .filter(({ count }) => count > 0)
    .map(({ level, count }) => (level === 'info' ? `${count} info` : plural(count, level)));
  const summary = counts.length > 0 ? counts.join(', ') : 'No problems found';
  if (lines.length > 0) lines.push('');
  lines.push(...notes, `${summary}. ${plural(specs, 'spec')} checked, ${ignored} ignored (no Closeout header).`);
  return `${lines.map((line) => printable(line)).join('\n')}\n`;
}

/** @param {number} count @param {string} noun */
function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
