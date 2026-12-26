# Closeout

A Claude Code plugin for the last step of a piece of work. Old specs and finished plans stay in a project for years, and
Claude reads them as if they were still true. Closeout brings them up to date before the work counts as done.

It has three parts:

- The `close-out` skill compares the spec with the code, drafts what is missing and lists lessons worth keeping. It
  changes nothing until you approve.
- A report at the start of a session names what was left open, such as a finished spec whose plan still looks like a work
  order. When there is nothing to report, it says nothing.
- The `closeout` script does the checking. It also writes an index of your specs.

It works with plain Markdown files, whichever workflow or framework produced them.

## Requirements

- Claude Code. Tested with 2.1.358.
- [Node.js](https://nodejs.org) 22 or later. Without it, the script and the report don't run, and Claude Code shows a notice
  at session start that a hook failed. The skill still works: Claude checks by reading, and says so.
- Git is optional. Without it, Closeout can't tell whether code changed after its spec was last confirmed.

All tests pass on Windows 11 and Arch Linux with Node 22. macOS is untested.

## Install

```shell
claude plugin marketplace add avodahrwx/closeout
claude plugin install closeout@closeout
```

To try it for one session without installing it, clone this repository and start Claude Code with its folder:

```shell
claude --plugin-dir /path/to/closeout
```

## Close out a piece of work

When the work is tested but not yet merged, ask Claude to close it out, or type `/closeout:close-out`. You get a proposal
with the spec's new status, its Outcome section, missing decisions and any lessons. Approve it, change it or drop parts.

If the work still waits for something, such as your own try-out, the spec becomes `built`. Ask again once that is done, and
it becomes `implemented`.

## Start with one spec

Closeout checks only the specs that have its header, so an old project doesn't start with a wall of errors. A spec is a
Markdown file directly inside a folder named `specs`. Put this above its title:

```yaml
---
status: approved
verified: 2026-12-25T14:30:00Z
code:
  - src/install/
plans:
  - ../plans/2026-12-20-setup.md
---
```

| Field | Meaning |
|---|---|
| `status` | `draft`, `approved`, `built`, `implemented`, `superseded` or `abandoned` |
| `verified` | When someone last confirmed the spec against the code. `closeout stamp` sets it |
| `code` | Files and folders the spec describes, from the repository root |
| `plans` | Its plans, or a folder of tickets, relative to the spec |
| `supersedes` | Specs that this one replaces, relative to the spec |

The last three may be left out. The skill can also add the header for you.

Finished plans keep their text and get a banner under the title:

```markdown
> **Status: completed, 2026-12-25.** This is an archival record, not a work order. Don't carry out
> this plan. For what was built, see the [spec](../specs/2026-12-20-setup-design.md).
```

## The script

Run it in your project:

```shell
node /path/to/closeout/scripts/closeout.mjs check
```

| Command | Does |
|---|---|
| `check` | Reports problems and changes nothing. `--json` prints JSON |
| `index` | Writes `INDEX.md`, an overview by status, in each folder with specs |
| `stamp <spec>` | Sets `verified` to now |

`check` finds broken links, missing files, closed specs with open plans, and specs whose code changed after they were
confirmed. That last one only means the spec is worth a look, because a change to the code may not affect the design.

It also checks Claude Code's memory notes for the project: broken links, notes missing from `MEMORY.md`, and a `MEMORY.md`
that is getting too long to load in full. If it looks in the wrong folder, name the right one with `--memory <folder>`.

The exit code is 1 when `check` finds errors, 2 when a command fails or refuses to run, and otherwise 0.

## Turn off the report

The report has no switch of its own. Disabling the plugin turns off the skill too:

```shell
claude plugin disable closeout@closeout
```

You can still run the script by hand.

## Limits

- The script can't tell that a decision or lesson was never written down. Only the skill looks for those.
- If you never close work out, the next session reports the open spec, but the lessons may be gone.
- Changed code is noticed only after it is committed, and only for specs that list their `code`.

## The "closeout gate" in cc-spex

[cc-spex](https://github.com/rhuss/cc-spex) has a script with a similar name. It checks for unresolved review findings in Spec
Kit projects. Closeout is unrelated: it checks specs, plans and memory notes, and doesn't look at reviews.

## Development

```shell
npm ci
npm run verify
```

This runs the type check and the tests. TypeScript is used only for checking; the plugin itself has no dependencies.

## License

[MIT](LICENSE)
