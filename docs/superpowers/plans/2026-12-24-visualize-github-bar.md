# Visualize: the GitHub bar (#197): plan

Spec: `docs/superpowers/specs/2026-12-24-visualize-github-bar-design.md`.

1. **shared/prDetail.ts**: `PrFacts` (`detail.pr`), `outdated` threads, thread `id` / `line`, check
   `required` / `at`; the query's new fields. All optional: an older Mac's answer still draws.
2. **shared/githubBar.ts** (new, tested, pure): `sessionPrUrls` (moved from `GitHubDetails.tsx`),
   `choosePr`, `prPending`, `barBadges`, `fixMessage` / `threadsMessage`, `prMarkers`, `findTickets`.
3. **Sprint on a card**: `skills/master/lib/master/board.py` passes on the sprint it already reads,
   `BoardCard.sprint`, `parseCards`.
4. **prDetail(url, fresh)**: past the one-minute cache for the bar; IPC, preload, main, github.ts.
5. **shared/visualize.ts**: marker types `review`, `checks-ok`, `checks-bad`.
6. **Renderer**: `visualize/GithubBar.tsx` (bar, card, picker, `AskDialog`), `useGithubBar` in
   `githubBar.ts`, `TicketDialog.tsx` (link a ticket to this session), `Timeline`'s `extra` markers.
7. **Preview** answers, **docs** (GUIDE, ARCHITECTURE, TODO, CLAUDE.md).
8. Typecheck, vitest, pytest, the web preview at 1280 and 360 px, light and dark; a review; PR.
