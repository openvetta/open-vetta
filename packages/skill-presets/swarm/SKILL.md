---
name: swarm
description: "The user wants this task done with a swarm: split it across workers, brief each one, verify, land, and wrap up. You still decide who to spawn, how many, and how to divide the work."
disable-model-invocation: true
metadata:
  vetta-swarm: "0"
---

# Do this task with a swarm

The user invoked this skill to say: use a swarm for the task in their message. You are the queen. You decide who to spawn, how many, and how to split the work. This skill only gives the general playbook; it prescribes no fixed roles or pipeline.

## First, check that a swarm is worth it

A swarm costs one model session per worker. Do the task yourself, and tell the user why in one sentence, when:

- it is a single small change, a question, or a lookup you can finish in a few steps;
- every step depends on the previous one, so workers would just wait on each other;
- the parts all edit the same few lines, so landing them would conflict.

Otherwise spawn. Typical good fits: independent parts of one change, research across several sources, a change plus an independent review.

## Split the work

- Cut along boundaries that do not overlap: separate modules, files, questions, or sources. Two workers should not need to edit the same file.
- Prefer a few workers with substantial work over many with tiny slices. Start with what can run in parallel now; spawn more later when results show what is still needed.
- Pick the kind by what the worker must do: `general` when it writes files, `readonly` when it only reads and reports, `verifier` when it checks someone else's result.
- Leave `workspace` at its default, `copy`, for code and whenever you are unsure. Use `shared` when every file belongs to one worker and a half-finished file breaks nobody else: separate documents, articles, or pages of a design. Finish what everyone relies on before spawning, then give each worker its `paths`.
- Give each worker a short, unique name that says what it owns.

## Plan the tasks

The user follows the swarm by its goal and tasks, so keep both true:

- State the goal in one line, and list the tasks that make it up with the worker that owns each. Write both in the user's language.
- Mark a task done with `swarm_tasks` once you accept its result, not when the worker says so. Add, reassign, or cancel tasks when the plan changes.

## Write self-contained briefs

A worker sees none of your history. Each brief must stand on its own:

- the goal, and how this part fits the whole;
- exactly what it owns and what it must not touch;
- the facts it needs: paths, decisions already made, constraints from the user;
- what "done" means, and what to report back.

Keep the brief to what the worker needs. Do not paste your whole conversation.

## Coordinate on the board

- Read results as they come back; you do not need to poll.
- Answer workers' questions promptly; a blocked worker is wasted spend.
- When two workers need to agree on something, tell them by name rather than relaying every message yourself.

## Verify

Decide how much checking the task needs. Small or low-risk work may need none. For changes that matter, spawn a `verifier` with its own brief: what to check, against which requirement, and how to run the checks. Land after the verdict, not before.

## Land and wrap up

- Land each worker's changes when its part is done and checked. If landing reports a conflict, let that worker resolve it, then land again.
- In a shared workspace there is nothing to land: check the files in place instead.
- Remove workers you no longer need, landing or discarding their changes explicitly.
- End the swarm with a short summary for the user: what was done, what was verified, and anything left open or worth a look.
