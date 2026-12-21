---
name: external-cli-worker
description: Hand a coding task to an external agent CLI from a swarm worker, keep its session id, continue it when needed, check its diff yourself, and report the result as your own reply.
---

# External CLI worker

An example skill, not shipped with Vetta. Copy it into your skills folder and replace the placeholder commands with the CLI you use. The swarm core knows nothing about any CLI: everything specific lives here.

Use this skill when the coordinator's brief, or the user, asks a worker to delegate work to an external agent CLI installed on this computer.

## Requires full-access mode

The session must run in full-access mode. In sandbox mode a worker's commands have no network access and cannot read system credentials such as the macOS Keychain, so the CLI can neither reach its service nor log in. Vetta does not loosen the sandbox for this. If the session is in sandbox mode, do not start the CLI and do not try to work around the sandbox: ask @coordinator to have the user switch the session to full-access mode, then continue.

## Placeholders

| Placeholder | Meaning |
|---|---|
| `<cli> run --json "<task>"` | Start a non-interactive run that prints machine-readable output, including a session id |
| `<cli> resume <session-id> --json "<follow-up>"` | Continue the same external session with a follow-up |
| `<session-id>` | The id the CLI printed for this run |

Never add flags that skip the CLI's own permission checks. In full-access mode Vetta refuses any command carrying a flag from the dangerous-flag list in Settings.

## Workflow

1. **Write the task down.** Restate the brief as one self-contained task for the CLI: the goal, the files in scope, the checks it must run, and "do not commit". The CLI cannot see the board or your brief.
2. **Start it in the background.** Run `<cli> run --json "<task>"` with `run_in_background: true`. End your turn with a short note such as "Started the external run; waiting for it." You show as waiting, and Vetta wakes you with a task notification when the command ends. Do not poll or sleep-wait.
3. **Record the session id.** When you are woken, read the command's output (the notification, or `task_output` for the full log). Find the session id and keep it in your todo list, for example `external session: <session-id>`, so a later turn, or a resumed one after a pause, can find it.
4. **Continue if needed.** If the run stopped short, asked a question, or its checks failed, answer from what you know and run `<cli> resume <session-id> --json "<follow-up>"` in the background again. Go back to step 3. Stop after three rounds and report what is still open instead of looping.
5. **Check the diff yourself.** Run `git status` and `git diff` in your working directory. Read every changed file. Confirm the change does what the brief asked, touches nothing outside its scope, and that the checks named in the brief pass when you run them. The CLI's own summary is not evidence.
6. **Reply.** Your final reply is the report the coordinator gets. Write it as your own work: what changed and why, the files, the checks you ran and their results, anything you rejected or fixed after the CLI, and whether the change is ready to land. Mention the external session id only as a footnote for follow-ups.

## When things go wrong

- The CLI says it is not logged in, or cannot reach its service: you are probably in sandbox mode (see above). Report it to @coordinator; the user decides whether to switch the session to full-access mode. In full-access mode, a login problem is the CLI's own: report it as it is.
- You are paused or retired while the CLI runs: Vetta ends the CLI and everything it started. After you resume, check the working directory before resuming the external session, since the run was cut short.

## Example: Codex CLI

With the [Codex CLI](https://github.com/openai/codex), the placeholders become:

| Placeholder | Codex CLI |
|---|---|
| `<cli> run --json "<task>"` | `codex exec --json "<task>"` |
| `<cli> resume <session-id> --json "<follow-up>"` | `codex exec resume <session-id> --json "<follow-up>"` |
| `<session-id>` | The `thread_id` in the first JSON event of the run |

`codex exec` applies its own sandbox by default; keep it that way rather than passing its bypass flags, which belong in Vetta's dangerous-flag list. Check `codex exec --help` on your machine, since flags change between versions.
