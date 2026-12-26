---
status: built
verified: 2026-12-26T18:07:41Z
supersedes: []
code:
  - scripts/
  - hooks/
  - skills/
plans:
  - ../plans/2026-12-25-closeout-v1.md
---

# Closeout, version 1

A Claude Code plugin that finishes work properly: specs match what was built, finished plans stop
looking like open work, decisions and lessons are kept, and anything skipped shows up at the start of
the next session.

It isn't tied to a framework. It works with Markdown specs in any `specs` folder, and with plans or
tickets kept as Markdown files anywhere in the project. Superpowers' layout works as it is.

## Why

Claude keeps nothing between sessions except what is written down. Writing things down is common;
going back to correct them is not. Specs stay at "approved" after the work ships, notes describe
setups that no longer exist, and later sessions trust both. A wrong note can do more harm than a
missing one.

Finished plans are a second problem. A plan written by Superpowers, for example, opens with an instruction to carry it out, and
that instruction stays live after the work ships. In DotForge, 55 of 56 plans still have it, none has
a status, and 3 of about 1,700 checkboxes are ticked. Another user reported a reviewing agent that
took a finished plan as its instructions ([obra/superpowers#1075](https://github.com/obra/superpowers/issues/1075)).

Instructions alone don't fix this, because they are sometimes skipped. So a script detects what can
be detected mechanically, and Claude and the user judge the rest.

## Scope

Version 1 has four parts:

1. A header that makes specs checkable, and a banner that closes finished plans.
2. `closeout`, a script that checks specs and memory and builds the spec index.
3. A session-start hook that reports open issues.
4. A `close-out` skill, the checklist for finishing work.

Left for later, once version 1 has been used for real: an end-of-turn hook, commit and CI checks,
a monthly consolidation reminder, converting old specs in bulk, and one "current state" document per
area. OpenSpec keeps such a document. A series of dated specs leaves the reader to work out which parts
still hold. The index and `supersedes` help only partly.

## Existing tools

Compared on 2026-12-25 by reading their main files. Neither was run.

| | [claude-plugin-sdd](https://github.com/joestump/claude-plugin-sdd) | [cc-spex](https://github.com/rhuss/cc-spex) | Closeout |
|---|---|---|---|
| Works on | Its own ADR and spec layout | Spec-Kit projects | Markdown specs and plans already in the project |
| Spec status | Yes, changed by command | Marks single requirements superseded or retired | Yes, set at close-out |
| Drift | Claude compares on request, using a separate search tool | Claude compares during its review and finish steps | A script finds candidates from git history, Claude judges |
| Link checks | Yes, by script | Not found | Yes, by script |
| Closes finished plans | Not found | Tracks task completion | Yes, with a banner |
| Lessons and memory notes | Not found | Not found | Yes |
| Report at session start | No | No | Yes |

Both are maintained and do more than Closeout, but each expects a project to use its own workflow.
Adopting either would mean converting existing specs and changing how we work.

A wider, quicker look at larger projects, from the files that deal with finishing work:

| Project | How it finishes work | What Closeout still adds |
|---|---|---|
| [mattpocock/skills](https://github.com/mattpocock/skills) | A `retro` skill, run by hand, that suggests better checks, rules and pointers | Spec status, drift, plan banners |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | Guidance to update a spec after shipping, and a git-history rule for stale docs | A script that applies the rule to every spec, and a report nobody has to ask for |
| [GSD Core](https://github.com/open-gsd/gsd-core) | Commands to complete a milestone, extract learnings and check its planning folder. An optional session-start hook shows project state | The same for projects outside GSD's planning folder |
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) | Archives each finished change and merges it into a main spec | Lessons, memory, projects not using OpenSpec |
| [Spec Kit](https://github.com/github/spec-kit) | `converge` turns unbuilt parts into new tasks. Community extensions cover archiving, drift and retrospectives | The same for projects not using Spec Kit |
| [BMAD](https://github.com/bmad-code-org/BMAD-METHOD) | A retrospective that must cite evidence and prefers automated checks to written rules | Spec status, drift, plan banners |

None was found to maintain Claude Code's own memory notes.

**Closest match: [DocGuard](https://github.com/raccioly/docguard)**, a Node tool that is also a Spec Kit
extension. According to its README it indexes specs with their status and history, finds finished or
replaced planning documents, and leaves decisions to a person. That overlaps with much of the
`closeout` script on paper. The trial showed that it can't check specs and plans in an ordinary folder: it missed
most planted problems and reported correct links as broken (`docs/trials/2026-12-25-docguard-trial.md`).

**Conclusion.** The checks are not new. What is missing elsewhere is the combination: a last step, for
any workflow, that closes specs and plans, files lessons, corrects memory notes, and reports skipped
steps without being asked. So the script is still needed, and should stay small.

Ideas taken from these projects:

- cc-spex: when spec and code disagree, ask which one should change.
- claude-plugin-sdd: keep mechanical checks in a tested script rather than in instructions.
- agent-skills: when history can't settle whether a document is stale, say "can't tell", never
  "current".
- mattpocock/skills and BMAD: if a check could have caught a mistake, propose the check, not a note.
- BMAD: every lesson must point to its evidence.

cc-spex also has a script called a "closeout gate", which checks for unresolved review findings. The
README should mention the difference.

## 1. Spec header and plan banner

```yaml
---
status: approved
verified: 2026-12-25T14:30:00Z
supersedes:
  - 2026-10-09-old-design.md
code:
  - src/install/
  - src/setup.ts
plans:
  - ../plans/2026-12-20-setup.md
---
```

| Field | Meaning |
|---|---|
| `status` | `draft`, `approved`, `built`, `implemented`, `superseded` or `abandoned` |
| `verified` | When someone last confirmed the spec against the code. Written by `closeout stamp` at approval and at close-out, not by hand |
| `supersedes` | Specs this one replaces, relative to this file. The reverse link appears in the index |
| `code` | Files or folders the spec governs, relative to the repository root. May be empty |
| `plans` | Plans or tickets that carry out this spec, relative to this file: files, or folders of Markdown files. May be empty |

Partly built work stays `approved` until the rest is built or dropped. `built` means finished and tested, but
still waiting for something, such as the user trying it. The Outcome says what. `implemented`, `superseded`
and `abandoned` specs are closed; the others are open.

Two body sections carry what the header can't:

- **Decisions**: what was chosen, what was rejected, and why.
- **Outcome**: what was built differently from the plan. "Built as designed" is a valid entry.
  Required once a spec is `built`.

**Plan banner.** Closing a spec adds this to each of its plans or tickets, right after the title and
above any instruction to carry it out:

```markdown
> **Status: completed, 2026-12-25.** This is an archival record, not a work order. Don't carry out
> this plan. For what was built, see the [spec](../specs/2026-12-20-setup-design.md).
```

The status is `completed`, `superseded` or `abandoned`. The wording matters: in the report above, a
plain "completed" line stopped agents from running old plans, but reviewers kept flagging them until
the fuller text was used. The original instruction stays in place, as part of the record. Checkboxes
are left alone, because ticking them belongs to whatever workflow created them.

**Which files count.** A spec is a Markdown file directly inside any folder named `specs` that has a
header with both `status` and `verified`. Other files there are ignored and reported only as a count, so an
existing project can adopt this one spec at a time, and a `status` written by another tool causes no errors.

## 2. The `closeout` script

| Command | Does |
|---|---|
| `closeout check` | Reports issues. Exits 1 if there are errors, 0 for warnings only, 2 if the check itself failed |
| `closeout index` | Writes `INDEX.md` in each `specs` folder that has managed specs, grouped by status |
| `closeout stamp <spec>` | Sets `verified` to now |

`check` never writes anything. When a folder's last managed spec is gone, `index` empties the index it wrote there. It
leaves an `INDEX.md` written by someone else alone, still does the other folders, and exits with 2.

### Spec rules

| Rule | Level |
|---|---|
| Header is unreadable, or a field has an invalid value | error |
| `supersedes`, or a relative link in the spec, points to a missing file | error |
| A `code` path no longer exists (only checked once `implemented`) | error |
| A path in `plans` points to a missing file | error |
| **Open plan:** the spec is closed, but one of its plans or tickets has no banner right after its title | error |
| `built` or `implemented` without an Outcome section | error |
| A spec is superseded by another but its own status doesn't say so. A `draft` or `abandoned` replacement doesn't count | error |
| `INDEX.md` is out of date | warning |
| `INDEX.md` was written by someone else, so Closeout leaves it alone | info |
| **Waiting:** `built`, so something is still to be checked | warning |
| **Not closed:** `approved`, but its `code` has commits since `verified` | warning |
| **Possible drift:** `implemented`, but its `code` has commits since `verified` | warning |

The last two find candidates only. A commit may not affect the design, so close-out decides.

**How "since `verified`" works.** The script finds the last commit that changed the spec's `verified`
line, then looks for later commits touching its `code` paths. This compares history, not clocks, so
a spec and its code committed together are never flagged, and fixing a typo in a spec doesn't hide
drift. If the `verified` line has an uncommitted change, the spec counts as just confirmed. If history can't settle it (a shallow clone, diverged branches or no commits yet), the script
reports "can't tell" for that spec, as info.

### Memory rules

| Rule | Level |
|---|---|
| A Markdown link in `MEMORY.md` points to a missing file | error |
| A note isn't listed in `MEMORY.md` | warning |
| `MEMORY.md` is over 160 lines or 20 KB. Claude Code loads only the first 200 lines or 25 KB | warning |
| A note was neither changed (`modified`, written by Claude Code) nor `verified` in the last 90 days | info |
| A `[[link]]` has no matching note in any project | info |

An unmatched `[[link]]` is allowed on purpose: it marks a note worth writing later.

The memory folder is the one given with `--memory`, then `autoMemoryDirectory` when set, then the one Claude Code
uses by default, which is named after the main checkout's path. Worktrees and subfolders share it, although their
transcripts are stored elsewhere. `verified` and `modified` may be at the top of a note's header or inside its
`metadata`, where Claude Code moves them. If no folder is found, the memory rules are skipped, and the output says so.

### Implementation

- Plain JavaScript on Node, with no runtime dependencies, so it works on Windows, macOS and Linux
  without an install step. Type-checked in strict mode through JSDoc.
- The header parser accepts only the forms shown above for Closeout's own fields, and reports anything else in them
  as an error. Fields it doesn't know are skipped.
- `code` entries that are absolute, use `..` to go up a folder, or start with `:` or `-` are rejected
  before they reach git.

## 3. Session-start hook

Runs `closeout check` when a session starts or is cleared, with a 10-second timeout.

- **Nothing to report:** no output.
- **Issues found:** the user sees one line, such as "Closeout: 2 specs not closed, 1 plan still open".
  Claude receives up to 10 issues, errors first, then a count of the rest. Info items are left out.
- **Something couldn't be checked:** the line also says when memory settings are wrong or folders were left out.
- **The check fails:** one line says so. The check gets 8 of the hook's 10 seconds, so that a slow one can still be reported. A broken checker must not look like a clean result, and it
  must never stop a session from starting.

Claude is told to mention the issues, not to start fixing them. The user opened the session for
something else.

The report contains only rule names and file paths, never text from the documents, because a cloned
repository could contain text written to steer Claude.

## 4. The `close-out` skill

Used when work on a spec is finished, or when the user asks. Claude:

1. Finds the specs the work touched, from the diff and their `code` paths, and their plans.
2. Compares each spec with the code and drafts the Outcome. This means reading the code, not
   recalling the conversation. Where they disagree, it asks whether the spec or the code should
   change.
3. Records decisions, including rejected options and reasons.
4. Lists lessons worth keeping, each with its evidence (a file, commit, error or correction from the
   user), and existing notes the work proved wrong.
5. Proposes a home for each lesson. If a test, linter or hook could catch the problem, it proposes
   that. Otherwise: the spec, a decision record or glossary if the project keeps one, project memory,
   project instructions or global instructions.
6. **Shows the proposed changes and waits for approval.** The list includes what it won't keep, and why. A spec
   without a Closeout header gets one, if the user agrees.
7. Applies them, stamps the specs, rebuilds the index and runs `closeout check`. If the work still waits for a
   check, the spec becomes `built` and its plans get no banner yet. A short second pass, once the check is done,
   makes it `implemented` and adds the banners.
8. Reports what changed and anything left open. It doesn't commit unless asked.

**When.** After the work is verified and before it is merged, so the closed spec and banners are part
of the same change. In a Superpowers project, that is just before `finishing-a-development-branch`
offers its choices.

Small work without a spec uses only steps 4 to 8. If there is nothing worth keeping, Claude says so
and stops. Inventing lessons to fill the list is a failure.

**Approval** covers status changes, decisions, lessons and deleted notes. Banners, stamps, links and
the index follow from approved changes and need none.

## Layout

```text
closeout/
  .claude-plugin/plugin.json
  .claude-plugin/marketplace.json
  hooks/hooks.json
  skills/close-out/SKILL.md
  scripts/closeout.mjs
  scripts/session-start.mjs
  scripts/lib/
  tests/
  docs/specs/
  README.md
```

## Testing

- Each rule gets a passing and a failing example.
- History rules run against a small prepared repository stored as a git bundle. Tests clone it and
  never commit, so they need no signing key and never bypass signing.
- The hook is tested with no issues, many issues, a crash, a non-git folder and a missing memory
  folder.
- The skill is tried on one finished piece of work, with its results compared with the actual diff.

The assumptions behind this design were tested first (`docs/trials/2026-12-25-assumptions.md`). None is
still open.

## Success

After about five close-outs in one project:

- Every finished spec has the right status and an Outcome.
- Most drift warnings were worth reading. If over half were noise, the rule changes before anything
  is added.
- The session-start check takes under 2 seconds.
- No close-out step was skipped without the next session reporting it, where the script can detect
  it.

## Upstream

Closeout is its own plugin, and stays useful whichever framework a project uses. One part might also
suit Superpowers, whose rules shape what could move there:

- Agent-written pull requests for issues filed by someone else are closed unless a maintainer asks.
  #1075 is such an issue, so the first step is to add our experience to it, written by the user.
- Skill changes need before-and-after test results. The pilot should record what happened at each
  close-out, so that evidence exists.
- The likely candidate is the plan banner. It is skill wording and needs no script.
- Earlier proposals for lessons and memory were closed, so those parts stay here.

Nothing is posted upstream as part of version 1.

## Limits

- The script can't tell that a decision or lesson was never written down. Only the skill covers that.
- Until there is an end-of-turn hook, Claude can forget to run close-out. The next session then
  reports the unclosed spec, but lessons from the forgotten session may be lost.
- Drift is only found for specs that list their `code`, and only after the code is committed.
- `plans` and `supersedes` entries must be relative paths. A path or link from the project that leads to a network server is
  reported, not opened, because on Windows only looking at it signs in to that server. The project's own share is fine.
- Organization-managed settings for the memory folder aren't read. `--memory` covers that.
- Without git, only the first 20,000 files and folders are searched, nearest first.

## Decisions

| Chosen | Rejected | Why |
|---|---|---|
| A script detects, Claude judges | Instructions only | Instructions get skipped |
| Session-start report | Session-end hook | A session-end hook can't make Claude do more work |
| Compare git history | Compare dates | Dates misfire when spec and code change on the same day |
| Ignore specs without a header | Require headers everywhere | Old projects would start with a wall of errors |
| User approves decisions and lessons | Save automatically | Claude's mistakes would become permanent facts |
| Node | Bash, PowerShell or Python | One tested script for every system. Superpowers mostly uses Bash, but the part likely to go there needs no script |
| Works with any framework | Built on Superpowers | We may change how we plan, and other users have other setups |
| Separate plugin | Superpowers first, or joining an existing plugin | Superpowers wants evidence first; the workflow plugins need their own layout |
| Our own small script | DocGuard | In the trial it missed most planted problems, and it needs its own layout |
| Banner on finished plans | Delete them, or only tick boxes | Keeps the record and stops it being read as an instruction |
| Pilot in DotForge | A smaller project | Its tool-setup spec (T-91) is a draft, so it can go through the whole cycle |
| The name "Closeout" | | Chosen by the user |
| A `built` status and a second pass | Close everything at once | Found in the trial: work can be finished and still wait for the user to try it |
| Old plans get a banner only when later work touches them | Add banners in bulk | A bulk edit can't tell which plans were really finished |
| Install through a marketplace file in the repository | Only `--plugin-dir` | That lasts for one session |
| No separate switch for the report | A setting | Nobody has needed one yet |
| No end-of-turn hook yet | Include it now | Frequent reminders get ignored; first see if it's needed |

## Outcome

Built as designed, with the additions below. Tested on Windows and Arch Linux with Node 22, and on Windows with Node 26.
The hook and the skill were tried in short sessions on scratch projects.

- The session-start report also says what couldn't be checked, and the check has a time limit of its own.
- `index` empties its own index when a folder's last spec is gone.
- Without git, the search stops after 20,000 files and folders.
- A marketplace file makes the plugin installable.

Not tried yet: macOS, and real use. Waiting for the pilot in DotForge.

## Order of work

1. **Workflow trial (finished 2026-12-25).** Verdict: keep plans split into tasks, and keep a glossary. The
   close-out by hand worked: it found an outdated status, and following up the lessons found two problems for the
   backlog. It also showed that closing needs two passes, now in sections 1, 2 and 4. The trial was to build one small DotForge feature with tickets instead of a plan
   (`docs/trials/2026-12-25-ticket-trial.md`). It ends with a close-out done by hand, which tests the
   checklist in section 4 before anything is built.
2. **DocGuard trial (finished 2026-12-25).** It can't replace the script, so version 1 keeps the scope described
   here (`docs/trials/2026-12-25-docguard-trial.md`).
3. **Update this spec** with both results (done 2026-12-25), have it reviewed (approved
   2026-12-25), then write the plan (`docs/plans/2026-12-25-closeout-v1.md`).
4. **Pilot in DotForge.** Add the header to the T-91 spec only. The other old specs and plans stay
   untouched.
