# Visualize: the GitHub bar (#197): design

Visualize (#189) shows what a session did, not where its work stands on GitHub. This adds one line
under the figures: the session's ticket, its PR and what blocks it. **Show details** opens the full
card in place. It shows in Timeline, Flow and Files alike.

## Decisions

Chosen by the user: the bar (not a side panel or a tab); an action shows its message first; the
newest open PR, with a picker for the others.

1. **One reader.** The bar extends `prDetail` (`shared/prDetail.ts`, `GitHubClient.prDetail`), which
   Session details → GitHub already uses. No second query, no new IPC channel for the PR, nothing in
   `AppState`. The new fields are optional, so an older desktop with a newer web tab still works.
2. **Which PR.** `sessionPrUrls` (now in `GitHubDetails.tsx`, moved to `shared/`). It already holds
   the PR of the branch the session's folder is on now (`Sources.pollPrs`, `ownsBranch`), so an empty
   branch in the board link (#27) does not hide the PR. The bar shows the newest open one, else the
   newest. With two or more, the PR number is a picker; the choice is kept per session while the
   window lives.
3. **Pending is one pure function**, `prPending(detail)` in `shared/githubBar.ts`. The bar, the card
   and the tests use it. A merged or closed PR has nothing pending.

## The bar

Left to right: ticket number and board column, PR number and state, pending badges (most serious
first, at most four, then "N more"), "Checked 12 s ago", **Show details**. Open or closed is
remembered for the window (`md.viz.github`). At 360 px the badges wrap, the time moves into the
card and the card is one column.

| State | The bar says |
|---|---|
| No ticket | "No ticket linked" and **Link a ticket** |
| No PR | "No pull request yet" |
| Draft, checks running | Draft, "Checks running, 5 of 9" |
| Nothing pending, approved | "Approved, ready to merge" (only when GitHub says it can merge) |
| Merged or closed | the state, by whom and when |
| Read failed | the last answer stays, "Not up to date, last checked 9 min ago", **Try again** |

## Pending, in this order

| Item | From GitHub | Action |
|---|---|---|
| Changes requested, by whom | latest review of each reviewer | Open |
| Required check failing | checks, `isRequired` (any check, when the PR has no required one) | Logs, Ask to fix |
| Conflicts with the base | `mergeable: CONFLICTING` | Ask to fix |
| Unresolved threads, by whom | `reviewThreads`, outdated ones included | Send to session |
| Review requested, not done | `reviewRequests` (people and teams) | Open |
| Behind the base, N commits | the base compared with `refs/pull/N/head`, so forks too | Ask to update |

A failing check that is not required shows in the PR section, not as pending. `mergeable: UNKNOWN`
(GitHub is still working it out) shows nothing, and the next read settles it.

## The card

- **Pull request:** state, title, head → base, author, last update, files, +/− lines, commits, and
  each failing or running check with its link; passing ones as a count.
- **Ticket:** title, column, assignees, labels from the board card already in the state; sprint only
  when it is in one (the board read has it, the cards did not pass it on). **Open** opens GitHub: the
  Board has no popup for a ticket whose session is running.
- **Link a ticket:** `LinkDialog` goes from a ticket to a session. This needs the other direction: a
  small ticket search over the board's cards, or a pasted issue URL, then the same `linkSession`.

## Actions

Ask to fix, Ask to update and Send to session open a dialog with the message, editable, and **Send**
/ **Cancel**. Send uses `sendText`: the same safe delivery as any message, so a session with a draft
in its prompt gets it later ("waiting to send") and one at a permission prompt refuses it with the
reason, which the dialog shows. Messages carry thread links and ids; review text is quoted as the
reviewer's words, clipped, since on a public repo anyone can write it. For a session that ended, the
buttons are off and say why.

If the PR watch already delivered the threads (`WatchInfo.threads`), the dialog says "Already sent
to the session at 11:32"; sending again is allowed.

## Refresh

`useGithubBar` reads while the Visualize tab is on screen and the window is visible: at once, when
the PR's live state or its PR watch changes, and each minute. Hidden: no reads (#160). These reads
skip the reader's one-minute cache, so "Checked" is true; one costs one GraphQL point.

## Timeline markers

PR opened, review (approved, changes requested), checks finished, merged, closed: at the times
GitHub gives, drawn as an overlay in the renderer. They are not put into the transcript's model, so
stats and replay stops do not change. "PR opened" is left out when the transcript already has it.

GitHub gives check times for the latest commit only, and no time for a conflict. So checks of older
commits have no marker, and a conflict shows in the bar, not on the Timeline (the mockup drew one).

## Web app

`prDetail`, `sendText` and `linkSession` are already allowed for browsers (`DECK_ACCESS`), so the bar
works there with no backend or protocol change. At phone width it is the 360 px layout.

## Tests

- `prPending`: each item alone, all together, their order, draft, merged, `UNKNOWN`.
- `parsePrDetail`: the new fields, and an answer without them.
- PR choice: newest open, all closed, picked one gone.
- Messages: links, clipping, quoting. Markers: times, no duplicate "opened".
- Preview page: every state in the table, at 1280 and 360 px, light and dark.

## Not in this ticket

Replying to or resolving threads, the diff, approving (#142); merging from the bar; the split view
(#196). #196 also changes `VisualizeTab.tsx`, so whichever merges second takes the conflict; the bar
is its own component to keep that small.

## Checked on GitHub

One query gives `isRequired` and the behind count, forks included, for one rate-limit point.
