#!/usr/bin/env node
// Session-start hook: runs the check, and reports open issues to the user and to Claude. It never stops a session.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildReport, runCheck } from './lib/session-report.mjs';

const CLI = fileURLToPath(new URL('closeout.mjs', import.meta.url));

const report = buildReport(runCheck(CLI, sessionFolder()), CLI);
if (report) process.stdout.write(`${JSON.stringify(report)}\n`);

/** Claude Code names the folder in the hook's input. */
function sessionFolder() {
  try {
    /** @type {unknown} */
    const input = JSON.parse(readFileSync(0, 'utf8'));
    if (typeof input === 'object' && input !== null && 'cwd' in input && typeof input.cwd === 'string') return input.cwd;
  } catch {
    // No usable input: the hook was started by hand, for example.
  }
  return process.cwd();
}
