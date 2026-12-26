# Trial: tickets instead of a plan

**Question:** does splitting a spec into small tickets work better than the short plans we write now?

**Status:** finished 2026-12-25. Verdict: keep plans (see "Verdict"). Test feature T-89. The glossary and decision
steps were added afterwards and are part of the T-89 work.

## Verdict

**Keep the plans we write now, split into tasks.** Decided by the user, 2026-12-25. Our plans already split work
into small, testable tasks that can be handed out or run in parallel. Tickets gave the same benefits, took about as
much reading, and added an approval before each one.

- **The glossary stays.**
- **What did help** was checking the design's assumptions before writing code, and trying each finished piece
  on the real PC. Both fit in a plan.
- **Not measured:** how often workers have to guess with a plan. Ticket workers guessed four to six times each, but
  there is no number to compare that with.

## What we already know

DotForge's plans used to be long, and more than half code. Since 23 October that has changed: the eight
plans since then contain no code and average about 2,000 words. So this trial compares tickets with
those short plans, not with the old ones. The possible gain is smaller than it first looked.

What tickets might still add:

- Each one can be handed to a fresh session or a Codex worker without the rest of the plan.
- Each delivers something that can be checked by itself.
- There is less to read before saying yes.

What they might lose: the shared rules and the "Review Focus" list of risky cases, which our short plans
do well.

## The test feature

**T-89:** a DotForge command that updates PowerShell modules, with options to remove old versions and
update help. It is small, wanted, and has a working example in the user's own profile functions.

Tests use fake modules only. The trial never updates or removes a real module on this PC.

## Steps

1. Brainstorm and write the spec as usual, with a Decisions section that includes rejected options. Add
   any term that needed explaining to a small glossary (see below). The user approves the spec.
2. Stop before the usual plan. Write three to five tickets in
   `docs/superpowers/tickets/<date>-update-modules/`, one file each.
3. The user approves the list of tickets, not every detail.
4. Build each ticket in a fresh context, using the same kind of worker as usual. If the user agrees,
   give one ticket to Codex.
5. Run the full test suite and a review, as usual.
6. Close out by hand with the checklist in the Closeout spec. This also tests that checklist before any
   code is written for it.

**Each ticket has:** what it delivers, how to check it, what blocks it, rules that must not be broken,
and risky cases to test. It names no line numbers and contains no code, unless a few lines state a
decision better than words.

## Glossary and decisions

**Glossary:** `docs/glossary.md`, one or two plain sentences per term, no implementation details. It
starts with only the terms T-89 needs, and grows when a term causes confusion. In October we skipped this
for DotForge because the terms were already settled in the specs. The reason to look again: a fresh
session or worker given one ticket hasn't read those specs.

**Decisions:** no new folder. They go in the spec's Decisions section. At close-out, one that affects more
than this feature is copied to "Key Design Decisions" in `CLAUDE.md`. Separate decision records are worth
adding only if that section gets too long.

Workers get the glossary along with their ticket. It is kept only if it settled a question or prevented a
wrong guess.

## What to compare

Baseline: four finished features of similar size (install environment, link existing, manager choice,
config files). Their specs run 850 to 1,300 words and their plans 1,100 to 1,950, with four or five
tasks each.

| Measure | How |
|---|---|
| Reading before approval | Words in the spec and tickets, against the baseline |
| Guessing | Times a worker had to guess or ask because a ticket was unclear |
| Rework | Problems found in review, and fix commits afterwards |
| The user's view | Was it easier to follow and approve? |

One feature can't prove much, so the user's view and the guessing count matter most.

## Decision

- **Adopt tickets** if they were easier to approve and caused no more guessing or rework.
- **Keep short plans** if results are about equal. Changing has a cost, and short plans work.
- **Stop early** if two tickets are too vague to build from. Finish with a short plan.

Whatever the result, write the "no code in plans" rule into DotForge's instructions, so it survives
framework updates.

## Not in this trial

- Installing or updating any skill framework. The ticket rules above are enough.
- OpenSpec. If dated specs remain hard to follow, try it later on a small project.

## Results so far

**Reading before approval:** spec about 1,350 words, tickets about 1,150. The baseline specs were 850 to
1,300 and the plans 1,100 to 1,950.

| Ticket | Worker | Outcome | Unclear points reported |
|---|---|---|---|
| 01 Check assumptions | Fresh Claude subagent, about 3 minutes | Both questions answered. Found that one approved pruning rule didn't hold, before any code was written | 7, of which 4 meant guessing: what "version in use" meant, conflicting instructions about testing, whether to write an answer that breaks a rule into the spec, and whether to rename the section |
| 02 List modules | Fresh Claude subagent, about 19 minutes including two full test runs | Built, with 41 tests. Review found one bug: a scope with no modules gave a false warning. Fixed, with a test | 8, of which 4 were guesses: which gallery to ask, the wording for managed modules, a failed read, and an empty list |
| 03 Update modules | Fresh Claude subagent, about 21 minutes including two full test runs | Built, with 29 more tests. Review found no bugs. A preview on the real modules was correct and changed nothing; no real update has run yet | 9, of which 5 were guesses, mostly results the spec didn't describe: an all-users module already up to date, an error after installing, a managed module from elsewhere, `-WhatIf` output, and which modules `-All` lists |
| 04 Prune old versions | Fresh Claude subagent, about 26 minutes | Built, with 82 more tests. Review found no bugs, and a preview on the real modules was correct. Two slips, both reported by the worker: it wrote the code before the tests, and an early test run looked at the real module folders without changing them | 11, of which 6 were guesses, mostly about what counts as needed and what to show as kept |
| 05 Help and documentation | Fresh Claude subagent, about 18 minutes | Built test-first, with 21 more tests. Review found one misleading message: the help warning called a problem common even when the PC was offline. Fixed, with a test | 8, of which 4 were real guesses: what the warning says, whether help is updated when there are no modules, where it is saved, and PowerShell's once-a-day limit |

After 01 the spec, tickets 02 to 04 and the glossary ("scope") were corrected. After 02 the spec and tickets 03 and 05 were filled in
where its worker had to guess. Running 02 on the real modules gave a correct list, and exposed a conflict in
the spec: `-All` was to try unknown modules, but updates must name an exact version. They are now skipped.

**Close-out by hand, 2026-12-25:** the checklist found that the spec's status was out of date, and following up the
lessons found two problems, now T-99 and T-100 in DotForge's backlog. The checklist lacked a stage for work that is
built but not yet tried by the user, so the Closeout spec now has one. Still to do: the user's first real run, then the
spec becomes implemented and the tickets get their banner.
