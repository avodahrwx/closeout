# Assumption checks

**Status:** finished 2026-12-25.

Task 1 of the [version 1 plan](../plans/2026-12-25-closeout-v1.md). Tested with Claude Code 2.1.358 and Node 26 on
Windows 11, using a throwaway plugin and thirteen short sessions, all but one in scratch projects.

| Question | Answer | Seen |
|---|---|---|
| Can one session-start response carry a line for the user and a list for Claude? | Yes, both | Claude repeated a word given only to it. The user saw their line on screen |
| Does a hook that starts Node without a shell work when the path has spaces? | Yes | Plugin in a folder named `my plugin` |
| Is the memory folder beside the transcript? | **Not always** | See below |
| Does `verified` survive when a note is edited? | Yes, but it moves | Claude Code rewrote the header and moved `verified` into its `metadata` block |
| Is `modified` written? | Yes | Added when Claude edited or created a note, also inside `metadata` |
| Does the plugin's path resolve inside a skill? | Yes | With forward slashes, on Windows too |
| What happens when Node isn't installed? | The session starts normally, and the hook is recorded as failed: "Executable not found". The user sees that a hook failed | A hook naming a program that doesn't exist |
| What happens when the hook runs over its time limit? | It's cancelled and its output is lost. The session starts normally | A 2-second limit on a 6-second hook |
| How long do the commands take in DotForge (717 commits)? | Node starts in about 0.2 s. A git command takes 0.04 to 0.1 s, and five at once took 0.18 s | Run read-only, with no test sessions running |

## Where the memory folder is

| Session started in | Transcript | Memory |
|---|---|---|
| The main checkout | The project's folder | Same folder |
| A subfolder of it | A folder of its own | **The main checkout's** |
| A linked worktree | A folder of its own | **The main checkout's** |
| A folder without git | Its own folder | Same folder |

The name comes from the full path of the main checkout, or of the current folder when there is no git. Every character
other than an English letter or digit becomes `-`. The one very long path tested was cut and got a short code at the end.
The cut appears to come at 200 characters. How the code is made isn't in the documentation pages we read.

## What this changes

- **Memory folder:** worked out from the main checkout's path, not the transcript's. For a cut name, use the folder that
  starts with the same characters if there is exactly one. Otherwise say it couldn't be found.
- **Notes:** `verified` and `modified` are read from the top of the header or from `metadata`. A complete rewrite of a note
  dropped `verified`. That's harmless, because `modified` is then new.
- **Git:** ask once for all specs, not once for each. At 0.1 s each, a separate command for each spec would use the whole
  2-second budget at about 20 specs.
- **Plugin check:** Claude Code's strict check fails if `plugin.json` names no author.

## The look at the screen

The short sessions have no screen, so the user started Claude Code in a terminal with two test plugins, one of them set
up as if Node were missing. They saw the line meant for them, and a notice that a hook had failed. The exact wording of
the notice wasn't recorded. The test plugins were deleted afterwards.

So the report can use its planned form, and a missing Node isn't silent. The README still has to say that Node is
required, because the notice doesn't come from Closeout.
