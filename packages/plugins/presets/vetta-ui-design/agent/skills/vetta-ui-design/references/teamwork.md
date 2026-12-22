# Several agents on one design

For subagents, a team, or any other way of sending agents out. Worth it from about
four screens. One frame is one file, so split by whole frames.

- Work in this project's directory, not in a private copy or worktree. The
  canvas watches this directory, so frames in a copy stay invisible until they
  are merged back, and the `vetd_*` tools may refuse paths outside the project.
- One agent goes first and alone: the look question, the direction, `theme.css`,
  fonts and packages, pictures, `_layout.tsx`, `components/`, and one finished
  frame as the reference. Agents you send usually cannot ask the user anything.
- Then each agent writes only its own `frames/*.tsx`. The shared files keep a
  single owner; an agent that needs a new component asks for it.
- Tell each agent to use this skill, which design and frames are its own, and to
  screenshot only those (`frames: [...]`).
- When all are done, one agent captures the whole set, evens out differences,
  checks the links between screens, and makes the closing `vetd_notes` call.
