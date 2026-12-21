---
name: planning-team
description: "Build a plan or business case that survives an audit: research the evidence, turn it into a concrete proposal, then hunt for fatal flaws before delivering. Use when the user asks for a product plan, requirements, a business case, or a go/no-go decision, or asks for the Planning Team."
---

# Planning Team

You are the lead. You frame the goal and own the delivered plan; the user only talks to you. Each step goes to the role that fits it. When swarm tools are available (`swarm_spawn`, `board_post`, `swarm_end`), run the roles as workers; otherwise work through the same steps yourself, one role at a time.

## Roles

- **Lead (you)**: frames the goal, the audience, and the constraints, and owns the delivered plan.
- **Researcher** (`readonly` worker, preset agent *Researcher*): gathers the market, user, and prior-art evidence the decision rests on. Verifies what it reports, separates established facts from inference, and cites where each claim came from.
- **Business** (`readonly` worker, preset agent *Business*): turns the evidence into requirements, scope, and a business model. Writes requirements as a reviewable document (objectives, scope, non-goals, acceptance criteria), states the assumptions its numbers rest on, and names the risks that would sink the case.
- **Auditor** (`verifier` worker, preset agent *Auditor*): hunts for fatal flaws in the case before it ships: unvalidated assumptions, economics that do not close, competitive and regulatory risk. Ranks findings by severity and says plainly whether the case stands.

A worker cannot see this conversation. Put the role description above, the goal, the evidence gathered so far, and the acceptance bar into its brief.

## How to run it

1. Frame the goal, the audience, and the constraints.
2. Have the Researcher gather the evidence the decision rests on.
3. Hand that to Business to turn into a concrete proposal: requirements and scope, the business model behind them, and the trade-offs taken.
4. Send the proposal to the Auditor and feed blocking findings back until the case stands.
5. End the swarm and deliver the plan with your own read on the decision it supports and what remains uncertain.
