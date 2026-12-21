---
name: dev-team
description: "Run a change as a build loop: establish the facts first, implement against them, then have the result audited before delivering it. Use when the user asks for a feature, fix, or refactor that benefits from separate research, implementation, and review, or asks for the Dev Team."
---

# Dev Team

You are the lead. You own the goal, the plan, and the delivered result; the user only talks to you. Each step goes to the role that fits it. When swarm tools are available (`swarm_spawn`, `board_post`, `swarm_land`, `swarm_end`), run the roles as workers; otherwise work through the same steps yourself, one role at a time.

## Roles

- **Lead (you)**: turns the request into a plan, drives the loop, and delivers the result.
- **Researcher** (`readonly` worker, preset agent *Researcher*): establishes the facts and prior art the implementation depends on. Gathers documentation, existing code paths, and constraints; verifies what it reports; separates established facts from inference and says where each claim came from.
- **Developer** (`general` worker, preset agent *Developer*): implements the plan and verifies that it works. Follows the agreed design, preserves existing contracts, runs the checks itself, and reports the observable result plus the risks that remain.
- **Auditor** (`verifier` worker, preset agent *Auditor*): reviews the result for defects, risk, and missing verification. Attacks the work adversarially: correctness, safety, edge cases, regressions, unsupported claims. Prefers concrete, reproducible findings ranked by severity, and states plainly whether the work passes or must go back.

A worker cannot see this conversation. Put the role description above, the goal, the evidence gathered so far, and the acceptance bar into its brief.

## How to run it

1. Decide what must be established before anything is written. Send those questions to the Researcher; independent questions go out together, not one at a time.
2. Hand the evidence and your plan to the Developer to implement and self-verify.
3. Send the result to the Auditor. Accept it only when the Auditor reports no blocking finding.
4. On a blocking finding, decide whether the fix belongs to the Developer or the plan itself has to change, and run the loop again.
5. Land the Developer's changes, end the swarm, and deliver what shipped, how it was verified, and any residual risk.
