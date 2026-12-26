# DocGuard trial

**Status:** finished, 2026-12-25.
**Result:** DocGuard can't replace Closeout's script. Recommended: write the small script, and don't depend on DocGuard.

## Question

Can [DocGuard](https://github.com/raccioly/docguard) read ordinary specs and plans well enough to do Closeout's
checks? If so, Closeout could shrink to the skill, the banner, the memory rules and the session-start report.

## How it was tried

- `docguard-cli` 0.55.0 (MIT) from npm, in a temporary folder, with install scripts off. Its code was searched for
  network use, commands and file writes before it ran, but not read in full. In the commands used here, nothing
  goes online.
- It ran on a scratch copy of DotForge with the remote removed, and was only allowed to write there.
- First without setup, then with its spec folders pointed at DotForge's, then with two specs in its own layout.
- Known problems were planted, about one for each Closeout rule that can be shown without a commit.

## Results

DotForge has 60 specs and 56 plans. Without setup, DocGuard reported none of them, although two specs say
"Superseded by" or "Superseded for".

| Planted problem | Found? |
|---|---|
| Spec whose status is exactly `superseded`, as bold text or in a YAML header | Yes |
| Spec whose status is "Superseded by" and a file name | **No** |
| Plan marked `completed` | Yes, as something to consider removing |
| Finished spec whose plan is still open | **No** |
| Finished spec without an Outcome section | **No** |
| Header naming a replaced spec, or a code folder, that doesn't exist | **No** |
| Broken link inside a spec | **No** |
| Plan with every box ticked | **No** |

| Other Closeout checks | DocGuard |
|---|---|
| Code changed since the spec was confirmed | Has this, but only for its own set of documents, the README and the agent instruction files. A marker in a spec was ignored |
| Claude's memory notes | No mention of them in its code |
| Report at session start | None. It has a reminder after file edits |

**Its own layout.** Pointing it at our spec folders didn't help, because it expects one folder per spec, containing
`spec.md`. With that layout and an ID in each spec, its index works. It then also expects Spec Kit's sections,
requirement numbers and task phases.

**False alarms.** Two README links were reported as broken but are correct. DocGuard only knows the headings in its
own set of documents, so it treats a link to a heading in any other file as broken. Six errors were for standard documents DotForge
doesn't use.

**A different idea of "finished".** DocGuard's answer to a finished document is to remove it and rely on git history.
Closeout keeps it, with a banner.

**Speed.** Its full check took about 8 seconds. Closeout's session-start check should take under 2.

## Worth borrowing

- **Read a status by its first word,** so that "Superseded by X" counts. Closeout's strict header avoids this for
  managed specs, but it matters if old specs are ever included.
- **Fingerprints.** DocGuard stores a hash of the code a section describes, so it notices changes that aren't
  committed yet, and works without history. Closeout compares commits, which needs no extra file. Keep commits for
  version 1, and reconsider if uncommitted work turns out to be missed often.

## Not tested

- Large parts of DocGuard outside these checks, such as its scoring and its document generator.
- Projects that use Spec Kit, where DocGuard may suit well.
