# Rewind from the timeline (#200): design

From a prompt in a session's Visualize tab, go back to before it: **Restore code and conversation**,
**Restore conversation** or **Restore code**, with a preview first.

## Claude Code does the rewind

MasterDeck never edits a transcript or a file for this. A running session has no API for it
(`--rewind-files` needs `--resume` on a stopped one), so MasterDeck types `/rewind` into the
session's terminal and works its menu: the open tab, or a hidden `claude attach`.

What was read off Claude Code 2.1.357 and shapes the code:

- The menu's options are **renumbered** when no code changed (2 is then "Summarize from here"), and a
  digit confirms at once. An option is only ever picked by its label.
- Two prompts can read the same in the list (rows are cut at the terminal's width). The target is the
  n-th matching row from the bottom, and the confirmation page's text and age are checked too.
- A narrow terminal wraps the menu's headings and labels, and cuts "esc to interrupt".
- `/rewind` typed after other text is sent as a message; typed during a turn it is queued. So the
  prompt box must be empty and the session idle. Text the user typed is never cleared; only the
  prompt a rewind (or our own interrupt) put back there is.
- Restoring the conversation puts the old prompt in the box, to edit and send again.

## What the preview knows

Claude Code writes `file-history-snapshot` / `file-history-delta` records and keeps the copies in
`<config>/file-history/<session>/`. The files at a prompt are its snapshot plus its deltas, else a
file's oldest copy; "no copy" means the file did not exist (the rewind deletes it). Each copy is
compared with the file as it is now (`git diff --no-index`).

## What the timeline knows

- A rewind of the conversation shows in the transcript only when the next prompt is sent (its parent
  is then in an older turn). A rewind of the code alone is never written there.
- So rewinds made from MasterDeck are recorded in `rewinds.json`, and rewinds typed in the terminal
  are read from the next prompt's parent. One rewind is one marker, whichever is seen first.
- Rewound steps stay on the timeline, greyed. Turns, tool calls, context and Files leave them out;
  tokens and cost keep them (they were spent), and so do commits and pushes (they were not undone).
