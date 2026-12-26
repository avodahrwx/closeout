---
name: close-out
description: Use when a piece of work is finished and tested but not yet committed, merged or handed over, when the user asks to close out, wrap up or finish work, or when a check that finished work was waiting for has now been done.
---

# Close-out

Leave the project so that a session that knows nothing about this work isn't misled by it: the spec says what was built,
finished plans don't look like open work, and what was learned is kept where it will be found.

**Before the user approves your proposal, change nothing and commit nothing.** Not even a backlog entry. "Close this
out" asks for the proposal; it doesn't approve it.

Small work without a spec: start at step 4.

## 1. Find the specs and plans

Look at what changed (`git status`, `git diff`, and commits not yet merged), and find the specs that describe it, usually
in a folder named `specs`. Then find each spec's plans or tickets. Without git, ask which files changed if you don't know.

## 2. Compare each spec with the code

Read the code; don't rely on memory, the plan or a summary. For every rule in the spec, find where the code does it. Then
look the other way, for behavior in the code that the spec doesn't mention. Where they disagree, ask whether the spec or
the code should change.

Draft the spec's **Outcome** section: what was built differently from the plan ("Built as designed" is fine), what was
tested, and what hasn't been tried yet.

Choose its status:

| Status | When |
|---|---|
| `approved` | Part of it still has to be built |
| `built` | Finished and tested, but still waiting for something, such as the user trying it. The Outcome says what |
| `implemented` | Finished, and nothing is left to check |
| `superseded`, `abandoned` | Another spec replaced it, or it won't be built |

## 3. Draft missing decisions

For each choice made while building: what was chosen, what was rejected, and why. Put them in the spec's **Decisions**
section. If you don't know the reason, ask.

## 4. List what was learned

Go through every bug, surprise, failed attempt and correction from the user. Also look for notes, instructions and
documentation that the work proved wrong. Each lesson needs evidence: a file, a commit, an error or the user's words.
If a problem was never explained, look into it as far as reading allows, and say what is still unknown.

Keep a lesson only if it would change what someone does next time, and the code doesn't already show it. **Often there is
nothing worth keeping. Say so in one line, and don't invent any.**

## 5. Give each lesson one home

Take the first that fits:

1. A test, linter rule or hook that would catch the problem
2. The backlog, for a problem that still exists elsewhere
3. The spec, a decision record or the glossary, if the project has them
4. The project's instructions (`CLAUDE.md` or `AGENTS.md`), for a rule every session needs
5. Project memory, for a fact that isn't in the repository
6. Global instructions, only if it holds for every project

## 6. Propose, then stop

If there is nothing to change, say so and end here. Otherwise show the user this list, leaving out empty parts:

- **Spec:** the new status and why, the Outcome, and the decisions, as they will be written
- **Lessons:** each with its evidence, its home and the exact text
- **Not kept:** every other bug, surprise or correction from step 4, one line each, with the reason
- **Notes to correct or delete**
- **Questions:** where spec and code disagree, or a reason is missing

End with one question that asks for approval, then wait for the answer.

## 7. Apply what was approved

A spec without a Closeout header gets one above its title, if the user agreed to that in step 6. An old status line in
the text goes, so that there is only one. Paths in `code` start at the repository root; the others start at the spec. If the plan is a folder of tickets, name the
folder, so that every ticket counts.

```yaml
---
status: built
verified: 2026-12-25T14:30:00Z
code:
  - src/install/
plans:
  - ../plans/2026-12-20-setup.md
---
```

When a spec becomes `implemented`, `superseded` or `abandoned`, add this to each of its plans, and to every file
in a folder of tickets, right under the title. Use `completed`, `superseded` or `abandoned`, today's date and the right link. Leave the rest of the plan alone,
checkboxes included. **A `built` spec gets no banners yet.**

```markdown
> **Status: completed, 2026-12-25.** This is an archival record, not a work order. Don't carry out
> this plan. For what was built, see the [spec](../specs/2026-12-20-setup-design.md).
```

Then run, in the project:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/closeout.mjs" stamp <spec>
node "${CLAUDE_PLUGIN_ROOT}/scripts/closeout.mjs" index
node "${CLAUDE_PLUGIN_ROOT}/scripts/closeout.mjs" check
```

Fix the errors this work caused, and report the others. If Node is missing or the script fails, say that it didn't run.
Then set `verified` to the current time in UTC yourself, and check by reading that every link and path you wrote exists.

## 8. Report

Say what changed, what is still open, and what the user has to do. Commit only if asked. For a `built` spec, name the
check it waits for: once that is done, a short second pass updates the Outcome, makes the spec `implemented` and adds the
banners.
