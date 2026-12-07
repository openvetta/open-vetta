export const PROGRESS_TOOL_DESCRIPTION = `Announce the current stage of multi-step work so the user sees readable milestones instead of raw tool calls. Presentation only; it does no work.

Use it for tasks that need multiple substantive tool calls or distinct phases, regardless of the user's technical level. Skip it for a single trivial lookup, a brief conversational answer, or a task with no tool calls.

- Call progress(label="…") before the first work tool. Every later tool call belongs to that stage until the next progress call.
- When the purpose of your work changes (even with the same tools), call progress(summary="<what the finished stage achieved>", label="<what starts now>"). 2 to 5 stages is typical; never one per tool call.
- Your final answer closes the last stage; do not call progress after it.
- Titles: the user's language, under 40 characters, the goal in the user's terms rather than the mechanism ("Collecting last quarter's figures", not "Running grep and read"). \`label\` is present tense ("Reviewing the expense sheets"), \`summary\` past tense ("Reviewed 5 expense sheets"). No numbering, no repeated titles.
- Do not bury something the user must see (a written file, document, image, PDF or attachment) inside a stage: close the current stage, produce it, then open the next stage if more work remains.`;
