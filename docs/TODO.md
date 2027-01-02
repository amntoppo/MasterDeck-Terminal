# TODO (as of 2026-10-06)

Open work, grouped and roughly prioritized (P1 first). Each item: context, where in the code, and
a suggested approach. Nothing here is started. The older design note for Codex/Copilot support is
the repo-root [TODO.md](../TODO.md).

Each open item below is also a GitHub issue with code pointers, approach and acceptance criteria:
[issues #4–#64](https://github.com/amntoppo/MasterDeck-Terminal/issues). Close the issue in the PR that
fixes it, and move the item here to "Recently done".

## Mobile push (#223): open points (2026-12-30)

- **A phone's terminal is one more approved browser** (2026-12-31): the phone app asks for approval
  with the three words and then uses the browser bridge unchanged, so nothing changed here. The
  approval question shows the name the phone sent (it ends in "(MasterDeck app)") but has no mark
  of its own for a phone, and Settings → Account lists it among the browsers. The upgrade: the
  server telling the Mac a request is a phone's, and the question saying so.
- **The release after the merge**: the automatic release of #231's merge did not finish (the macOS
  test job got no runner, twice); until a release goes out, installed copies do not send to phones.
- **Never sent to a real phone**: the message, CloudSync's gate and the phone client are tested;
  `sendMobile` (the glue in `main/index.ts`) has no test, and no push went through the real line.
- **Allow / Deny needs the menu read first**: a permission prompt's note has buttons only when the
  session's menu is known in the state that adds the item (a prompt MasterDeck's hook holds). A prompt
  read off the screen starts as a plain item and becomes a menu on the same id, so no second note
  goes out and the phone opens the item instead. The upgrade: a follow-up note when that happens.
- **A phone hides details by default**, so the buttons show only after the user turns that off there.
- **Hide details is applied by the server**, so the text still leaves the Mac: the upgrade is the
  Mac leaving it out when every phone hides details.
- **The Phones list and the column's note were not looked at on screen** (the Account panel is the
  window's only, so the web preview does not show it).
- **Send test** on the Mac also sends a test to the phones.

## Reading a session's turns remotely (#222): open points (2026-12-30)

- **Not checked against a real remote client**: the reader was run on a real transcript (read
  only) and through `RemoteCommands` in tests; no command came over the real line.
- **`session.read` and `card.move` have no limit of their own on the Mac** (a read parses up to 8 MB on the
  main process, about 0.1 s; a move is a forced GitHub read): they rest on the server's 60 commands a minute.
  And master-agent can be read, whose transcript holds prompts for every session: the owner's to decide.
- **`card.move` was never run against GitHub** (tests use a stand-in): the first real move is the
  user's. It moves only cards in `state.board`, so not an issue shown by the repository view alone.
- **Only the transcript's last 8 MB is read.** A session whose last turns hold very large tool
  results gives fewer turns than asked (`more` is true). ponytail: an index like `VizIndex` would
  page backwards; worth it only if a reader wants older turns.
- **A turn's images and attachments are left out**, and a question asked with a menu is not in
  the transcript until it is answered (Needs you shows it).

## Hand over a session (#215): open points (2026-12-30)

- **Not checked:** two real machines, two Claude accounts (a transcript holds signed thinking
  blocks: whether another account's API takes them is unknown), a real `claude --bg --resume
  --fork-session` of an imported transcript, the dialogs in the Electron window, the GitHub assign.
- Uncommitted work does not travel (a patch or a WIP commit could), and the receiver checks the
  branch out by hand.
- The sender's GitHub assignment is left as it is; only the receiver is assigned.
- The server hands out the hand-over public keys: a server that lied about a teammate's key could
  read a package made after the lie. A fingerprint to compare by hand is not built.
- A conversation over 200 MB raw or 32 MB packed is refused; nothing trims it.
- Subagents' transcripts, notes, the queue, held messages and PR watches stay on the first Mac.
- An offer shows in Needs you as a notice that points to Settings → Team; it has no Accept of its own.
- If the receiver's start succeeded and the sender cancelled in the same moment, both sessions run.
- From the review (2026-12-30), not fixed: a session resumed before the offer may keep a ticket link
  under an older id (only the id at the offer and the current one are unlinked); the download's size
  cap applies after the body is buffered when the server sends no length; reading, deflating and
  checking a large conversation runs on the main process and can freeze the window for seconds; an
  offer is not signed by its sender, so the server could forge one "from" a teammate.

## Share a session read-only (#214): open points (2026-12-27)

- **Not checked:** the installed app (the dialog's Create link and Copy in the Electron window,
  the mark on a real session), a real Claude session's screen through `claude attach`, the
  deployed server and web app, a phone, Windows, two machines across the internet.
- The link's key is all that proves the Mac to a viewer: someone who holds the link and controls
  the relay could show other viewers a made-up terminal. Inherent in "the link is the right".
- A Mac that was never online since its launch lists no links and cannot revoke one (the account
  is known from the line's welcome); a revoke the server did not hear is sent at the next connection.
- **Revoke all** ends every link of the account on the server, also another Mac's; the count shown
  is this Mac's.
- A viewer's page that is frozen without a `pagehide` (a suspended phone tab) can hold one of the
  link's five places until its socket dies; the server has no idle limit for viewers.
- The viewer's terminal is the session's size scaled down: on a phone a 120-column session is small
  and there is no zoom or pan of its own (the browser's pinch works).
- A shared session opened by the bridge is attached at 120 x 36; a session the window already shows
  is shared at the window's size, so a viewer sees it change size with the window.
- No way to share with a team only (sign-in required): the link is the whole right to view. Part 3
  of #143 (#215) may want that.
- No scrollback for a viewer beyond what the Mac's mirror holds, and none from before they joined.

## The Board's Team view: open points (2026-12-30)

- **Not checked:** the loading and failed-read lines on screen (the preview answers at once), the Electron window, real teammates' presence (the web preview's fixture only),
  the web app over the bridge, a phone, Windows.
- It shows only tickets this Mac knows (its boards and read repositories). Showing everything a
  teammate is on needs a whole-team read on the server, which changes the presence rule ("only
  for tickets the reader names"): a decision first.
- More than 500 known tickets: the rest are not asked about (the user's own first, finished
  columns last; the view says how many). A second read would cover them.
- From the review, not fixed: the sprint picker, Summary and New ticket stay in the header in Team
  mode and act on the hidden tab; toggling loses the columns' scroll position; after leaving Team
  mode the cards' chips are the old ones until the next read answers; a session hidden from the
  team shows in the user's own column with no mark.
- `shareBridge.test.ts` "never attaches to a session that is not running" failed once in a full
  run and passed alone (timing).
- Cards are read only: no Start a session, Assign or hand-over from the view.

## Teams and Board presence (#143): open points (2026-12-24)

- **Not checked on real machines.** Two Macs, two real accounts, a real invite mail, the chips on
  a real Board, the web app over the bridge, a phone, Windows. Checked: the suites, the web preview,
  and the app's line, publisher and team client against a local backend. Live since 2026-12-26
  (0.9.2-beta.27, the backend and the web app deployed); on production only the routes and the
  served bundle were looked at, nobody has signed in with two accounts.
- **The session row does not show that a session is hidden from the team**; only its menu's tick does.
- **Nothing tells you when you were added to or removed from a team** (no Needs-you item).
- **Presence needs Remote on.** With Remote off the Board's chips are not read either, though the
  read is plain REST: `AppState.teams` comes over the line. A read of `/v1/teams` at start would lift that.
- **A Board tab with more than 500 cards** gets chips for the first 500 only (`cleanTickets`), without a word.
- **A repository whose name starts with `.` or `_`** (`acme/.github`) is neither published nor read:
  the protocol's `PRESENCE_REPO_RE` wants a letter or digit first. Change it in the backend first.
- **Parts 2 and 3** are their own issues: share a session read-only (#214), hand over a session (#215).

## Windows paths in Visualize: open point (2026-12-24)

- **On Windows the Files view and a step's details take every file as outside the session's folder**
  (no Open file / Open diff): `under` in `shared/visualize.ts` and `StepPanel` compare with `/` only.
  Use `relativeTo` (`shared/filePath.ts`), which knows both slashes.

## Energy and many sessions: open points (2026-12-24)

Three stacked PRs (periodic work; terminals; the state's way to the window). Left open:

- **Not checked in the installed app** with real sessions over a working day, on Windows, or with
  the web app over the bridge. Measured only in the isolated app (numbers in the PRs).
- **The main process is still 2-3 % of a core when idle.** Its JavaScript is idle 97 % of the time
  (CPU profile); the rest is outside it: starting `claude agents` every 3 s and git, and Chromium's
  own threads. Next step: `claude agents` less often when the hook events show nothing changed.
- **The pane in front, the Details panel and the Board still draw at every changed state**: rows
  and the panes behind other tabs are memoised (`steady`), the rest takes the whole state. A store
  with a selector per slice would end that; a draw measured short, so it was left.
- **Only the two 3 s polls are gated** (`emitIfNew`: no state when the session list and the open
  tabs' details read nothing new, else one every 12 s). The other 40-odd `emit()` calls are
  events and stay. What moves with the clock alone (a loop quiet for 5 minutes, a snooze that
  ran out) can show up to 12 s later than before while nothing else changes.
- **A hidden terminal still takes its output** (in 300 ms batches). Holding it back and drawing
  the pane afresh when shown was left out on purpose: the pane's scrollback would shrink to the
  200 KB replay, and a hidden terminal must still answer a program's questions.
- **A pane shown in two places at once** can be taken for hidden by `PtyBatch` when one view goes
  (the `MacPanes` limit): 300 ms batches until it is typed into or resized.
- **The state itself is large** (2.8 MB on one Mac: finished proposals with their prompts, past
  sessions). Trimming what `build()` puts in would help every consumer, the bridge included.

## Visualize's GitHub bar (#197): open points (2026-12-24)

- **Checks of older commits and conflicts have no Timeline marker**: GitHub gives check times for
  the latest commit only and no time for a conflict. MasterDeck would have to record them itself.
- **On a phone the open details leave no room for the Timeline** until they are hidden again.
- Not checked: the Electron window, the real web app over the bridge, a real session being sent one
  of the messages.

## Visualize (#189): open points (2026-12-23)

- **Only the current session id's transcript is read.** A resumed session that got a new id shows
  the work since the resume. Merging the earlier transcripts needs the chain of ids per
  `Session.key`.
- **Guessed record shapes.** No sample was found for: an API retry record (`system` /
  `api_error`), a Monitor's task id, and a permission prompt the user answered by hand (only
  refusals and `permissionDecision` are marked). Check against real transcripts when they turn up.
- **Cost points** carry the time of the last line read before them (`cost-state` has no
  timestamp), and the context percentage is the live value from `state.stats`, so replay shows
  context in tokens only.
- **Files outside the session's folder** (another worktree) are listed but do not open in a tab.
- **The timeline's blocks are not reachable one by one** (a canvas): a screen reader gets a summary
  of it, and the list under it has every step.
- **From the review of the PR, left as they are** (none harms a normal session): the main
  process keeps a looked-at session's parsed state until the next ask of any session (no timer by
  design); a single transcript line far over 1 MB is rescanned per chunk (slow, never a freeze);
  the timeline's axis draws at most 4,000 ticks from a stretch's start, so a stretch over about an
  hour zoomed to 1 s ticks loses its labels past that; the lists are made again on every model
  change; "Show in the conversation" reads the whole transcript per click, as History
  does; paths are shortened assuming `/` (Windows).
- **Not checked**: the Electron window, the real web app over the bridge, a real phone, Windows,
  a session that is live while watched (the preview's fixture only).

## Rewind from the timeline (#200): open points (2026-12-24)

- **It reads Claude Code's `/rewind` menu off the screen** (checked with 2.1.357). When the menu's
  words change, a rewind stops with a message and nothing restored; update `shared/rewind.ts` and its
  tests with the new screens. An API for a running session would replace the whole driver.
- **A `/rewind` of the code only, typed in the terminal, is never seen**: Claude Code writes nothing
  about it. After **Summarize from here** a terminal rewind may grey too few steps.
- **A very short terminal** can cut the menu; the rewind then stops and says to make it taller.
- **Not checked**: the real web app over the bridge, a real phone, Windows, sessions with subagents'
  edits, a conversation of hundreds of prompts.

## Session links (`masterdeck://`): open points (2026-12-15)

- First check in the installed app: a click in Chrome on a copied link, with MasterDeck closed and
  running (`open-url`); then the same on Windows (`second-instance`, the NSIS registry entry).
- The web app could offer an https link (`app.masterdeck.dev/session/<key>`) that opens the session
  there, with a button to hand off to the desktop app; today the link is the desktop's only.
- Links to a Board card or a Needs-you item (`masterdeck://ticket/…`, `masterdeck://item/…`) would
  reuse `parseDeepLink` and `reveal`.

## Shipping / ops

- **masterdeck.dev in Google (2026-10-10).** The site is live but not indexed yet, and "masterdeck"
  also names a card trick and a decking brand. Done: structured data, the brand in the home page's
  h1, sitemap dates, IndexNow on deploy, one address (no workers.dev), links from this repository
  (website field, description, topics, README, release notes). Left, by hand: add the domain to
  Google Search Console (Domain property, verified through Cloudflare), submit
  `https://masterdeck.dev/sitemap-index.xml`, request indexing of the home page, and import it into
  Bing Webmaster Tools. Then links from elsewhere (a launch post, Claude Code lists) do the most.

- **P2 · First launch after a local reinstall hangs — cause found (2026-10-03).** A stack sample of the
  hung main process shows it inside a JS timer → `SecItemCopyMatching` → `SecKeychainItemCopyContent` →
  `SecurityServer::ClientSession::decrypt` (blocked in `mach_msg`): a synchronous Keychain read
  (`safeStorage` / "MasterDeck Safe Storage") waiting on macOS's "allow access" prompt, which appears
  because every local build has a new ad-hoc signature. It runs before `createWindow()`, so there is no
  window, and the blocked main thread ignores quit and SIGTERM. Fix options: (a) sign local builds with one
  stable self-signed identity (`CSC_NAME` / `codesign -s`) so "Always Allow" sticks; (b) create the window
  first and do every `safeStorage` read after it, off the startup path, with a visible "waiting for
  Keychain" state; (c) both. Until then: click Always Allow on the prompt (it can sit behind other
  windows). GitHub issue #6.
- **P1 · Backend CI deploy broken.** The CI Cloudflare token gets error 7403. Where:
  `masterdeck-backend/.github/workflows`. Approach: give the token Workers Scripts:Edit + the
  account/zone permissions the custom domains need, or drop the deploy job and keep local
  `npx wrangler deploy`.
- **P2 · Measure web-bridge upload with a web tab open** after the state-patch rollout (before:
  134 MB / 3 min). Approach: [OPERATIONS § Measuring upload](OPERATIONS.md#measuring-upload) with
  busy sessions and one tab on Terminals and one on Tasks.
- **P3 · User to confirm Cloudflare billing**: Free plan, payment method, and whether
  `masterdeck.dev` auto-renews (Registrar). Not code.
- **P2 · Global git rules sending GitHub over SSH beat a session's account.** A
  `url.<ssh>.insteadOf`/`pushInsteadOf` for `https://github.com/` in the user's global git config
  wins over the per-session rewrite (`accountEnvBlock`), so a session may push as the SSH key's
  account. Today it is only detected (`githubSshRewrite` in `main/accountEnv.ts`, a `warning` on
  `ghAccounts`). Approach: give sessions `GIT_CONFIG_GLOBAL` pointing at a copy of the global config
  without those rules, or a per-account `core.sshCommand` with the right key.

- **P3 · Multi-account polling gaps.** `master board`'s `errors` don't name the account (the app
  shows them as is); a rate limit on one account pauses the app's polling for every account
  until it lifts (accepted simplification, as in PR watch); untagged team PR pages cached
  before a second account was connected are dropped (not kept as the primary's) if the primary's
  first search fails; `me`/assignable users are the primary's only.
- **P3 · A "duplicates" hint.** Resumes no longer make copies (see Recently done), but copies made
  before the fix, or by hand (`claude --bg --resume <id> -n …`), still show as two sessions of one
  name. They are not cleaned up automatically (MasterDeck never removes a session): the user
  removes them. Show a hint on sessions that share a name (Sources/Sidebar).
- **P3 · A copy made by `master spawn` does not inherit the ticket link in the app.** `resumeAs`
  calls `Sources.noteCopy`; `master spawn` only writes the copy's account and the superseded ids,
  so the app does not know which session the copy came from. Write the pair (old → copy) to a
  file the app reads, or parse it from the proposal's note.
- **P3 · A copy does not carry the old session's model and permission mode.** A resume as another
  account passes `--settings` and `-n` only; the status line's model is a display name, not
  always a valid `--model` value. Read the saved options from the bare-resume note or the
  transcript if this matters.
- **P3 · Master reports guard, hook input.** `tool_input.to/message/summary` and
  `agent_id`/`agent_type` follow Claude Code's documented PreToolUse input; not yet checked
  against a live session's payload. If a field differs the guard fails open.
- **P2 · Board tab builder folders and Claude Code's trust dialog.** Every new Board tab's
  builder folder (`ticket-builder/tab-<id>/`) shows Claude Code's trust dialog until it is
  accepted, and its pre-approved permissions are ignored until then. Check after a reinstall
  whether trusting `<home>/ticket-builder` covers its `tab-*` subfolders; if not, pre-trust each
  new folder or start them in the shared folder.
- **P3 · Parked: gh-active notice with `GH_TOKEN` in the app's env.** When the app's environment
  carries `GH_TOKEN` (or `GITHUB_TOKEN`) for another user, the notice that gh's active account is
  not the primary gives wrong advice (gh uses the token, not the active account). Approach:
  suppress the notice when `GH_TOKEN`/`GITHUB_TOKEN` is set.
- **P3 · Phone/API clients and `session.start.account`.** The protocol field is merged and deployed
  in the backend (PR #10); no web or phone UI sends it yet.
- **P3 · Several-accounts review leftovers (small).**
  - Config parsing: `parseAccounts` warns on every parse, top-level `repos` are ignored once an account lists repos, a duplicate board under two accounts is dropped silently, `repoFromRemote` accepts any host for scp/ssh forms, `ssh://git@github.com:443/` and aliases without `user@` are not rewritten, `#` anywhere strips the rest of an ssh config line, login and board keys compared case-sensitively in `accountForProject`/`sessionAccount`.
  - Accounts: a removed account's file lingers up to an hour after its last session ends; a failing `configSave` writes a `config.backup.<ts>.json` each launch; a transient `gh auth token` failure deletes an unused file until the next refresh; `accountClients` never evicts removed logins; an invalid `GHC_ACCOUNT` fails open to the default cache key; `ghc --status` reads only `paused.json`; gh's active account is read each minute (a switch shows up to a minute late); the master-agent notice also shows for a master started by hand while gh's active account is the primary; Setup's scopes with several accounts are the intersection (`project` vs `read:project` not merged).
  - Sessions: `accountOfSession` matches spawn proposals by name only (a reused name picks an old account); `proposalAccount` reads the latest snapshot; AssignDialog's default ignores a proposal's `spawn.account`; a removed or unhealthy recorded login is still shown and sent on resume (fails visibly); unhealthy and unknown accounts get the same remote refusal text; PR watch: an entry whose account was removed falls back to the primary, and a PR shared by two sessions keeps the first one's account.
  - Setup/UI: `closeLogin` may run twice, repeated Log in clicks open duplicate gh-login tabs, the gh-login pane inherits the app's env (a `GH_TOKEN` set at launch makes `gh auth login` refuse), a board held by another account stays in raw `boards` state.
  - Board/PRs: untagged cards on unconfigured boards show only on the primary tab, the global `selectedSprint` may name a sprint the tab's account lacks, after multi to single stale tagged team PR copies show twice until the next refresh.
  - Ticket builder: `md-ticket-builder-*` sessions are hidden by name, a corrupt `context.json` skips the remote account check, and a ticket session's account is sticky.
  - Tests missing: multi-mode gating, remote refusal, dismiss-heal, the `context.json` read, `Sources` glue; the `.pane-head` layout and a prettier warning on `main/index.ts` were not checked.
- **P3 · Old per-tab ticket-builder folders are never removed.** With two or more accounts each
  Board tab gets `ticket-builder/tab-<id>/`; closing the tab leaves it (so reopening continues).
  Main doesn't know which tabs exist (they live in the renderer's storage), so nothing sweeps them.
  Approach: the renderer reports its tab ids, and `tab-*` folders of no tab untouched for 7 days go.
- **P2 · First real run of "Create a GitHub board".** Everything is tested against a fake gh; the
  mutations were checked by schema introspection only. Run it once on a throwaway repository and
  confirm: the default Status field is there and its options keep their ids, 20 aliased
  `addProjectV2ItemById` per request pass GitHub's secondary limits, a repository of another owner
  links, adding an issue twice is harmless, and whether `projectsV2(query: "is:open")` lists a board
  created seconds earlier (the duplicate-name check after a timed-out create relies on it: if the
  search lags, a second Create of the same name is not refused). Where: `main/boardCreate.ts`; the spec's §9
  (backend repo, `docs/superpowers/specs/2026-10-05-board-without-a-github-project-design.md`).
- **P3 · Existing boards without a sprint field show nothing under "Current sprint".** Only boards
  MasterDeck creates are marked `sprintless`. Approach: let Setup write the marker when the detected
  board has no iteration field (`setup._board_of` knows), after the user agrees: it changes what such
  a board shows (everything, on every sprint choice).
- **P3 · What a board-creation run could not add is kept in memory only** (`BoardCreator.pending`):
  after a restart, Try again is gone and the issues must be added on GitHub. Approach: a small file
  under `MASTERDECK_HOME`, or an "Add missing issues" action that lists a board's repositories' open
  issues that are not on it.
- **P3 · Accounts with more than 10 repositories or 300 open issues and no board** see a cut-off
  Board (it says so). Approach: page further on demand, or filter by assignee in the query for the
  Mine tab.
- **P3 · Create a GitHub board from the web app / phone** is blocked by design; revisit if asked
  (needs a confirmation flow that does not rely on the Mac's dialog, and a way to fix a missing scope
  remotely).
- **P3 · The first sweep after the upgrade can raise many ASSIGN proposals** for a user with no
  board and many old open issues assigned to them: every one in Todo with no session is proposed, and
  there is no cap (spec A4 leaves it so). Approach: cap the ASSIGN proposals per sweep for derived
  issues (newest first), or propose only issues updated in the last N days. Where: `rules.propose`,
  `normalize.repo_issues`.
- **P3 · A repository that answers null with anything but NOT_FOUND is asked again on every sweep.**
  A partial answer makes gh exit 1, the shared cache stores only exit 0, and only `NOT_FOUND` is
  remembered (`missing-repos.json`), so a repository that keeps answering e.g. `FORBIDDEN` (SAML,
  access removed without a rename) means the whole repository query is sent again each time, for
  every repository of the account. Approach: remember such a repository for a few minutes (a short
  TTL beside the hour for NOT_FOUND), still naming it in `unread`. Where: `collect.Live.repo_issues`.
- **P3 · Board without a GitHub project: review leftovers (small).**
  - Board creation (`main/boardCreate.ts`): an account error from `makeGhRunner` on the create call
    ("not ready yet", "needs to log in again": never sent, empty stdout, `ghc.ts`) still gets the
    "may have been created" suffix (only `accountGh`'s refusal is marked `NOT_SENT`); `columnsOf`
    refuses a Board that is not loaded but cannot tell a stale one (an old cache), so issues may get
    the column they had at the last read; a repository link that keeps failing does not by itself
    keep the job pending (it is retried only when Try again runs for another reason), and no test
    covers a run whose only leftover is an unlinked repository; Try again after the account was
    disconnected answers "nothing left to add"; with one account Try again is refused while gh's
    active login is not the one that confirmed (it must be switched back by hand; a job made while
    gh named no active login can only be retried in that same state); a status request that failed after GitHub applied it
    is sent again on Try again and overwrites a move made on GitHub in between (one batch); the
    duplicate-name check reads the owner's first 100 open boards (the confirmation says so).
  - Board tab (`BoardView.tsx`, `shared/derivedBoard.ts`): "Could not read <repositories>"
    (`'not-read'`) shows only when the tab has no card at all; with cards from other repositories
    only the note line says it. An account whose whole read failed (no part at all) shows "Loading
    board…" again during each later refresh, then "Could not read" (`awaitingRead` cannot tell a
    first read from a read after a failure). `boardDeriver` keeps the board's identity stable but still builds
    the derived objects on every state build. `columnsWithDerived` (remote snapshot): a board with
    both kinds of cards whose own columns share a name with MasterDeck's, and a board with no cards,
    are untested edges. A "Nothing selected" tab still shows the sprint picker and Summary (it is
    not in fallback mode: no repositories). An unconfigured app reads as "Nothing selected" in
    `boardEmpty` (the Board shows Setup's welcome instead; check the web app and phone). No test
    renders `BoardView` or covers `Sources.refreshBoard`'s gate (helpers only). The spec says
    "N open issues; the filters hide all of them"; the tab says "N issues" (the count includes
    recently closed ones).
  - Create with Claude in a tab without a board: the CLAUDE.md lists only the tab account's
    repositories, but the "People on the board" list and the open sprints still come from every
    account, and a `--repo` of another account is not refused (the issue is created there, on no
    board). A tab whose account has a board still falls back to the config's first board (the
    primary's) when `--project` is left out, as before.
  - The account a ticket is created as is matched by exact case in `BoardOps.create`
    (`CreateOpts.account`) and `ticketContext`: a login spelled in another case is treated as not
    connected, so the no-board rules do not apply to it (the repository's account still decides).
    An account with no repositories and no board is not "boardless" (`boardless` needs repositories),
    so a ticket created as it without `--project` still falls back to `cfg.projects[0]`.
  - Version skew: a `master` CLI from before this change prints no `derived` parts (the tab then
    reads "Could not read" until both are updated), and one that prints only the top-level `notes`
    cannot attribute them with two accounts without a board. Say so in the release notes.
  - `master board` / `master snapshot` (`collect.py`, `board.py`, `normalize.py`): `missing` is
    recorded from the first page round only (a null on a later page is not marked);
    `missing-repos.json` is read and written without a lock; closed issues are the 50 most recently
    updated since the 14-day cut (not strictly the 50 most recently closed); only the first 5 linked
    PRs of an issue are read, so an open sixth is not seen; `derived.total` counts every open issue
    also under `--mine`; an issue that is on another account's board is taken off this
    account's `total` / `shown` only when it was among the issues read (past the 300 it still
    counts); the 300-issue cap applies before the assigned-to-me filter; the snapshot's
    repository read runs even when the login is unknown, and the snapshot drops `missing` / `unread`.
  - Linking and tickets (`boardOps.ts`, `boardFlow.ts`): `setStatus` refuses by the repository's
    account even when the issue sits on another account's board; tests missing for "linkPr still
    runs for a ticket without a board", a ticket with no card, and New ticket with a picked account
    that is not the repository's.

- **P2 · BoardFlow autoLink marks `linkTried` before the attempt.** A transient `issueInfo` failure means the session is never linked (no retry); more visible now that off-board issues link (`offBoard`). Where: `main/boardFlow.ts` autoLink. Approach: set `linkTried` only after a definitive answer (linked, or refused as not selected), keep it unset on a read failure.
- **P2 · First real use of the Board's repository view: its GraphQL cost is unproven.** `master
  repo-issues` was tested with fake runners only. On a real repository confirm: GitHub accepts the
  combined query (`projectItems` inside the repository-issues query) and what it costs (the shared
  cache's log shows the points left; the spec's 6 to 7 points per repository is an estimate, and a
  tab with more than ten repositories of one account now makes one call per ten, one after the
  other, inside one CLI run that has two minutes per ten), the chip matches the card's column on the
  board, and, if a token without the `project` scope is at hand, the view still shows its issues
  with the note "Board columns not read: …" (the refusal is recognised by an error on a
  `projectItems` path, by type `INSUFFICIENT_SCOPES`, by a message naming `projectItems` or
  `read:project`, and when gh fails with no data over one of those: none of the four shapes was seen
  live). Where: `collect.Live.repo_issues`, `collect._boards_refusal`, `board._boards_part`, spec §12.
- **P2 · Deploy the web app only after the desktop release that has the repository view.** A desktop
  from before has no `board:repos` handler: a web tab with repositories picked (a saved one counts)
  sits on "Loading issues…" for ever. Approach: in `BoardView`, when an asked repository has no part
  after some seconds, say "Update MasterDeck on your Mac to see a repository's issues".
- **P3 · The refresh after a ticket or an assign does not re-read the repository it touched.** Only
  the Board's own Refresh / Retry forces the repository read; a ticket created from a repository view
  shows up when the gh cache lets the next read through (an assign shows at once: `noteAssigned`).
  Approach: after a write, force a read of that one repository (`RepoIssues.refresh` with a list).
- **P3 · A big repository view is cut, and slow before the cut.** The state carries at most 1200
  cards and 500 KB of JSON across the repositories on screen ("api: showing the first N of the M
  issues read, to keep the view small.") and 30 repositories.
  Approach: render a column's cards on scroll, or page the read, then raise the limits.
- **P3 · Only the repository view's share of the state is size-budgeted.** The web bridge drops a
  state whose JSON passes about 1.05 MB (`browserBridge.ts` `tooBig`); `viewOf` keeps the view under
  500 KB, but the board, sessions and PR lists have no budget, so a very large board beside a full
  view can still lose the web its state (the desktop is not affected). Approach: measure the whole
  state in `Sources.build` and shrink the view's budget by what the rest takes, or say so in the web app.
- **P3 · A refusal can fall out of what MasterDeck remembers.** It keeps the 30 latest refusals
  (a repository it had no room for). A tab whose refusal was pushed out by 30 newer ones shows
  "Loading api…" for that repository until its next ask (at most 20 minutes) instead of the reason.
  Needs more than 60 distinct repositories asked for within the hour. Approach: answer `boardRepos`
  with the plan instead of fire-and-forget.
- **P3 · The repository view does not say when MasterDeck on the Mac is older than the web page**
  (see "Deploy the web app only after…" above): the same "Loading issues…" for ever.
- **P3 · A no-board account's repositories past the first ten cannot be seen by picking one.** Picking
  filters what `master board` read (the first ten). Approach: let `cleanRepos` accept a repository of
  a no-board account that its `derived` part lists as `skipped`.
- **P3 · `/babysit-ticket`'s `tt.sh link` refuses an issue no board holds**; MasterDeck links it
  (Start, Link session…). Approach: the same rule in `tt.sh` (the repository is selected in Setup).
- **P3 · The repository view is not in the phone API's snapshot** (`toRemoteSnapshot`): a protocol
  change. The web app has it.
- **P3 · An archived project item still shows as a chip** in the repository view (`projectItems`
  returns archived items). Approach: read `isArchived` and leave those out.
- **P3 · A whole-run CLI timeout discards chunks that already succeeded.** `master repo-issues`
  reads ten repositories of an account per GitHub call inside one process (30 repositories: three
  calls, up to six minutes); when the app's timeout ends the run, the repositories already read are
  lost with it, and other repository reads and Refresh wait behind it (one read at a time).
  Approach: print each chunk as a line when it is done and let `RepoIssues` apply them as they come,
  or have the app send one CLI call per ten.
- **P3 · The CLI picks a ticket session's account by repository alone.** `spawn.default_account`
  (a master proposal without an account) and `config.start_account` (the workspace `draft-assign`
  looks for the folder in) ignore the card's board: for a card of a repository no account lists, on
  another account's board, master's ASSIGN starts as the primary, and the Start dialog looks for the
  folder in the primary's workspace while the app starts the session as the board's account (#54).
  Approach: the card's board from the snapshot, and the same order as `accountForCard`.
- **P3 · The per-repository Assign list was not seen in the app or against GitHub** (suites only):
  the loading line, the error line, and `gh api repos/<o>/<r>/assignees` as a second account.
- **P3 · The PR popup was not checked at phone width.** The phone preview has no card that opens
  the PR popup, so its fit at 390 px (with the new **Start a session** button) was not seen. Approach:
  add such a card to `web/preview/fixture.ts` and look at `/?preview` at 390x844.
- **P3 · Small things seen in the isolated app (plan K, Task 8).** A card in Done whose PR is merged
  still shows the **Review PR** badge; two test files use real-looking first names as logins in
  lines from before this plan (`newTicket.test.ts`, `boardFilter.test.ts`): rename to `alice` /
  `bob-work`.
- **P3 · The final fixes of plan K were checked by the two test suites only**, not in the isolated
  app: reads of more than ten repositories, the stricter Select all rule, the reasons a picked
  repository is not read, the 5-minute ask, the size budget, the Assign popup's tooltip. Approach:
  one isolated run with `MASTERDECK_REPO_FIXTURE` and a tab that picks an unticked repository.

## Create a GitHub board: first real run (2026-10-06)

- **P2 · The first batch of issues reported "Added 0 of 26".** The first real run (one account's
  board, one repository, 26 open issues) created the project, its four columns, the repository link
  and the config entry correctly, then answered `ok` with "Added 0 of 26 issues" and 26 left. The
  same `addProjectV2ItemById` batch of 20 sent by hand a minute later was accepted whole, and the
  board's item count lagged for about half a minute (7, then 20, then 26; every item came up as
  Todo). So right after `createProjectV2` GitHub answers the first add batch with errors, or in
  part, and item counts are eventually consistent. To do: log what GitHub answered for a batch that
  is not `answered`; count the aliases that did succeed in a partial answer; retry a failed batch
  once after a pause before giving up; do not report `ok` with the board selected while nothing was
  added (the tab then shows an empty board until Try again). Not reproduced in a test yet.

## Untrusted start folder: review leftovers (2026-10-06, no issue yet)

- **P3 · Small leftovers of the trust fix.** (a) `ptyWrite` / `ptyClose` have no caller or kind
  check, so a paired browser can blind-write to or close the `claude:<folder>` helper tab by its id
  (it cannot open or read it; same as the `gh-login` tab). (b) The retry branch of `startAssign`
  rejects a proposal whose ticket has a live session without checking it is held for trust. (c) The
  "already running" closing sentence is three separate literals (CLI, `assign.ts`, `trust.ts`): share
  one. (d) A proposal started elsewhere in the meantime answers the retry with an error, not
  "started". (e) A held card can stay behind when master has a newer proposal for the same ticket.
  (f) `trust.py`: a folder spelled in another letter case than Claude Code's key reads as not
  trusted (Start waits for **Start anyway**); a `.git` that cannot be read is walked past. (g) The
  Python trust tests have no file-level guard against a real `claude` call if `spawn()` stopped
  honouring its runner. (h) The parent-folder rule mirrors a reading of Claude Code's code; confirm
  it against the real prompt once.

## Where a session starts (2026-10-05)

- **P3 · Trust on Windows** (2026-10-06; the Mac's first real run is done, #59, 2026-10-09: the
  dialog's line for a temp checkout, **Open Claude there…** showing Claude Code 2.1.295's real
  prompt in the tab, the line turning into "can work in … now" once it was accepted, and a real
  `claude --bg` starting there). Never done: Windows (how Claude Code spells a folder's key there is
  assumed: forward slashes, compared without case). If Claude Code moves or renames
  `hasTrustDialogAccepted`, the dialog says nothing (not known) and the refused start still offers
  the fix; check `trust.py` then.
- **P3 · Open Claude there… leaves an interactive Claude running in its tab** after the prompt is
  accepted (a full session in that folder, on the default model and mode, until the user exits it);
  the dialog only says "You can close that tab". Decide whether the tab should end on its own once
  the folder is trusted, or whether the tab should run `claude` with a flag that exits after the
  prompt if Claude Code ever has one.
- **P3 · A held start does not count in the Needs you badge and sends no notification** (held
  items never do). A start master spawned and Claude Code refused is only seen in the list.
  Decide whether a refused start should be its own kind.
- **P3 · Claude Code's parent walk is mirrored from a reading of its code**, not from a documented
  rule (inside a repository up to its root, outside one all the way up). If a release changes it,
  `trust.py` is the one place; a wrong False only shows the line and holds Start until Start
  anyway.
- **P3 · The web app cannot re-check trust** (`deck.trust` is the window's): its Start dialog
  shows the line from the draft and leaves Start available.

- **P3 · Choose folder… into a folder that is not the checkout, once** (#59, 2026-10-09). Done for
  real in the isolated app with the real `claude` ([OPERATIONS](OPERATIONS.md#isolated-e2e-test-recipe),
  "A real start from the Start dialog"): Start from the dialog put the session in the resolved temp
  checkout (`claude agents` agrees), `parked-sessions.json` got its record keyed by the background
  id (`claude --bg` 2.1.295 prints `backgrounded · <id> · <name>` and four hint lines; the real
  output is in `test_spawn.py`), and a link of the parked session recorded no branch while the
  same link without the record took the folder's. From a master proposal: the native picker
  (the user chose in the sheet), the line turning into "the folder you chose (a checkout of
  acme/tracker)", and Start replacing master's proposal with one that keeps its prompt and model
  (`--model haiku`), the session running in the chosen folder with its own parked record. The
  folder chosen was the checkout the sheet opened on, so a start in a folder that is no checkout
  (the "the folder you chose" line without the repository, no parked record for a workspace) is
  still only unit-tested.
- **P3 · A proposal's model is not shown by the Start dialog.** Opened from a proposal that names
  `--model haiku`, the Model select reads "Default" (the start keeps master's model through
  `startChoice`; only the picker is silent). Preselect it, or say "master picked Haiku" under it.
- **P3 · Re-linking a session that no longer owns its branch leaves the old `branches` entry**
  (`ticket-links.json`): seen when the same session was linked with and without its parked record
  (branch `""` on the second link, `acme/tracker@feat/someone-elses → #59` still mapped). A
  session's link that records `""` should drop the branch key its earlier link wrote.
- **P3 · The app tries to link a session it started to its ticket at once** ("link …: could not
  read #940" in the log for a fixture ticket), so with `MASTERDECK_BOARD_FIXTURE` a started
  session is never linked and its card never moves; fine for tests, but worth a word in the
  recipe. Decide whether a failed first link should be retried on the next poll.
- **P3 · A workspace that is itself a repository with its clones next to it.** Setup's label says
  repos live "in or next to" the workspace, and `ops.repos()` lists the siblings in that case, but
  `checkout.scan` only looks inside the workspace (it never leaves it). Such a setup gets "No
  checkout found" and starts in the workspace as before. Approach: when the workspace has a `.git`
  folder, also look at its parent's direct sub-folders.
- **P3 · "Code lives in" is set by hand.** Setup's pairs (#61) cover a tracker whose code is in one
  repository. A tracker whose issues go to several repositories still starts in the tracker's
  checkout (no pair) or always in the one paired repository. Possible next step: the issue's linked
  PRs or branches, when it has any, before the pair.
- **P3 · Nothing checks that the code repository's account can read the tracker** (#61 review).
  With a private `bob/tracker` paired to `acme/api` (alice), the session runs as alice and
  `gh issue view bob/tracker#7` fails, with any comment or board step it does itself. Documented
  in Setup and the guide; a fix would fall back to the tracker's account when the code account
  cannot read it (one read, remembered), or warn in the Start dialog.
- **P3 · A proposal made before a `codeRepos` pair existed** carries the issue's account and folder.
  The Start dialog's default is now the code account, so the start becomes a new proposal
  (`reuse` is false) while `adoptFresh` keeps the proposal's folder when it was a checkout (the
  tracker's), and the session runs as the code account in the tracker's checkout. Rare (only
  across adding a pair); a fix would let `adoptFresh` also move from the issue repository's own
  checkout when a pair now points elsewhere.
- **P3 · "The PR's repository wins" is the app's only** (#61 review). A `PRREVIEW` added through
  the CLI without `--cwd` / `--account` (`checkout.default_cwd`) looks up the issue's code
  repository and account, not the PR's: the proposal carries no PR repository. The app's PR
  popup passes both. A fix would add the PR's repository to the proposal (`--cwd-repo`).
- **P3 · The Start dialog opened from master's proposal starts with the ticket's default account**,
  not the account the proposal names (`sp.account`). Both come from the same rule now
  (`start_account` / `startAccount`), so they differ only for a proposal written by hand.
- **P3 · The scan is remembered per CLI process only** (60 s): each Start dialog and each sweep
  scans once (a stat per folder, a small file read per checkout; the folder named after the
  repository is found without a scan). If a large workspace makes that slow, keep the map in a file under `master_home()`
  and re-scan on a miss (`ponytail:` note in `checkout.py`).
- **P3 · A fork's checkout never matches.** `origin` pointing at `alice/api` (a fork) with
  `upstream` at `acme/api` is not a checkout of `acme/api` for the resolver. Approach: also read the
  `upstream` remote, or ask GitHub for the fork's parent once and remember it.
- **P3 · An SSH alias without a user** (`github-acme:acme/api.git`) is not parsed by the shared
  origin parser (`config._REMOTE_RE`, the app's `repoFromRemote`), so such a checkout is not found
  and its sessions get no account from the folder either. Fix both parsers together.
- **P3 · `collect.Live.branch_head` still looks for local branches beside the top-level workspace
  only** (`config.workspace().parent`); another account's workspace falls back to the GitHub API.
- **P3 · A browser's `assign` request still carries any `cwd`.** #62 checks the folder a browser
  chooses in the Start dialog (`chosenFolder` on `draftAssign`), but `assign` passes its own `cwd`
  on from a browser as from the window (as it always did, and the + menu's New session takes a
  typed path). Decide whether a browser's starts should all be held to `workspaceFolders()` (a
  proposal's folder, a worktree and the workspace would have to pass too).

## Start dialog (#66): leftovers (2026-10-06)

- **P3 · The app has one theme.** #66 asks for light and dark; the dialog uses the palette's
  variables only, so a light theme would carry over, but there is none to check against.
- **P3 · Create worktree is the Mac window's only.** The web app does not show the box
  (`worktreeCreate` is `blocked`). To offer it there the folder must be the one the CLI resolves
  for the ticket, never one the browser names.
- **P3 · A worktree whose start then fails stays.** The worktree is made before `master spawn`; if
  the spawn fails, **Retry** starts the held proposal in it, but closing the tab leaves the
  worktree and its branch (Janitor lists it). Starting the ticket again with the box ticked says
  the branch exists.
- **P3 · The small `Markdown` in `SummaryPanel.tsx` could move to `MarkdownView`** (`shared/markdown.ts`), as Notes (#65) did.
- **P3 · Remembered choices are per window profile** (localStorage): the web app keeps its own.
- **P3 · `skills/master/tests/test_ghcache.py`: three tests fail when run from inside a MasterDeck-started session** (seen 2026-10-06, on `main` too; cause not looked into, the session's own `GHC_*` environment is the suspect).

## Remote / web

- **P2 · Web state budget (#168 follow-ups).** Large messages now travel compressed (see
  Recently done), which moves the limit to about 4 MB of state; past that the cuts and "Too much
  to send" are back. Still worth doing: move history-like parts (`costBook`, `teamPrs`, finished
  proposals) behind their own calls, so the state stays small for the browser too (it clones
  each state it gets). A `z` that fails to inflate is taken for a state (resync): one that held a
  `ret` leaves that call waiting until the channel closes, and the inflate has no time limit. The Mac's Settings →
  Remote does not yet say a browser got a cut or no state; and the hub does not send the Mac's
  protocol, only `appVersion` (a mismatch is still found at hello). Not checked live: the
  installed app with the real web app, `wrangler tail` (the backend was not touched).

- **P1 · Drift test doesn't run in CI.** `app/src/shared/remote.drift.test.ts` skips without the
  backend checkout, and MasterDeck CI doesn't check it out (the backend repo is private). Approach:
  a CI step that checks out `amntoppo/masterdeck-backend` with a read-only deploy key / fine-grained
  token into `../masterdeck-backend` (or set `MASTERDECK_BACKEND`), or commit a hash of
  `protocol.ts` on both sides and compare that.
- **P2 · Control-character rule gaps** in `masterdeck-backend/src/protocol.ts` (then
  `sync-protocol.sh`): `inbox.act` `question` (`z.string().max(2000)`), `MenuAnswer.answers`
  record keys (`z.string().max(500)`), `itemAnswered.by` (`z.string().max(40)`), `ItemInput.body`
  and `ItemInput.ticket`. Approach: use `clean(n)` for each; additive (stricter) — check the web/app
  never sends control chars there.
- **P2 · External items: dismiss sends no callback; callbacks have no timestamp.** Where:
  backend `hub.ts` (`dismissItem`, the callback signer `sign()` / `x-masterdeck-signature`). The
  desktop already sends `itemDismissed`. Approach: deliver a `dismissed` callback; sign
  `timestamp.body` and add `x-masterdeck-timestamp` so receivers can reject replays (document a
  5-minute window).
- **P3 · Invalid backend address silently ignored.** There is no address field anymore (Settings
  → Remote has none since accounts); `remoteUrl()` in `app/src/shared/account.ts` silently falls
  back to `https://dev.masterdeck.dev` when `MASTERDECK_REMOTE_URL` is malformed. Approach: log a
  warning at startup (and show it in Settings → Remote) when the env var is set but rejected.
- **P1 · Measure the direct line across the internet (#192).** It is checked on one Mac only
  (REMOTE "The direct line"). To do, with the real Mac and a browser elsewhere: `mdLatency()`
  with `direct: true` and again with `?relay`; a phone on mobile data (many carriers give no
  direct path: confirm it stays on the relay without a stall); a browser on the Mac's own Wi-Fi;
  the laptop sleeping and waking mid-session.
- **P2 · Direct line follow-ups (#192).** No TURN on purpose (it would cost): a browser with no
  direct path stays on the relay. A connection that dies silently stalls that direction up to
  4 s (`ACK_TIMEOUT_MS`) before the relay takes over. The Mac's local addresses are shown to
  approved browsers (`WebRtcHideLocalIpsWithMdns` off, app-wide). Nothing in the app says
  whether a tab is direct (console only). A packaged app may be asked by macOS for the local
  network the first time; not seen in the isolated run.
- **P3 · Web terminal follow-ups (#192).** A pane the Mac's window shows is drawn for the
  window's width in a browser until a key is typed there (looking never resizes); a browser
  that disconnects holding a pane's size keeps it until the Mac's next key, show or resize. `mdLatency()` is a console function: no figure in the
  app. The Mac's own views still replay the raw 200 KB when they mount (the snapshot would fix
  the same faults there). WebGL is on for the web only. The bundled font's other subsets load
  when first used, so a glyph outside Latin can be drawn from the fallback font once.
- **Instant typing follow-ups** (`app/src/renderer/src/predictiveEcho.ts`):
  - P2 · Verify in a real browser by an agent (only the user's "That works" so far).
  - P3 · The first 3 chars after observe mode starts are never predicted (by design of
    `RECOVER_AFTER`); could carry a learned "echoes" flag per pane across buffer switches.
  - P3 · Backspace/arrows never predicted on the alternate screen (`allowed()`); could learn them
    like chars.
  - P3 · zsh right prompts (text right of the cursor) block Backspace/Right predictions.
  - P3 · Optional hardening in `write()`: hold output when `overlayInflight > 0 || held.length`
    (today only `overlayInflight > 0`).
- **Remote indicator follow-ups**: P3 · no React/jsdom render tests for `RemoteIndicator`
  (`Rail.tsx`; only the pure helpers are tested); P3 · browsers from old web builds show "Unknown
  device" and no connected-since (they never send `device`, `connectedAt` unknown) — goes away as
  tabs reload the new web app.

- **P3 · Phone layout follow-ups** (web, ≤760 px). Where: `src/web/web.css` (`.app.phone`),
  `BoardView`. (a) The Board is one wide row of columns that scrolls
  sideways; a one-column-at-a-time picker would read better. (b) Checked only in emulation (the dev
  preview, Chrome); try a real iPhone/Android for the soft keyboard (`visualViewport`) and safe
  areas. (c) Dialogs that are fixed-layout grids (Setup, Workflow canvas) were only made to fit, not
  redesigned.

## Older (pre-remote)

- **P3 · Board "Everyone" tab**: own issues not shown when selecting yourself as the person
  filter. Needs repro steps from the user. Where: `app/src/shared/boardFilter.ts`, `BoardView.tsx`.
- **gamerun-app PR #140 (feat/org-join-code)**: closed unmerged on purpose; the merge-conflict
  question was never answered; 4 local commits unpushed there. Other repo; ask the user.
- **Offers never answered** (ask before doing): show Claude Code's own monitors in Details.
- **Native PR watch / board / queue follow-ups** (plan H, all P3, deferred from review):
  `LinkStore` read-modify-write has no lock across instances (`main/ticketLinks.ts`); auto-link
  marks a ticket tried before linking, so a transient failure is never retried, and
  `board-link-tried.json` is never pruned (`main/boardFlow.ts`); PR watch polls inaccessible PRs
  forever and runs the heavy query every minute for CONFLICTING/UNKNOWN PRs (`main/prWatch.ts`);
  a hook killed between the alive check and reading its answer loses one `/queue` item
  (`main/deckHooks.ts`); review-gate markers in `$TMPDIR` are never cleaned; a ticket request has a
  ms race between `.taken` and `rm -f .req` on timeout (`mv .req .gone` would close it).
- **Queue item waits a turn (M2)**: when the app claims a Stop request but answers after the hook's
  7 s wait, the hook exits without a prompt; the item stays queued (not lost) and goes at the next
  turn's Stop (`main/deckHooks.ts` `pumpQueue`).
- **legacy-sids `*` expansion**: `deck/legacy-sids` starts as `*` and becomes the sessions alive at the first
  healthy session list, not those alive at the migration. If the app quits before that, sessions started in
  between lose `/queue` until they end; if `claude agents` never succeeds, `*` blocks `/queue` everywhere.
  Fix: store the migration time and keep only sessions that started before it.
- **Board link branch is often empty**: the auto-link takes the branch from the session's cwd at spawn (often
  `dev`), so `prOnBranch` rarely helps; a PR the transcript scan cannot see (opened in the browser) is not
  linked. Fix: refresh an empty link `branch` when the checkout moves to a feature branch.
- **Settings backups never pruned (M4)**: `settings.backup.*.json` in `<home>` pile up (up to 4 on
  the first launch: migration, review gate, deck hook, workflow hooks) (`main/hooks.ts` `write`).
- **Orphaned babysit-proof hook**: older machines may still have a babysit-proof `PROOF_PRE`
  PreToolUse hook in `~/.claude/settings.json` (the skill is gone; `migrateLegacyHooks` does not
  remove it). Remove by hand, or add it to `LEGACY`.
- **Cleanup** (list exact paths, delete only those): remote-probe transcript folders under
  `~/.claude/projects`; scratch dirs in `~/.claude/jobs/*/tmp`; the leftover untracked
  `skills/babysit-proof/` (only `__pycache__`, skill removed in 9329db4).

## Notes: open points (2026-10-06, issue #63; Markdown is #65)

- **P3 · No history and no export.** No earlier versions of a note, and no export (the files in
  `~/.claude/masterdeck/notes/` are plain JSON).
- **P3 · Markdown in notes (#65): open points.** (a) A task list's boxes in the preview cannot be
  ticked: change `[ ]` in the text. (b) An image in a note is a link, never drawn (nothing is fetched
  on opening a note): a picture pasted into a note is not shown. (c)
  Details and the card's hover show the plain one-line preview, not rendered Markdown (the full text
  is never in the list). (d) The preview parses the whole text on every key; fine at 50,000
  characters, not measured on a slow phone.
- **P3 · Sessions writing notes (#65): open points.** (a) Any process of the user's can write a
  request (as it can write the notes folder itself); there is no switch to turn it off. (b) A
  session cannot read a note, also not one it made, and cannot replace or delete text. Not a wall: a
  session runs as the user and can read the notes folder's files, and the 50,000-character refusal
  tells it something about a note's length. (c) Not on
  Windows (bash and the deck folder are macOS-only today). (d) A note does not say which session
  wrote it; the session can say so in its text. (e) The skill names its script by
  `~/.claude/skills/...`: with `MASTERDECK_SKILLS_DIR` elsewhere the path in SKILL.md is wrong.
- **P3 · Editor edges.** (a) If the answer to a first save is lost (the line drops after the store
  wrote it), the editor retries as a new note and makes a duplicate. (b) A note marked "Deleted
  elsewhere" with nothing unsaved is dropped when the user switches to another note. (c) The notes
  list is not retried when its first read fails (`useNotes`: the panel stays on "Loading notes…" until
  the window reloads). (d) **Delete** on a brand-new draft that was never typed in asks nothing.
  (e) "Could not open the note" is set on the status line, which is drawn only inside an open editor:
  with the list alone nothing shows it. (f) **Discard** does not look again after its read: text typed
  in that moment goes with the rest. (g) Refused text is tried once more when the user leaves; when
  that try gets no answer (the line dropped just then) it is not retried on the timer (the text stays
  in the editor). (h) ⌘K on a phone-width window can leave the sheet over a pick that stays in the
  same view. (i) **Keep mine** that gets no answer is not tried again by the timer: the conflict line
  stays and the user presses it again. (j) A disk failure that does not clear (no space, no
  permission) is retried every 5 s with only "Not saved": no reason shown, no **Discard**, and
  switching notes is held back. (k) A drag that starts on a Board card's note mark may still drag
  the card (the mark's own `dragstart` handler was only checked with a made-up event).
- **P3 · Store edges.** (a) The store reads any file in the notes folder whatever its size and follows
  symlinks (only a file that is not a note is left alone). (b) A preview is cut at 120 UTF-16 units and
  can cut an emoji in half. (c) No fsync before the rename: a power cut can leave an empty note file
  (it then loads as "not a note" and is left alone). (d) An empty or broken file with a ticket note's
  name (`t-<owner>~<name>~<number>.json`) blocks that ticket's note until the user moves it away: the
  save says so and names the file. (e) At 1000 notes with long non-Latin titles and previews (3 bytes
  a character) the answer of `notes:list` can pass the web bridge's frame (about 1.05 MB of JSON); the
  web panel then stays on "Loading notes…". (f) Search lowercases every note's text in main on each
  call (up to 50 MB of string work at 1000 full notes), and the panel searches again on every list
  change while a query is typed.
- **P3 · The Board card's note mark** keeps 20 px in every card's top row, also while it is
  invisible, so the badge beside it sits further left than before. The user's eye decides.
- **P2 · Not checked.** The native **Delete** confirmation (a native dialog blocks CDP: only the
  user can press it); the real web app over the real bridge (needs a web deploy after the desktop
  release that has Notes); a real phone (iOS zoom on focusing the editor: the CSS sets 16 px); the
  Master tab closing the phone sheet; Windows.

## Ticket note in Details (#164): open points (2026-10-18)

- **P3 · Not checked:** the Electron window (its native Delete dialog), the real web app over the
  bridge, a phone on screen (the preview's phone layout was not driven to Details), Windows.
- **P3 · Only the ticket's note is written in place.** Notes about the session, and the Details →
  Notes tab, still open the Notes panel; a session without a ticket shows no note block.
- **P3 · A draft lives in memory only** (per ticket, while the window lives): a reload of the window
  or the browser tab drops text never saved.

## Linked sessions: open points (2026-10-07, issue #67)

- **Sync now typed delivery covers idle peers only.** Without live hooks (Windows) a busy peer is
  skipped and gets nothing until the next Sync now.
- **The first poll after launch may replay old Stops.** Bounded by the 2-minute debounce and the stale
  check, but a summary can be made for a session that did nothing new.
- **A `StopFailure` counts as a Stop** for the summary on Stop.
- **`PeerPicker` swallows ⌘/Ctrl+Enter and has no IME guard**, so a dialog's Enter-to-start does not
  work with the picker focused and a composing Enter can pick a row.
- **The phone API `session.start` has no `peers`.** A session started from a phone cannot be linked at
  start; it can be linked after, from its details.

## Shared PRs: open points (2026-12-14)

- **A convention, not a guard.** Contributors are told not to touch review comments, force-push or
  open a PR; nothing stops one that does. A deck hook that refuses `gh pr create` and review
  replies in a contributor session would enforce it.
- **The work log is a plain file** each contributor appends to by hand; two pushes at once can
  interleave lines. MasterDeck could write the line itself from the session's `git push` (a
  PostToolUse hook), with the commits it pushed.
- **No phone API**: `toRemoteSnapshot` and the backend's commands have no shared PRs.
- **Not checked live**: a real main session and contributor pushing to one PR, the typed role
  message in a real session, a session's SessionStart block after a resume, the phone layout of the
  row (only the web preview at 1400 px was looked at), Windows.
- **A copy made by a resume** (another `Session.key`) leaves the shared PR with the old key; it
  could be carried as `PeerStore.carry` does.

## Automate Review: open points (2026-10-17, issue #157)

- **Not run against GitHub or a real Claude session.** The poller ran with a fake gh and fake
  panes, the script's `--auto` with a stand-in gh, the widget in the web preview. The first real
  automated review, notice and merge are the user's (turn Merge automatically on only after a few
  reviews looked right).
- **Turn detection rests on hooks.** Esc ends a turn without a Stop hook: after 15 minutes the
  screen decides (`paneReady`, `ponytail:`). If Claude Code adds an interrupt hook, use it.
- **A typed line can meet a half-typed draft** when the user typed into the panel more than 30 s
  ago and left it. Clear the input first (Ctrl-U) if that bites.
- **One query per tab.** Two tabs of one account with the switch on read GitHub twice per round.
  Group them by account and scope if rate limits show.
- **`mergeStateStatus`** must be readable without a preview header on the user's GitHub (it is on
  github.com); on GitHub Enterprise Server check it.
- **The widget's status line** is cut at 350 px; the full text is in its title.
- **A home path that needs shell quotes** (a space in it) makes the `--auto` form quoted in the
  briefing, which the settings' prefix rule (`Bash(<post> --auto:*)`) may not match: each automated
  post is then asked for. Fine for `~/.claude/masterdeck`; check if MASTERDECK_HOME moves.

## Review selected: open points (2026-10-18, issue #176)

- **Not run with a real Claude session or a real post.** The rules, the store and the post script
  (with a stand-in `gh`) are tested, and the web preview at 1400 and 390 px drove the ticks, the
  bar, the chips and the panel against the stub. The first real batch (subagents, posts, the
  skip check) is the user's.
- **A PR whose session died is not ended by itself**: after 15 minutes with no news it gets **Retry**
  (`STUCK_MS`), but the batch counts as running until then. A single review slower than that shows
  Retry too; pressing it costs a second review, never a second post.
- **A Cancel while GitHub takes the post** still lets that review land (it then shows as posted).
- **Cancel does not stop a running subagent**, only its post (the script refuses it). Sending Esc
  to the pane would stop the whole turn, also the user's own question.
- **The skip check is the session's** (the account's latest review's commit against the head); the
  script does not enforce it.
- **The ticks are not kept** across a restart or a reload (per tab, in memory).
- **The briefing changed**: a running review session reads the new CLAUDE.md only after **New
  chat** (or a restart of the app, which rewrites it when the panel opens).

## Watch any PR: open points (2026-10-18, issue #182)

- **Not run against GitHub or a real Claude session.** The watch ran with a fake gh and a fake
  review pane, the UI in the web preview. The first real eye click, the summary line in a real
  review session and a review of new commits are the user's to see.
- **The light read is heavier**: it now reads the title, head, decision, merge state and the
  head's checks for every watched PR each minute (also `prStates`). Split it if GraphQL points
  show.
- **The phone and the API** do not see watches (not in `toRemoteSnapshot`).
- **The target is not chosen by hand**: a PR with an owner always goes to it. A "send to the
  review session instead" switch per watch if wanted.
- **A watched track keeps the account it was queued with** when the tab later moves to another
  account (Automate Review's own tracks are dropped then).
- **Re-watching a PR at once after stopping it** replaces the ended watch, dropping a last line not
  yet typed into its session ("stopped from MasterDeck"). Harmless today.
- **A tab's account is taken from the caller** and only checked to be connected (as
  `autoReviewSet` does), not to be the tab's own.
- **On a phone** the eye is in the row's actions, past the table's sideways scroll, like the other
  row buttons.

## Review with Claude: open points (2026-10-17, issue #149)

- **Not run with a real Claude session or a real post.** Checked with a stand-in `claude` in the
  isolated app (folder, briefing, context following the pick, the pane's command) and the script
  with a stand-in `gh` and a `--dry-run` against a real context. The first real review and the
  first real post are the user's.
- **Tab folders are never removed** (as the ticket builder's): a closed PR tab leaves
  `pr-review/tab-<id>/` behind. Sweep folders of tabs that no longer exist if they pile up.
- **The briefing's account line** uses the tab's account with two or more accounts, else the
  primary's login; with one account the script does not check who gh is (gh's active account, as
  every other session).
- **The Board's Tickets with Claude panel on a phone** has no phone rule (`bottom: 0`), so its last
  rows may sit under the tab bar (not checked); the review panel stops above it (`web.css`). Give
  the Board's the same if so.
- **Inline comments, threads and "send to the PR's session"** are #142.

## Create with Claude settings bar: open points (2026-10-09, issue #68)

- **Not run against GitHub.** A ticket created through the bar (assignees, labels, milestone,
  sprint) was checked with fake creates only; the first real one is the user's.
- **The bar is per session in memory.** Closing the app (or the tab) loses its edits; it starts again
  from where the + was clicked. Persist it per tab if that is missed.
- **One bar for every ticket.** "Split this into tickets" in different repositories means changing the
  bar between them; per-ticket values would need the bar to hold a list.
- **Labels or a milestone the repository lacks** (from the tab's filters) are only caught by
  `gh issue create` failing; the bar does not drop them once the repository's labels load.

## Working hours: open points (2026-10-09, issue #64)

- **Several machines.** The estimate covers this Mac only. The user wants an account's time from
  every machine where the same MasterDeck account is connected: each Mac would send its activity
  spans (account, ticket, start, end) to the backend, a protocol and storage change.
- **Only sessions in the cost book** (a status line record) are counted: a session that ran without
  MasterDeck's status line is not seen.
- **No Hours on the web app or a phone** (`DECK_ACCESS` blocks both channels); open them over the
  encrypted bridge if the user wants it there.
- **Commit times are not used**; add them only if turns prove too coarse.
- **`hoursOrigins` (main/index.ts) has no test**: the pool of four, the skipped missing folder and its
  own cache were checked by reading only; move it to a module with a fake runner if it grows.
- **The ticket is the cost book's** (the session's last linked ticket): time before a session was
  linked counts for that ticket too, and a session relinked to another ticket moves all its time.

## Workflow loops: open points (2026-10-10, issue #82)

- **The turn-end plan can be handed over twice on the turn that closes a loop.** The loop hook
  hands the turn-end plan over itself on that turn ("Before you finish this turn:"), since the
  turn-end trigger, run side by side, usually still reads the loop open and skips. When the loop
  hook is quick (no check command) and closes the loop first, the trigger sees it closed and
  hands the plan over too (`ponytail:` in `flowTriggerCommand`). Upgrade: a lock, or a marker the
  loop hook leaves for that turn.
- **Two ways to loop.** The workflow Loop frame (this) and the `/md-loop` mod (#86) both run a
  check after a turn and give Claude another round, with their own state, wording and progress
  line. Decide whether to keep both, or have one drive the other (e.g. the mod's band shows a
  workflow loop's `AppState.loops`, and `/md-loop` arms a one-off Loop frame). A session running
  both at once would get two "keep going" messages.
- **Two triggers arming loops at the same moment can lose one.** Each arming reads the loop file,
  changes it and renames it in (`"$L.$$.tmp"`): the same Bash call matching two triggers that both
  hold loops can drop one arming. The app's Stop loop / Run 5 more and the hook are handled (the
  hook re-reads before its rename); the arming side needs a lock file.
- **The phone API cannot run Run 5 more / Continue / Stop loop.** The protocol's `INBOX_ACTIONS`
  lacks them (no protocol change in v1); the web app over the bridge and notifications can.
  Loop state is not in `RemoteSnapshot` either (spec S10).
- **Not in v1:** a cost limit, a fresh session per iteration, nested loops, loops in an
  "if it worked / failed" branch or side by side (the check refuses them), loops under the
  needs-you / idle / turn-end triggers.
- **Not checked:** the window's native Stop loop dialog (CDP cannot press it; the web's confirm
  was), the real web app over the bridge, a real phone, Windows, a loop driven by the installed
  app's real hooks (the live runs used `claude -p` with a temp settings file and temp home).

## Website: open points (2026-10-10, issue #89)

The site moved to [Masterdeck-Website](https://github.com/amntoppo/Masterdeck-Website); its README
lists its open points (real screenshots, Always Use HTTPS for the zone, analytics, Google Search
Console). Here only what touches this repository:

- **Agent loops (#82)** are "coming soon" on the site: update it when they ship.
- **The README's images** (issue #90) are copies of the site's drawn screens in `docs/images/`, plus
  `accounts-setup.svg` drawn the same way for the README only: replace all five with real
  screenshots (the hero, `sessions-list.svg`, could be a GIF), here and on the site together.
- **Redeploy the site after each release** so Download and the changelog show it (OPERATIONS).

## MasterDeck mod: open points (2026-10-10, issue #86)

See [MODS.md](MODS.md) for the research and the ideas list; ARCHITECTURE, "The MasterDeck mod".

- **Installed by hand on the user's machine (2026-10-10)**: `mods/` copied (`git archive`) to
  `~/.claude/masterdeck/mods`, `claude plugin marketplace add` it, `claude plugin install
  masterdeck@masterdeck --scope user` (settings.json backed up first as
  `settings.backup.<ts>.before-mod.json`). A new `claude --bg` with no flags loads it (heartbeat,
  nothing drawn without a band). Running sessions take it at `/reload-plugins` or their next start.
  An app with #93 replaces that hand copy at launch (no marker) and reads it as installed.
- **A background session runs with the daemon's environment**, not the shell that ran `claude --bg`:
  `MASTERDECK_HOME` does not reach the mod there, so an isolated test app's sessions use the real
  `~/.claude/masterdeck/deck`. Give the mod the deck folder another way (a `userConfig` option the
  install sets, or a pointer file under `~/.claude`) before isolated E2E tests use it.
- **The real app writes the band files** (checked on the installed build: one per live session
  with a ticket, PR or link). The mod's band was seen only against a stand-in deck folder; seeing it
  in a real ticket session after `/reload-plugins` is the user's check.
- **Instant typing with a band above the prompt** (`predictiveEcho`) not checked in MasterDeck's pane.
- **`/md-note` needs `mv` and `rm`** (`$.process.run`): macOS and Linux only; Windows needs
  `cmd /c move` or a rename in `$.fs`.
- **A mod switched off while it runs stays until the session starts again**: Claude Code's
  `/reload-plugins` does not judge a running, unchanged module again. A "Restart to apply" in the Mods
  tab (stop and resume with no flags, when idle) would close the gap.
- **Order matters**: the mod judges only what loads after it. `prependPlugins` in user settings is
  honoured only without managed settings and outside Team/Enterprise sign-in; elsewhere an admin
  must list it (or the mods load before it and show "Not loaded in this session"). Set by hand on
  the user's machine (2026-10-10, settings backed up as `settings.backup.<ts>.before-prepend.json`):
  checked in a throwaway session, the installed mod loaded before a `--plugin-dir` mod and refused
  it. MasterDeck's install adds it now (#93) and says where it is ignored.
- **Mods install (#93): open points.** Checked with the real `claude` 2.1.296 against a temp
  `CLAUDE_CONFIG_DIR` in the isolated app (Install, Remove, the backups) and the packaged build's
  `Resources/mods`; not checked: the Needs-you reload item with real sessions (the isolated app
  listed none), an app update over an installed copy on the user's machine, Windows (`--json` lines
  and paths), a managed settings file or a Team plan for real (`prependNote` is unit-tested only).
  A session whose Claude Code is older than 2.1.287 never sends a heartbeat, so after an install it
  stays in the reload item until dismissed. The swap of `<home>/mods` leaves a moment with no folder
  (`ponytail:` in `syncModsFolder`). The isolated app installs mods only with `CLAUDE_CONFIG_DIR` set.
- **The agent loop lives in the session** (`masterdeck-loop`): MasterDeck's window does not show it
  yet, and #82's workflow canvas cannot start one. Next: the loop writes `deck/loops/<sid>.json`
  (round, max, status), Session details shows it, and a workflow step starts `/md-loop` with its
  check and goal.
- **`/md-board` is read only** and lists 30 cards a column; moving a card from it is a later step
  (through BoardFlow, never from the mod).
- **`/md-board` shows the app's one selected sprint** (`state.board` is read for it): another
  account's board with no cards in that sprint shows empty columns (seen 2026-10-10 on a second
  account). A board file per account and its own current sprint needs a read per account.
- **Switching a refused mod back on adds a `/reload-plugins` row** to the transcript (the engine's).
- **Two copies of the band's shape** (`shared/modBand.ts`, `mods/shared/deck.ts`);
  a change bumps `v` in both.
- **Next ideas** (MODS.md): ticket context through `prompt.context`; the agent-loop driver for #82;
  `/queue`, typing and AskUserQuestion through the mod; the deck hook's guards in the mod (Windows).

## Meetings (#102): open points (2026-10-10)

Spec in the backend repo (`docs/superpowers/specs/2026-10-10-meetings-design.md`); ARCHITECTURE and
OPERATIONS, "Meetings: …".

- **A real capture is the user's, on the packaged app.** Never run by a test or an agent: the
  microphone prompt, the System Audio Recording prompt (14.2+; Screen Recording on 13 to 14.1),
  `setDisplayMediaRequestHandler`'s `request.frame` with `audio: 'loopback'`, the PCM worklet
  loading from `file://` in the packaged capture window, and `getDisplayMedia` run through
  `executeJavaScript` with a user gesture. Only unit tests and the fixture cover them.
- **Permissions after every update.** The ad-hoc signature changes with each build, so macOS may
  ask again, or show "granted" while capture is silent (the Record probe says so). A Developer ID
  signature fixes it (as it would the keychain prompt under Shipping / ops); a stable self-signed
  identity would help local builds.
- **The offer knows Zoom and Webex only**, and their process names (`CptHost` / `aomhost`,
  `Meeting Center`) are unverified on a real call. Teams, Slack huddles and Google Meet are not
  detected; the upgrade is Core Audio's "microphone in use by another process"
  (`kAudioDevicePropertyDeviceIsRunningSomewhere`) through a small Swift helper.
- **Speakers are You and Others only**: no diarization of the others.
- **Seeking in long recordings**: `audio.webm` is written as MediaRecorder writes it (no duration,
  no cues); seeking in a long meeting is unmeasured. A remux at Stop (or cues) would fix it.
- **No React tests for `MeetingsView`**: its logic is in `shared/meetingsPage.ts` (tested); the
  view itself was checked only in the isolated app with the fixture.
- **`.tmp` leftovers in the meetings folders** (an atomic write cut short) are left alone, not
  removed.
- **Delete audio after keeps running after Turn off meetings** (intended: it only removes the
  stored audio the user asked to age out).
- **A quit while `claude -p` matches** kills it now (the runner's AbortSignal); the meeting is
  matched again at the next start (with the consent, `background()` loads the queue). Not seen on a
  real quit.
- **Windows CI skips the bash and symlink tests** of Meetings (`claudeOnce`, `whisper`, the audio
  links in `meetingMedia` / `meetingsPage`), as the repo's other bash tests: Meetings is macOS only.
- **Match quality is unmeasured**: no real meeting has gone through `claude -p` yet; precision of
  the notes, the part size (about 100 000 characters) and the candidate cap (200) are guesses.

### The mic follows the meeting app's mute (Plan M): open points (2026-10-12)

Plan M in the backend repo (`docs/superpowers/plans/2026-10-12-plan-m-meetings-mute.md`);
ARCHITECTURE "Meetings: …" (MuteWatch, md-mute).

- **The apps' real labels are unverified.** md-mute's rules for Zoom, Teams, Webex and Google Meet
  (in a browser) were written from documentation, not read from a real call; the first real check
  is the user's, on the installed app, with Settings → Meetings → **Check mute reading** (muted and
  unmuted). Google Meet in Chrome is the reported failure (a 4-hour recording never gated, so
  md-mute never read `muted`); the cause is unknown until the Check or a new recording's **Mic
  log** says which: no control (role or label), cut (budget), not trusted (the grant not reaching
  the helper), or the call in a background tab. Its rule now searches from the page's `AXWebArea`
  with a larger budget, reads `AXCheckBox` / `AXToggleButton` too and retries once after
  `AXManualAccessibility`, verified only against nothing running (no Chrome was read here).
- **A browser's background tab is invisible**: Chrome exposes the front tab of each window only,
  so a Meet tab behind another reads `no-control` and the mic records.
- **Meet's host is read from `AXURL`**: a browser that gives its web area no `AXURL` (unseen so
  far) would never be searched for Meet. Unverified on a real Chrome / Safari, like the rest.
- **Localized meeting apps read unknown**: the rules match English labels (ASCII prefixes), so a
  Zoom in another language keeps the mic (recorded), as unknown always does.
- **Whether the Accessibility grant to MasterDeck reaches md-mute** (TCC's responsible process for a
  helper the app spawns) is unverified; if not, the popout says "Allow Accessibility" for ever.
  The Check now shows it ("macOS gave Accessibility to MasterDeck but not to its helper", with the
  fix: remove MasterDeck from Accessibility and allow it again).
- **Allow again after each update**: the ad-hoc signature changes with every build, so macOS drops
  the Accessibility grant (as the other permissions); a Developer ID signature fixes it.
- **A dead md-mute is restarted every 5 s, at most 3 times per recording**, with no backoff and
  no notice when it gives up: the mic is recorded meanwhile ("The mute reader stopped; trying
  again.", after about 3 s if it was muted), and the line keeps saying so after the last try.
- **Partly gated chunks can still give whisper filler**: a chunk that is all zeros skips whisper,
  but one muted for most of its 30 seconds is transcribed and may get a made-up line.
- **The popout's mic line and switch were not seen on screen** (they show only while recording,
  which no test or agent may start): typecheck and `micLine`'s tests only.

## Costs time filter: open points (2026-10-10, issue #88)

- **Part hours are an even spread.** Costs are kept per clock hour, so Last 1/5/12 hours and a
  custom range with minutes take a share of the hours they cut by time. Exact would need samples
  finer than an hour in the cost book (it travels in `AppState`, so mind the bridge's size).
- **A session first seen today** (MasterDeck closed while it worked) puts all it spent so far today
  in the hour it was first seen; its transcript's tokens could spread it if they were priced.
- **Hours older than 35 days are folded into days**: a custom range with times further back is
  spread over the day.
- **Not checked on Windows.** The installed app was only checked to start; the view itself was
  checked in the web preview with fixture data (desktop and 390 px). The real `costs.json` is not
  converted: new records are hourly, older days stay days.

## Built-in workflows: open points (2026-10-12, issue #104)

- **A loop is armed when its trigger fires, not when the session reaches it** (found in the live
  runs). Steps ahead of a loop (Superpowers' brainstorm and plan, Ticket to PR's "ask first if
  unclear") run while it is open: each stop to ask the user a question is blocked with "Not done
  yet" and counted as a round. The built-ins work around it (no stall limit on those two, more
  rounds), but the fix is in the mechanism (#82): arm such a loop when the session reaches it
  (a marker it runs or prints), or do not block a stop that ends with a question to the user.
- **The stall limit counts turns spent waiting on a background subagent** (no change in the tree).
  The built-ins' review steps say to run the reviewer in the foreground; the loop hook could skip
  such rounds.
- **More built-ins.** Candidates: a second-opinion review, a refactor, a security audit, release
  notes, issue triage. Each needs a flow, a description, a when-to-use line and the checks in
  `builtinWorkflows.test.ts`.
- **Use as Default.** A built-in can be picked per session (Start dialog, Details) but not made the
  Default in one click; today the user copies its blocks into the Default by hand.
- **A per-project test command for loop checks.** The loops ask the agent for evidence (and TDD /
  CI doctor have their own checks); a project's own test command (from Setup or the repository)
  would let every built-in's loop run the suite as its check.
- **The builder does not know the built-ins.** Build with Claude gets the open workflow and the
  format, not the built-ins as examples to start from or compare with.
- **The Template bar sorts by file name**, so the built-ins show in `md-*` order (Bug fix, CI
  doctor, Superpowers, TDD, Ticket to PR), not the spec's order (Superpowers first).

## BTW (Tools tab): open points (2026-10-12, issue #106)

- **Cost.** A question from the tab is a forked `claude -p` that reads the session's whole context
  without the session's prompt cache (its tool list differs), so it costs more than `/btw` in a long
  session. Measure it on a big session; a cheaper path needs a side-question API in Claude Code.
- **Terminal answers are what fit on the screen.** Claude Code writes no `/btw` answer to disk; the
  answer is read off `claude logs` while the box is open (a long one is marked partial), and only
  for background sessions. An interactive session (a plain `claude` in a MasterDeck pane) could be
  read from its PTY buffer instead.
- **The screen parser follows Claude Code 2.1.296's box** (`/btw <q>`, answer, `c to copy · … Esc to
  close`). A new layout makes terminal answers show as "could not read"; the question still shows.
- **Not checked:** the real web app over the bridge, a phone, Windows (no `claude logs` capture
  tested there), a session whose transcript is very large, a resumed session's earlier id.
- Tools holds Queue and BTW; anything else per session that is not a detail (a scratchpad, the loop's log) can go there as a sub-tab.

## Themes: open points (2026-10-12, issue #105)

- More themes on the token set: dimmed, high contrast, and themes read from a user file (THEMES.md
  "Adding a theme").
- The light terminal relies on xterm's `minimumContrastRatio` for programs that assume a dark
  background (Claude Code's default theme). A program that paints its own background (full-screen
  TUIs) still shows its dark colours. Claude Code's `/theme` is the user's fix; MasterDeck could
  offer to keep terminals dark in the light theme if that turns out to be common.
- The web app's choice is per browser and does not follow the Mac's. Revisit if users ask for
  one setting everywhere.
- The color-literal lint skips digit-only hex in TSX (`#123` reads as an issue number in UI
  text), so a colour written as `'#111'` in a component would slip through.
- Windows: the native theme and the window background were not checked on Windows.

## Product ideas (from the user, 2026-10-03)

## Session details → GitHub (#103): open points

- **P3 · Events across restarts.** A monitor's and a PR watch's events are kept in memory only
  (the last 50); after a restart the list starts empty while the count goes on. Save the rings
  beside `watches.json` / `pr-watch.json` if that turns out to matter.
- **P3 · Not checked against GitHub.** `pr:detail` was checked with a fixture answer and the web
  preview only: the first real read (GraphQL cost, a PR with 100+ checks, StatusContext links) is
  the user's.
- **P3 · Sub-issues are read once per opening** of the Ticket row (cached 5 min in ghc); they do not
  refresh while the row stays open. An open sub-issue's description (#112) is as old as that read.
- **P3 · A sub-issue's description is cut at 10 000 characters** in the read (#112), and when the
  whole answer is over 900 000 bytes the longest descriptions are dropped (`fitSubIssues`), so the
  web bridge never refuses it; a cut one says so and links to GitHub. Read the full body on expand
  (`issue:body`) if the cut turns out to bite.

## Session processes (#115): open points (2026-10-12)

- **P2 · Leftovers of a shell MasterDeck never saw.** What `cmd &` / `nohup cmd &` leaves behind
  is found by its shell's process group, which `SessionProcs` remembers only for shells it listed
  (Details open while the shell ran). A cheap `ps` per minute for every live session would catch
  them all.
- **P3 · Exit codes of foreground calls** are not shown (they drop off at once; the result is in
  the conversation). A process that was never a background command (a detached one) has no code.
- **P3 · Windows.** Not supported (`supported: false`): needs a process table and sockets per pid
  (`Get-CimInstance Win32_Process`, `Get-NetTCPConnection -State Listen`).
- **P3 · Not checked:** a real Claude Code session's background command in the installed app (the
  isolated app ran against a stand-in session whose shells mimic Claude Code's; the parsers were
  checked against this machine's real `ps` / `lsof` and a live session's tree), the web app over the
  bridge, a phone, Linux.

## Terminal links (#119): open points (2026-10-13)

- **P3 · OSC 8 links underline on hover without the modifier.** xterm's own OSC link provider
  sets their decorations and offers no way to change them; a click still needs ⌘ / Ctrl.
- **P3 · A localhost link in the web app** opens the browser's own machine, not the Mac's (as
  `openPort` is refused there). A tunnel through the bridge would be its own feature.
- **P3 · Not checked:** Windows (Ctrl-click), a real phone (no modifier key, so no link there).

## Session tabs, files and diffs (#113): open points

- **P3 · File tabs reload on a state change, not live.** Diff tabs and Details → Diff pull every
  3 s; a file tab reads again when it shows, when the session's turn ends, and on Reload. Pull it
  too (on mtime) if files edited mid-turn need to show at once.
- **P3 · No highlighting in diffs.** Diff lines are plain text with red/green rows; highlighting
  each line by language would need context across lines (a multi-line comment).
- **P3 · ⌘-click on Windows and through a linked folder.** `findPaths` / `relativeTo` know `/`
  paths only, so nothing is linked on Windows; a session whose `cwd` is a link (`/tmp` vs
  `/private/tmp`) does not match an absolute path Claude printed with the real folder.
- **P3 · Not checked:** a real Claude session's paths in the installed app, the web app over the
  real bridge, a real phone, Windows (paths with `\`: `insideRoot` refuses them), a very large repo
  (50,000-path list, `git status` time).

## Master starts sessions on demand (#126): open points (2026-10-16)

- **Not checked live.** `master start` was run against fixtures and with a stand-in `claude` only:
  a real `claude --bg --worktree <name>` start, the app assigning a real ticket after the link, and
  a chat from the MasterBar app are still to be seen.
- **The assignee waits for the link.** MasterDeck assigns the user when it links the session
  (BoardFlow, every 30 s, and only when the session's workflow keeps the `ticket` built-in). With
  MasterDeck closed, or the built-in left out, the ticket is not assigned; master never writes to
  GitHub itself.
- **Board filters read the current sprint by default.** `--sprint any` reads the whole board;
  a boardless account's issues ignore `--sprint`. A filter over a big board reads every page
  (`project_items`, 20 pages at most).
- **Board-less column filters see no PRs.** For an account with no board, `master start --column`
  matches `board.derived_status` without the PR facts (`_pr_facts` is not read), so every open issue
  is Todo: `--column "In Dev"` / `"PR Raised"` never match there.
- **Editing a master start in the Start dialog** (Needs you → Start…) makes a new proposal through
  `master add`, which drops `assignMe` and `worktree` (the dialog has its own Assign to me and
  Create worktree).
- **`Sources.readLedger`'s extra `claude agents` read** has no in-flight guard: an older answer can
  land after a newer one (the next 3 s poll corrects it).
- **A START session has no ticket.** It is matched to its proposal by name for reports; if the user
  later links it to a ticket, the proposal stays issue 0.

## Rail icon order (#170): open points (2026-10-18)

- **P3 · Windows not checked.** The drag uses pointer capture on icons that are `no-drag`; check
  that a drag over the rail's `rail-drag` strip never moves the window there.
- **P3 · The others do not slide apart:** a drop line marks the landing place and the dragged icon
  follows the pointer. Upgrade path: shift the icons between the start and the target by the
  dragged icon's height (FLIP) if the line proves unclear.
- **P3 · The web app shares the Mac's order.** A browser that wants its own (like the theme) would
  keep it in localStorage, as `useWebThemePref` does.

## OTA on every merge (#166): open points (2026-10-18)

- **P1 · The first real run.** Nothing of `ota-main.yml` ran on GitHub yet: the first app merge
  after this PR is its first run (and, if no tag came before it, the first real upload to R2). Look
  at: the commit status on the merge commit, the tag's release commit, the GitHub release's text,
  Settings → Updates on an installed 0.9.x (installs before #122's updater need one manual update).
- **P2 · Branch protection.** Moved to "CI/CD (#178)" below: the command is in OPERATIONS
  § Protecting main, for the owner to run.
- **P3 · The non-app file list is fixed** (`isAppFile` in `app/scripts/auto-release.mjs`): a new
  docs or tooling folder releases once until it is added there (and to `IGNORED_PATHS` /
  `paths-ignore`).
- **P3 · A tag protection rule** or ruleset on `v*` would refuse the workflow's `GITHUB_TOKEN`
  push; none is set today.

## In-app updates (#122): open points (2026-10-16)

- **P1 · The first real release.** The service is live (2026-10-16: R2 bucket `masterdeck-releases`,
  migration 0006 remote, `RELEASE_ADMIN_TOKEN` on the Worker and in GitHub, `RELEASE_SIGNING_KEY` in
  GitHub, the backend deployed from branch `122-update-service`, version 004ba60c; the check
  answers 204, admin routes 401 without the token and an empty list with it, `/v1/*` still 401).
  The first tagged release (with this PR merged) is the workflows' first real run and the first
  real upload to R2 (90 MB parts). Installs before it (0.9.0 and older) have no updater: they need
  one more manual update.
- **P1 · Not checked for real.** End to end ran locally (OPERATIONS "Testing in-app updates":
  0.9.0 → 0.9.1 / 0.9.2 in place, a broken 0.9.3 rolled back), but before the final review's
  fixes, and never against real Cloudflare. Still to run: the real `osascript` password prompt
  (the root command's quoting was checked only through a `/bin/sh` stand-in, as the same user),
  and Windows (`NsisUpdater` against the
  versioned feed `/v1/updates/feed/<channel>/<id>/<version>/latest.yml`, deployed 2026-10-16).
- **P2 · The backup stays after an admin install.** With the password path the helper does not
  remove `.MasterDeck.app.previous` (a second prompt); the next update's swap removes it.
- **P3 · Only `unhealthy` skips a version.** A refused password, a swap that failed or an old app
  that did not quit in time show an error and offer the update again (not skipped).
- **P2 · Install on quit has no automatic rollback.** The helper keeps `.MasterDeck.app.previous`
  and the new app removes it once healthy (`removeMacBackup`), but nothing watches that launch: a
  new version that never comes up leaves the user on it, with the backup beside it to put back by
  hand. Upgrade path: a launch agent (or the next helper) that rolls back when no health marker
  appears after the next open.
- **P3 · A reopen just after the still-running check.** The helper checks that nothing runs from
  the bundle right before the swap; an app opened in the second between that check and the
  renames still runs from the moved bundle (the next quit's install would then find it fine).
- **P3 · The update-test build flag.** `MASTERDECK_UPDATE_TEST_BUILD=1` must never be set for a
  release build (release.yml does not set it); nothing checks that a published build was made
  without it.
- **P3 · Mandatory updates follow the auto-download setting**; the spec leaves open whether a
  required update should download even with it off.

## Held messages (#123): open points (2026-10-16)

- Commands MasterDeck sends (`/compact`, `/reload-plugins`) still take the guarded typing path; the
  core mod could run them with `$.command.run`.
- The prompt box is read off the screen (`promptDraft`): a Claude Code redesign of the box would
  make every typed message wait ("can't read its prompt", Send now) where the mod is not running.
- With `queue-off` (the queue skill's own hooks) or a legacy session, the Stop hook does not hand
  held messages over; they go once the prompt is empty.
- Not checked: Windows, the installed app with real sessions and the real web app over the bridge.

## Admin dashboard (#127): open points (2026-10-16)

- Nothing is deployed: the backend (migration 0007, `/admin/*`), then the dashboard (its own repo,
  `npm run deploy`) wait for the user's word (backend OPERATIONS § Admin dashboard). Then: sign in at
  admin.masterdeck.dev as the admin, and as a non-admin ("Not authorised").
- The desktop's `platform` / `osVersion` reach the dashboard only from the next release; older Macs show Unknown.
- Our own download counts (#122 update feed, #89 site) are not written yet (`download_counts.source`).

## Schedules (#140): open points (2026-10-17)

- Runs need MasterDeck open (no launchd / Task Scheduler job); a missed run is caught up later.
- A zone whose DST change skips midnight itself (rare) loses that day's 00:xx slots (`nextSlot`).
- **Decide**: a web tab may give a schedule any existing folder on the Mac, as New Claude session
  (`startClaude`) already allows; the Start dialog's `chosenFolder` is stricter (workspace
  repositories only). A schedule makes that a recurring start, so consider `chosenFolder` for both.
- A workflow's `session-start` steps may be missed on a run's first start: the session's copy is made
  when the poll first lists it (`WorkflowStore.snapshot`), as for New Claude session. The built-in
  workflows do their work from `linked` on, so with no ticket they mostly add their turn-end and PR
  steps.
- No per-run worktree option; no schedule from a board filter; the cost limit relies on the status
  line (a run without one is never stopped for cost).
- Not checked: a real `claude --bg` run (the isolated check used a stand-in `claude`), the real
  web app over the bridge, a phone, Windows, a real wake from sleep (the resume path is the same
  tick as a restart, which was checked).

## Clone a session: open points (2026-10-17, issue #136)

- A clone of a session whose last turn ran in plan mode carries the plan turn's model (Claude Code
  records the model it switched to for planning as `requestedModel`). Carrying the session's
  configured model would need a source Claude Code does not write today.
- A session that runs as gh's active account (`ghActive`, woken without `--settings`) is cloned as
  its folder's account with two or more accounts, not as gh's active one.
- The first message goes as `claude`'s positional prompt, so a browser's text follows the
  `noEscape` rule (no leading `/` or `!`, no newlines). The window may send anything but a leading
  `-`.
- Not checked: Windows, a real phone, a clone of an interactive session running in another
  terminal (Claude Code forks the transcript on disk; the original is not touched).

## Tabs in the session list (#146): open points (2026-10-17)

- Not checked: the drag with a real mouse in the Electron window (the drops were driven with
  synthetic drag events in the web preview), the light theme on screen, Windows, a real phone
  (Move to tab is the only way there: touch has no drag).
- A copy's carry was unit-tested only (no resume that makes a copy was run).
- The bar is not sticky: dragging a session from far down the list relies on the column scrolling
  up under the pointer. Make it stick with the Filters line if that turns out awkward.
- No keyboard way to reorder tabs other than the menu's Move left / right; no ⌘1… shortcuts.

## A new session goes into the selected tab (#171): open points (2026-10-18)

- Not covered: **Resume a past session…**, **New terminal** (a shell), a PR review started from the
  PR popup, master's spawns and schedules: they land in All as before.
- The pending target is kept in memory: quitting MasterDeck before the session is listed leaves it
  in All. It is matched by name; a session of the same name started elsewhere in that window would
  be taken (the live ones already listed are skipped).
- Not checked: the real web app over the bridge (same requests; the preview showed both dialogs),
  a real `claude --bg`, a held start retried later (the retry sends the tab again), Windows.

## Notifications: open points (2026-10-17, issue #135)

- **P3 · Notices never clear themselves.** A "Session finished" notice stays until Done or three
  days, even once the session works again. `main/notices.ts` could drop a session's notices when it
  goes back to working.
- **P3 · Not checked live:** a real macOS notification for each type in the installed app (the
  isolated app ran Send test and the settings round trip only), Windows, the web app over the
  bridge, a monitor event and an update offer reaching the dispatcher.
- **Later:** the mobile push channel (#134) is one sender in `index.ts` and `available: true` in
  `CHANNELS`; email or Slack the same way.

## PR watch, same account (#158): open points (2026-10-17)

- **P3 · Own replies after a resume and a restart.** The session's own posts are matched against
  the transcripts MasterDeck read for its `Session.key` this launch (plus `own` keys saved in
  `pr-watch.json`). A reply posted in an earlier transcript (before a resume) that MasterDeck never
  read, on a thread whose last comment it is, can be sent back to the session once.
- **P3 · A tool call that quotes a reviewer** (the session writes the reviewer's words into a file
  or command) makes that review look like the session's own and holds it back.
- **P3 · A filled-in body is a loose pattern.** `--body "Fixed in $(git rev-parse HEAD)."` takes
  any comment by the session's account that starts "Fixed in" and ends with "." for its own.
- **P3 · "Failed to fetch" not reproduced.** The string is not MasterDeck's (only the web app's
  sign-in uses `fetch`); the read of PR #147 succeeded when checked. Read failures now show in
  Details, so the next one can be seen with its message.
- **Not checked:** a live PR with a same-account review reaching a session in the installed app.

## PR watch, resolving threads (#177): open points (2026-10-18)

- **P2 · A live run.** Checked by the suites only: a real session following the new rule (replying
  and resolving with the given commands, "Waiting on the owner:" on one it leaves open), the
  reminder reaching it, and the Needs you card and Details list in the installed app.
- **P3 · "Left open" is any reply.** A thread the session replied to without resolving counts as
  waiting on the user, whatever the reply says (no marker is parsed): a session that replies and
  forgets to resolve puts it in Needs you instead of getting a reminder.
- **P3 · The turn is guessed from the session's state.** A delivery's follow-up is due once the
  session was seen at work and its turn is over again (as `canDeliver`), or after 10 minutes; a
  turn shorter than the state poll is seen only by the 10-minute fallback.
- **P3 · Outdated threads and unread transcripts.** On an outdated thread a later comment by the
  watch's account counts as the session's reply without the transcript check, and so does one by
  that account when the transcript cannot be read: the user's own later comment there shows in
  Needs you as "the session replied and left it open". (The comment the thread was delivered for
  never counts as a reply.)
- **P3 · Comments and reviews are not followed.** Top-level PR comments and review bodies cannot be
  resolved; the session is told to reply to each, but the check does not look for those replies.

## Setup with Claude (#156): open points (2026-10-17)

- **P2 · A real run.** Checked with a stand-in `claude` and a fake `gh` only: a real Claude session
  following the briefing (its questions, tool installs, the 300 s `discover` timeout, writing
  `review.json`), a real `gh auth login` opened from the chat, and a mods install from Save are the
  user's first runs.
- **P2 · Windows.** The helper is a bash script; Claude Code runs its Bash tool in Git Bash, which
  takes the forward-slash folder path. Not run on Windows. `ponytail:` a PowerShell twin of
  `md-setup.sh` if Claude Code without Git Bash becomes common.
- **P3 · The rest of the wizard.** Claude leaves "Issues whose code is in another repository" and
  each board's status mapping as detected, and never touches the Account step; the user changes them
  in the wizard. Add them to the draft if users ask Claude for them.
- **P3 · Save does not tell the session.** After Save MasterDeck closes the session; a failed save
  shows on the card only, and the user tells Claude. An answer file the session could read would let
  it react by itself.

## Dashboard (#183): open points (2026-10-18)

- No merge action: **Merge…** on a ready PR opens the PR popup (the web app: GitHub). Adding one
  means a GitHub write from MasterDeck, with its own confirmation.
- No Claude plan or rate-limit usage in Usage and cost: there is no source for it. Only what
  MasterDeck sees (a turn that ended on a rate limit, GitHub paused, tickets over budget).
- #176's parallel reviews: add their rows to Now → Watching when it lands.
- A live process list (Now, Health's strays) waits for #160's shared scheduler; until then
  `procs:all` is read on open, on Refresh and when the sessions at work change, at most once a minute.
- Strays without a port are not seen (`findStrays` starts from the listening sockets); finding
  them means a full process table walk per read. A session started in `~` finds no strays at all
  (`strayFolders`).
- The layout, dismissals and Timeline filters are per device (localStorage); nothing syncs them
  between the Mac and browsers.
- The activity log has no backfill: history starts when this version first runs. The "starts
  recording on" date is when this device first showed the Dashboard (`md.dashboard.since`); asking
  main for its first event would be exact.
- A first `git push -u` of a new branch is not recorded (no upstream, so `ahead` is 0), nor pushes
  from sessions whose git is not read (not on screen); a `git reset` to the upstream reads as a push.
- Customise's drop targets are the other cards' boxes measured when the drag starts (a scroll
  during the drag is followed, a layout change during it is not).
- **Review** on a review request opens the PR popup (where **Review with Claude** is) rather than
  starting Review with Claude directly.

## CI/CD (#178): open points (2026-10-18)

- **P1 · Branch protection on `main`** (the owner, once, after the merge): OPERATIONS § Protecting
  main. Until then a PR can still be merged with a red **CI**.
- **P1 · The first real runs.** `build.yml` through a release, the native-helpers cache (the first
  release builds whisper-cli and md-mute once and saves them), `release-smoke.mjs` against a real
  publish, the announce comment and a web deploy have not run on GitHub yet. Look at the first app
  merge's Auto release run.
- **P2 · Optional secrets** (each part says in a notice while it is missing): `BOARD_TOKEN` + the
  variable `BOARD_PROJECT` (`amntoppo/1`) for tickets to Done, `BACKEND_DEPLOY_KEY` for the drift
  test (#5). `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` for the web deploy are set
  (2026-12-26; a run by hand on `main` deployed and passed its smoke check).
- **P2 · The backend's side** (#4, #137): deploy `masterdeck-backend` (Worker + D1 migrations) on
  merge to `master` once its Cloudflare token works, and its own drift check (#5).
- **P3 · A Needs you item for a failed release.** CI can only comment and set a status today: the
  backend has no route for a CI job to raise an inbox item on the owner's Mac.
- **P3 · `OTA_MAIN_CHANNEL` is `beta`** in the repository's variables (2026-10-18), so merges go to
  the beta channel; the default (unset) is stable at 100 %. Remove it when merges should reach
  everyone.
- **P3 · Lists to keep in step.** `ci-changes.mjs` (docs-only and packaging files) and
  `web-deploy.yml`'s `paths` are fixed lists: a new folder of either kind needs adding there.

## Recently done

- **Always allow worktree** (#232): a toggle in Settings → Sessions; the deck hook answers
  `EnterWorktree`'s permission prompt. Not on Windows (no deck hook there).
  (branch `worktree-232-always-allow-worktree`)

- **A timing race in the bridge's direct-connection test**: after the connection closed, the test
  gave the batched pty frame a fixed 30 ms, and on Windows (coarse timers, async sealing) it could
  land later, failing the release of #212 and #213. It now waits for the frames themselves
  (`vi.waitFor`). (branch `fix/bridge-test-windows`)

- **Windows paths and a slow release test**: `relativeTo` (`shared/filePath.ts`) knows Windows folders
  (the rewind dialog's own paths were fixed in #208); the bridge's "one notice" test, which waits
  about 5 s by itself, has a longer limit. (branch `fix/windows-release-tests`)

- **"Too much to send" on a Mac with a lot on it**: a 2.8 MB state (a large board, a long cost
  history, many proposals) was still 1.33 MB after every cut of #168, over the frame. Large bridge
  messages are now compressed for a browser that can read them (`shared/zmsg.ts`, `caps` / `z`),
  and such a browser's state budget is 4 MB (REMOTE "Large messages travel compressed"). Branch
  `fix-web-state-too-large`.

- **Visualize, quieter (2026-12-24)**: one view menu (Steps, the default plain list; Timeline,
  Flow, Files) instead of tabs and a chart always on screen; figures cut to the key few (the rest
  under More); details open only for a picked step; Filter and Replay as icons; no banded bar or
  stacked borders. (branch `worktree-visualize-minimal`)

- **Visualize, design polish (#198, 2026-12-24)**: a top line for what the session does now, figures
  in one line, the steps as a list under the timeline, Flow and Files on the same rows, four colour
  families, icons per kind, a compact layout for narrow panes, loading / empty / error states,
  keyboard, contrast checked in both themes, reduce motion.

- **Visualize's GitHub bar (#197)**: the session's ticket, its PR and what the PR waits for on one
  line, details in place, messages to the session shown before they go, Link a ticket, and the PR's
  moments on the Timeline. (branch `worktree-MasterDeck-Terminal-197-visualize-github-card`)

- **Review selected (#176)**: tick several PRs in the Pull requests view and **Review selected**;
  the tab's review session reviews them in parallel (a subagent per PR) and posts a comment review
  on each, through the post script's `--batch` form, which takes only the PRs of main's batch
  file, once each; per-PR status on the rows and in the panel, Retry, Cancel batch and a summary.
  Fixes the "only the last PR clicked was reviewed" bug. (branch
  `worktree-MasterDeck-Terminal-176-batch-review`)
- **PR watch: sessions resolve the review threads they handled (#177)**: the message gives each
  thread's id, file:line and link, the reply and resolve commands and the account to post as, and
  the rule (fixed or no change needed: reply and resolve; needs the user: reply "Waiting on the
  owner:" and leave open). One reminder after the session's turn for threads left without a reply;
  threads left open show in Needs you; Details lists each thread's outcome. Replaces #163's
  "resolve only threads you addressed". Branch `worktree-MasterDeck-Terminal-177-resolve-threads`.
- **Dashboard (#183)**: a view first on the rail with Needs attention (tiers, Reply… with the real
  Needs-you card, dismiss per device), Now (sessions at work, ports, watches, next runs), a
  Timeline from a new activity log (`activity.jsonl`, `activity:list` / `activity:changed`),
  Delivery, Usage and cost per account (`CostEntry.account`) and Health (strays from the new
  `procs:all`, worktrees on demand); Customise (drag, ⌥ arrows, hide, Reset, per device);
  Settings → General → **Open MasterDeck on**; the web app and the phone. Branch
  `worktree-MasterDeck-Terminal-183-dashboard`, main commits 1a0a5f3 / ab6e860 (the log), 3b4d497
  (`procs:all`), 7c78d4e (cost accounts), 907a66c (layout), bed6ede (view, Open on), 654a553
  (recording), d3c5239 (card logic), bc003ba (cards), 0dd971d (Customise), d8ae2bc (phone and
  web), 672fa2a (final review fixes). Spec and plan:
  `docs/superpowers/{specs,plans}/2026-10-18-dashboard*`.
- **CI/CD for a fast cycle (#178)**: PR CI is checks only (ubuntu, parallel, one required job
  **CI**, older runs cancelled, docs-only PRs skip), installers built once per release by
  `build.yml` and on PRs only for packaging changes (`package.yml`, the `build` label), whisper-cli
  and md-mute cached, release tests before the builds, a smoke check after every publish
  (`release-smoke.mjs`), the release link on the PRs and tickets to Done (announce), the web app
  deployed on merge (`web-deploy.yml`), the drift test wired for CI (`BACKEND_DEPLOY_KEY`). PR #185
  (0ae7f36). Its review comments, on branch `worktree-185-review-followups`: release tests on
  macOS and Windows too, `ci-changes.mjs` taken from the base commit, the backend deploy key not
  kept in the job, the web deploy running typecheck and vitest first with an exact wrangler, a
  report that tells a live update from a failed publish, the TDD check's tests taking exactly 1 or
  123.
- **Watch any PR (#182)**: an eye on every open PR in the Pull requests view and its popup (filled:
  watched, with where events go), and **Watched PRs** with an **Add** field in the Review with
  Claude card. A manual watch goes to the session that owns the PR, else to the tab's review
  session (summaries of comments, reviews of new commits, Needs you for ready / merged / closed).
  Branch `worktree-182-watch-any-pr`; spec and plan in `docs/superpowers/{specs,plans}/2026-10-18-watch-any-pr*`.


- **Rail icon order (#170)** (09c3650): drag or ⌥↑ / ⌥↓ to reorder the rail's icons, kept in
  `Settings.railOrder`; Reset icon order on the rail's menu and in Settings → General.
- **The ticket's note in Session details (#164)**: Details → GitHub → Ticket shows the ticket's one
  note rendered (Show more for long ones, when it changed, a **Note** badge on the row), written in
  place (Write a note… with none; click or Edit with one; Save / ⌘⌃Enter, Cancel / Esc, Delete),
  saves carry `base` (Changed / Deleted elsewhere with Reload / Keep mine, Discard / Keep), live
  updates, **Open in Notes**. Design and plan: `docs/plans/2026-10-18-ticket-note-inline-*`. Branch
  `worktree-MasterDeck-Terminal-164-session-notes`.

- **A new session goes into the selected session-list tab (#171)**: New Claude session and the
  Start dialog (also from the Board) have a **Session list tab** field when a named tab exists,
  defaulting to the tab on screen; main puts the session in it when it is first listed (a pending
  target matched by name, dropped after 10 minutes or when the tab is deleted); the list switches to
  the tab on Start. Branch `worktree-MasterDeck-Terminal-171-new-session-tab`.
- **The web app no longer stays on "Loading sessions…" (#168)**: root cause, a state over the
  bridge frame (a real Mac's was 1.21 MB of JSON, 560 KB of it finished master proposals with
  their prompts, 285 KB the PRs view) was dropped on the Mac with only a log line. The bridge now
  fits every state (`shared/webState.ts`), sends a `notice` when it still can't, and the web's
  loading screen names each stage, times out after 15 s with the reason and Retry, and names the
  versions on a protocol mismatch (`shared/webLoading.ts`, `Gate.tsx`). Branch
  `worktree-168-web-loading-sessions`.

- **Every merge to `main` publishes an OTA update (#166)**: `.github/workflows/ota-main.yml` after
  CI, patch + 1 (or `package.json`'s minor/major), a release commit held only by the tag, notes from
  the merged PRs, `release.yml` called, channel/rollout from repository variables, a commit status
  and a PR comment on failure, yank documented (OPERATIONS § Release). Backend PR #12 was already
  merged. Branch `worktree-MasterDeck-Terminal-166-ota-on-merge` (PR #167). Follow-up: the workflow
  is called **Auto release** and runs on the push to `main` (`paths-ignore`); `ci.yml` runs on pull
  requests only, so a merge is no longer built twice.

- **PR watch delivers same-account reviews and shows read failures (#158)**: an item by the
  watch's own account is held back only when the session's transcript shows it posted that text
  (`shared/ownPosts.ts`, `Sources.ownPost`); Details' PR watch shows the last good read, a failing
  read's error and the comments it could not check. Branch `worktree-158-pr-watch-same-account`.

- **Setup with Claude (#156)**: Setup's **Let Claude do it** opens a Claude terminal in Setup that
  checks and installs tools, picks accounts, repositories and boards and preferences in
  conversation; its draft is checked, fills the wizard and is saved only by the window's **Save**,
  through the wizard's own path (`setupPatch`); success view, then the main screen. Branch
  `worktree-156-let-claude-setup`.





- **Automate Review and Merge automatically (#157)**: a card beside the Review with Claude chat,
  a MasterDeck monitor per PR tab that sends review requests to the tab's review session, follows
  each PR to merged, notices in Needs you, and an opt-in merge guarded by `readyToMerge` /
  `mergeGuard`. Branch `worktree-MasterDeck-Terminal-157-auto-review` (stacked on #149).
- **New Claude session: account first, last choices per account (#153)**: the account select is
  the dialog's first field; each account's folder, model, workflow and permissions are kept in
  localStorage (`shared/newSessionPrefs.ts`) and filled in on open and on an account pick
  (untouched fields only); gone values fall back with a note (`folderExists`). Branch
  `worktree-MasterDeck-Terminal-153-new-session-memory`. Open: the memory is per browser, not
  shared between the Mac's window and the web app (a store on the Mac would share it); the Start
  dialog (Assign) still remembers per repository, not per account.
- **Schedules (#140)**: sessions started on a timer with a prompt and optionally a workflow, in
  a folder, as an account, with a model and permissions; daily / weekdays / days / every N hours /
  cron in a time zone; skip while running, a cost limit per run, notify on finish / failure, missed
  runs once (or skipped) and never a burst; the Schedules view (on/off, Run now, next run, runs with
  status, cost and session) and a chip in the session list. Branch
  `worktree-MasterDeck-Terminal-140-schedules`.
- **Review with Claude in the Pull requests view (#149)**: a Claude panel per PR tab, the picked PR
  in its `context.json`, a briefing on how to review, and `post-review.sh`, the one write, only
  after the user's yes, only to the picked PR, as the tab's account. Branch
  `worktree-MasterDeck-Terminal-149-pr-review-panel`.

- **Clone a session (#136)**: right-click → **Clone…** starts `claude --bg --resume <id>
  --fork-session -n <name>` in the same folder, as the same account, with the model and permission
  mode carried when valid; the original is not superseded; the clone takes none of the original's
  PRs, worktrees or workflow steps (copied transcript lines skipped by timestamp) nor its branch's
  PR; Keep ticket link; "Cloned from" in Details; the clone's terminal opens. Branch
  `worktree-MasterDeck-Terminal-136-clone-session`.
- **Tabs in the session list (#146)**: All plus the user's tabs over the session list, drag a
  session onto a tab (or right-click → Move to tab), counts and needs-you badges, rename, reorder,
  delete; kept on the Mac in `session-groups.json` and carried to a resume's copy. Branch
  `worktree-146-session-tabs-groups`.
- **Settings → Notifications (#135)**: one registry of notification types × channels
  (`shared/notifications.ts`) and one dispatcher (`main/notifier.ts`); a table with System
  notification, Needs you and a disabled Mobile push column, Pause all, Send test; `notifyNeedsYou`
  migrated; events can be routed to Needs you as notices. Branch `135-notification-settings`.
- **Resuming a session opens its terminal (#133)**: Resume on a Board card, in the Start dialog or
  in History closes the dialog and opens the session's Terminal tab with focus; Resume all stays
  put. Design and plan in `docs/plans/2026-10-17-resume-opens-terminal-*`. Open: the "Resuming …"
  tab has no timeout when the session never appears (as the other "Starting…" tabs; `ponytail:` in
  `openResumed`); the History dialog's Resume was checked by the suites only (the web preview has no
  history hits).
- **Several accounts' accepted simplifications (#37)**: the list left TODO. The workflow builder
  now runs as the primary account (its `--settings`, as master); SSH aliases were already read from
  the files `~/.ssh/config` `Include`s; the other eight (a per-account rate-limit pause, skills by
  hand, aliases from other ssh configs, a global SSH rewrite, master without the primary's
  settings, the branch PR of an unknown `origin`, boards of one account, Select all, the first
  seconds of an account check) are described in GUIDE § Several GitHub accounts → Known limits.
  The two with their own items above stay there (the global SSH rewrite, the polling gaps). Branch
  `worktree-MasterDeck-Terminal-37-accounts-simplifications`.
- **Sub-issues open in place (#112)**: in the Start dialog, the Assign popup and Details → GitHub a
  sub-issue row opens (click, Enter or Space) to its status, assignees, labels and description as
  Markdown, with Open on GitHub; several at once, long ones scroll. Kept from the existing
  sub-issues read (no new channel). Branch `112-subissue-details`.
- **Master starts sessions on demand (#126)**: `master start` from scratch (task, repo or folder,
  name, worktree, model, permission mode, account) or for board tickets (by reference or by
  column/assignee/label/sprint), every start a ledger proposal shown as a plan and spawned on the
  user's yes (`--yes` for "start it now"); ticket sessions start in the repository's checkout with
  the ticket's description and sub-issues, get linked, moved to In Dev and assigned by MasterDeck.
  Branch `worktree-MasterDeck-Terminal-126-master-start`.
- **MasterDeck messages never mix with a half-typed prompt (#123)**: the core mod (0.6.0) takes
  them as prompts of their own (`$.prompt.submit`); without it, typing waits for an empty prompt,
  a held message shows on the session (✉ badge, bar with Send now / Discard), goes when the prompt
  is empty or at the session's next turn end. Branch `worktree-MasterDeck-Terminal-123-held-messages`.
- **Terminal links (#119)**: ⌘-click (Ctrl-click off a Mac) opens an http/https address printed
  in a terminal in the browser (localhost and IP addresses with ports, paths and queries; one link
  across wrapped rows; trailing punctuation left out; OSC 8 links), underlined with a pointer only
  while the key is held; paths now wrap and survive wide characters too. Branch
  `worktree-MasterDeck-Terminal-119-terminal-links`.
- **Session processes in Details (#115)**: Details → Session → **Processes** lists the session's
  running commands (background shells, the call running now, what a command left behind) with
  folder, pid, uptime, CPU / memory, listening ports that open in the browser, the processes below
  and the last output; exited background commands show their exit code for a minute. Branch
  `worktree-MasterDeck-Terminal-115-session-processes`.

| What | MasterDeck | Backend |
|---|---|---|
| Meetings: seeing why the mic did not follow the mute (#102, Google Meet in Chrome recorded while muted): md-mute's lines carry `why`, the matched `label`, `searched`, `ms`, `cached`; Meet's rule is a web rule (search from `AXWebArea`, 40000 elements / 800 ms, `AXButton` / `AXCheckBox` / `AXToggleButton`, one retry after `AXManualAccessibility`); Settings → Meetings → **Check mute reading**; a per-meeting **Mic log** on the Meetings page and in the export; from the review: Meet searched only on pages whose `AXURL` host is `meet.google.com` (`hosts`), toolbars and Chromium's tab strip skipped, cached processes first, `AXManualAccessibility` remembered only on success, failed AX reads as `error`, plainer Check sentences, the Mic log's first and last 250 with a dropped count and no why-only entries | branch `worktree-MasterDeck-Terminal-102-mute-check` (not merged, not installed) | none |
| Meetings: your mic follows the meeting app's mute (Plan M, issue #102): `md-mute` (a Swift helper reading the meeting app's mute button through Accessibility, built by `scripts/mute.sh`), a mic gate in the capture (gated audio is zeros; an all-zero chunk skips whisper), `MuteWatch` and `meetingLive.mic`, Settings → Meetings' **Your microphone** (Follow / Always record) and **Accessibility**, the Record popout's mic line and **Mic off in the recording**, a struck mic on the rail's red time | fc97904, a321ec6, 0466563, 65937de and 081b82e (`worktree-MasterDeck-Terminal-102-meetings`, not merged) | plan M on the backend's meetings worktree (not pushed) |
| Meetings (issue #102; spec in the backend repo): Settings → **Meetings** with consent before any permission (microphone; the Mac's sound by macOS version, with a probe on 14.2+), whisper.cpp built by `scripts/whisper.sh` and speech models downloaded and checked, **Record** in the rail (a hidden capture window, You and Others apart, 30-second chunks, `audio.webm`, Pause and Stop, crash recovery), transcription per chunk on the Mac, one `claude -p` per meeting adding notes to the sessions and tickets it was about (Needs you, Match again), the **Meetings** page (dates, transcript, audio over `masterdeck-media://`, search, keyboard, Export, Delete), Janitor → Meetings and **Delete audio after**, an offer when Zoom or Webex is in a call; notes gained `link` and `meeting`, Session details → **Notes n** and the panel's filters | 537cd0f, f097936, ca27252, 4e9d5c5, bc683e4, 0cb904e, 9b4496f, b33cb51, bada2d7, d539f4d, 31dbd57, 5c6ff28, ccdebbf, 569e436, d451644, a0d8733, 2093b71, ea2fe9c, 23de609, 7ce5079, bbb236c, 70f4e3a, and the final review's fixes after them (`worktree-MasterDeck-Terminal-102-meetings`, not merged, installed locally) | spec on `docs/meetings-102` (not pushed) |
| Which account a card's calls and sessions use (issue #54): a status move (the Board's menu, BoardFlow, `linkSession`'s In Dev) goes as the account whose board holds the card (`forBoard`, `accountForProject`), even when another account lists the repository; the card's `project` travels in the ticket (`Ticket.project`, `knownProject`), so a my-issues card outside the loaded sprint routes by its board; `Sources.boardOf` without a number answers Setup's first board, not the first loaded card; a ticket session's account (Start, PR review: `startAccount`, after the code's repository) uses the card's board as `accountForCard` does. One account: unchanged | branch `worktree-MasterDeck-Terminal-54-card-account-routing` | — |
| Per-session tabs (issue #113): each session pane has its own tab row (Terminal first, never closed), file tabs (Markdown rendered, code highlighted with highlight.js, a sentence for binary / too large / gone) and diff tabs (unified, Split when wide, live), closed with × or a middle-click and kept per session across restarts; Details → **Diff** (Uncommitted / Branch, A/M/D/R with +/− counts, live while it shows) and **Files** (tree, filter); ⌘P and ⌘-click on a path in the terminal open files; four read-only channels open to the web app, inside the session's folder only. The leftover ⇧← / ⇧→ view cycling and the old tab strip's CSS are gone | branch `113-session-tabs` | — |
| Mods moved from Session details to the right panel's **Tools** tab (#86 follow-up): a third sub-tab after Queue and BTW (`SessionTools.tsx`), its label with "· n off"; Details is **Session · GitHub** again and a remembered `md.detailsTab` of `mods` opens Session | branch `worktree-MasterDeck-Terminal-86-mods-tools` | — |
| Built-in workflows (issue #104): Superpowers, Ticket to PR, Bug fix, TDD (locked tests) and CI doctor ship as templates with a mark (`builtin: {id, hash, raw}`); seeded at launch, an unedited one follows a new release (keeping a rename), an edited one is never touched; a **Built-in** chip (**· edited**), the description and when to use it under the bar, **Duplicate**, **Restore original** (also after a rename only) and **Restore built-ins (n)**; TDD's check guards every `tests:` commit of the branch, CI doctor's every run of the commit | 3d5503a, 21a5f82, a42f78b and the review fixes, branch `worktree-MasterDeck-Terminal-104-builtin-workflows` (not merged, not installed) | spec `docs/superpowers/specs/2026-10-12-builtin-workflows-design.md` on branch `docs/builtin-workflows-104` (not pushed) |
| **BTW** in the right panel (issue #106; the Queue tab is now **Tools**, with Queue and BTW as sub-tabs): ask a side question about a session as `/btw` does (a forked, tool-less `claude -p` of its conversation, streamed in, Stop, errors with Try again, Markdown, Copy, cost), and its history newest first across restarts, with `/btw` typed in the terminal too (question from `history.jsonl`, answer read off a background session's screen) | branch `worktree-MasterDeck-Terminal-106-btw-tab` | — |
| Themes (issue #105): every colour comes from a token set in `shared/themes.ts` (surfaces, lines, text, accent, status hues, overlays, find, the terminal's 16 ANSI colours); a Primer-based light theme checked for WCAG AA in vitest; Settings → General → **Appearance** Light / Dark / System that switches at once (terminals too) and persists, per browser in the web app; a lint test against colour literals; `docs/THEMES.md` (exploration, palette, adding a theme) | branch `worktree-MasterDeck-Terminal-105-themes` (PR) | spec + plan on `docs/themes-105` (not pushed) |
| Session details in three tabs (issue #103): **Session** (no GitHub UI), **GitHub** (Ticket with steps, note and sub-issues; each PR with checks, reviews, open threads, comments and its PR watch's finds; each monitor with its lines, newest first; counts, status badges and ↗ links; live refresh) and **Mods**; the tab is remembered. New reads `watch:events` and `pr:detail` (`shared/prDetail.ts`) | branch `worktree-MasterDeck-Terminal-103-details-tabs` | — |
| The README rewritten for developers (issue #90): pitch, badges and a hero under the logo, Why MasterDeck, Features with images (workflows and loops, the board, sessions, costs, several accounts), a five-step Quick start, Docs, Contributing; the long first-run and config details folded into `<details>` | merged to `main` from branch `worktree-MasterDeck-Terminal-90-readme` (not pushed) | — |
| Costs time filter (issue #88): Last 1/5/12 hours, Today, Yesterday, Last 7/30 days, All time and a custom From–To (end before start refused), shown in the list ("3 Oct – 9 Oct") and remembered; every figure, the chart (per hour, day, week or month) and the tables follow it, Hours too; "No costs in this period" when empty. Costs and tokens are kept per local hour now (`shared/timeline.ts`, `tokens.json` v3) | 907ac63, merged to `main` (not pushed), installed locally | — |
| MasterDeck installs, updates and reloads its mods (issue #93): `mods/` ships in the app and is copied to `~/.claude/masterdeck/mods` at every launch when it changed (Claude Code reads that marketplace in place); Setup's **Mods** step and Settings → **Hooks, mods & skills** → **Mods** install (version check 2.1.287, `claude plugin marketplace add` + `install` for each, the core first in `prependPlugins`) and remove them, with a backup of settings.json before every change; a Needs-you **MODS** item offers **Reload idle sessions** for sessions on older mods; Setup and Settings say where `prependPlugins` is ignored (managed settings, Team or Enterprise) | branch `worktree-MasterDeck-Terminal-93-mods-install` | — |
| Workflow agent loops (issue #82; spec and plan L in the backend repo): a **Loop** frame on the Workflow canvas repeats its blocks until a check command passes (exit 0 or an output pattern), the agent says `LOOP DONE:`, or both; limits on rounds (10), time and no progress (3); **when met** / **at the limit** arrows; MasterDeck's Stop hook (`workflows/loop.sh`, `shared/loopHook.ts`) keeps the session going and hands back the check's output and the agent's `PROGRESS:` lines; one loop open at a time, the next opening when the one before closes; progress in Details (line, History, Stop loop), a `↻ 3/10` badge on the session row and live on the canvas; Needs you at a limit (Run 5 more) and when an open loop sits idle (Continue / Stop loop); `/queue` and Turn finished wait for an open loop; Build with Claude drafts loops | branch `worktree-MasterDeck-Terminal-82-agent-loops` (not merged, installed locally) | spec + plan L on `docs/agent-loops-82` (not pushed) |
| The website on masterdeck.dev (issue #89), now its own repository [Masterdeck-Website](https://github.com/amntoppo/Masterdeck-Website) (Astro): Home, Features, Get started, Download/Changelog and a 404, light and dark, scroll motion that stops under reduced motion, a draggable workflow playground, placeholder screens in one place, Open Graph images, Lighthouse 100 on every page; `npm run deploy` deploys `masterdeck-site` and the `www` redirect Worker; live 2026-10-10 | built as `site/` in bbebbb4, moved out (branch `worktree-MasterDeck-Terminal-89-website`) | — |
| MasterDeck's own icon: the masterdeck.dev mark on a dark tile as the app icon (macOS `.icns` on Apple's icon grid, Windows `.ico`, the Dock in dev) and on app.masterdeck.dev (favicon, apple-touch and Android icons, `manifest.webmanifest`), all from `app/scripts/icons.mjs` | 3d83781, merge 3ce574c | — |
| The session name always shows in the Sessions column: the ticket (`repo#n`) and account badge wrap below the name in a narrow column instead of squeezing it to nothing (`.srow-name` in `Sidebar.tsx` / `styles.css`) | branch `worktree-session-name-wrap` | — |
| Claude Code mods researched and a prototype built (issue #86, `docs/MODS.md`): a probe showed a mod runs in a `claude --bg` session and draws in `claude attach` (band, toast, status line, at any width, two clients at once, kept on resume). `mods/masterdeck`: the ticket, its column, the PR (CI, threads) and linked sessions above the prompt, toasts on changes, `/md-ticket` (a pane), `/md-note` (adds to the ticket's note), a heartbeat; the app writes `deck/band/<sid>.json` (`shared/modBand.ts`, `DeckHooks.setBand`) and shows **Mod live** in Session details (`state.modLive`); split into a core `masterdeck` and one mod per feature (`masterdeck-ticket`, `masterdeck-alerts`, `masterdeck-note`; shared `mods/shared/deck.ts`); Tools → **Mods** switches each mod per session (MasterDeck's own go quiet at once; another is refused by the mod's `plugin.register` hook when it loads, and switched on again it joins at a reload the mod asks for; `mod-off.json`, `mod-catalog.json`, `offMods` in the band; then `masterdeck-loop` (`/md-loop`, rounds until a check passes, #82) and `masterdeck-board` (`/md-board`, `deck/boards/<key>.json`); mods 0.5.0) | PR #91, branch `worktree-MasterDeck-Terminal-86-mods` | — |
| Where a session starts, checked for real (issue #59): a ticket session started from the Start dialog in the resolved temp checkout, `parked-sessions.json` keyed by the background id, the parked session's link recording no branch (and the folder's branch without the record), `claude --bg` 2.1.295's real output in `test_spawn.py` (the parser needed no change), the real trust prompt through **Open Claude there…**, the native picker and a start from the chosen folder keeping master's prompt and model, the recipe in OPERATIONS | branch `worktree-MasterDeck-Terminal-59-start-for-real` (not merged) | — |
| A session moves to Merged when its PR merges: the PR watch's own "merged" message (typed in after the merge) counted as the user writing, so every watched session showed Rework instead (`isUserWords` now skips `[MasterDeck …]` messages); and the PR watch's merge reaches the session's lane at once (`Sources.prEnded`, read past the gh cache) instead of on the next review poll | branch `fix/session-merged-state` | — |
| Create with Claude's settings bar (issue #68): repo, board, status, sprint, assignees, labels and milestone below the chat, collapsed to one line; prefilled from the + column, the tab's filters and sprint, or the dialog's draft; options follow the repository (labels, milestones) and the board (columns, sprints); MasterDeck's create pump enforces the bar on every ticket, so a change applies to the next one, and its answer lists any value it replaced; Claude is told to say the bar's value applies when the chat asks for another | branch `worktree-MasterDeck-Terminal-68-ticket-settings` (not merged) | — |
| Board popups show the description and sub-issues (issue #81): the Assign popup shows the ticket's description (rendered Markdown, as the Start dialog does), and both the Assign popup and the Start dialog list its sub-issues with number, title, status (board column, else Open / Closed), "n / m done", each opening on GitHub; hidden when there are none; the description and the list scroll in their own boxes (`shared/subIssues.ts`, `SubIssues.tsx`, `GitHub.subIssues`, `issue:subIssues`) | branch `worktree-MasterDeck-Terminal-81-board-popup-subissues` (not merged) | — |
| The web app's Start dialog has **Choose folder…** (issue #62): a pick of the workspace and the repositories MasterDeck found (`RepoPicker` `listOnly`, no typed path; fits the phone at 390 px), and main takes a browser's folder for the draft only when it is one of them, as real paths (`chosenFolder(remote, cwd, known)`, `workspaceFolders()` in `main/index.ts`); anything else is refused with a message and the dialog keeps its folder (it was dropped silently) | branch `worktree-MasterDeck-Terminal-62-web-folder-choice` | — |
| Notes in Markdown (issue #65): a note's text is drawn as Markdown (`MarkdownView` with `html={false}`: every tag is text, https links only, opened in the browser), **Write / Preview / Side by side** in the editor, previews in the list, Details and on the card read the Markdown as one plain line; the window refuses navigation away from the app; sessions can add to notes with the `masterdeck-notes` skill (`note.sh new / ticket / append`, `main/noteRequests.ts`, answers carry an id, never a note's text) | branch `worktree-MasterDeck-Terminal-65-notes-markdown` (not merged) | — |
| Where a session starts, three decisions (issue #61): Setup's **Issues whose code is in another repository** pairs (`codeRepos`: a tracker's tickets start in the code repository's checkout, as its account, and the prompt names it); picking another account in the Start dialog looks for the folder in that account's workspace (`draft-assign --account`, not after Choose folder… or for a held start); a PR review runs as its PR's repository's account and is looked up in that account's workspace (`checkout --account`). One rule on both sides: `config.start_account` / `startAccount` | branch `worktree-MasterDeck-Terminal-61-start-folder` | — |
| Remote no longer waits for ever on "waiting for sessions to load" (issue #8): the status says why when `claude agents` fails, and after 60 s (`REMOTE_WAIT_MS`, `remoteWait` in `shared/remoteSnapshot.ts`) the line connects anyway; until the first session list no snapshot is sent, and commands are answered "still loading" (retried) while it loads or fail at once with the agents error while `claude agents` fails | branch `worktree-MasterDeck-Terminal-8-remote-waiting` | — |
| Session filters (issue #74): a **Filters** line in the Sessions column, closed by default, with the count of filters on, a removable chip for each and Clear all; open, a name/ticket search and Status (lanes and Parked), Account (two or more accounts only), Repo (a worktree counts under its repository) and Starred only, any-of within a kind and all kinds combined (`shared/sessionFilter.ts`, `SessionFilterBar.tsx`); "No sessions match the filters" with Clear filters; Cleanup only offers what is shown; kept in localStorage (`sessionFilter`, `sessionFilterOpen`) | `worktree-MasterDeck-Terminal-74-session-filters`, PR #76 (not merged) | — |
| Working hours (issue #64; spec in the backend repo): Costs → **Hours** estimates time per GitHub account, day and ticket from session activity on this Mac (`shared/hours.ts`, activity spans in `tokens.json` v2), idle gap 1 h by default, an account counts a minute once and each ticket its full time, "unknown account" listed, **Export CSV…**; desktop only | PR #75, branch `worktree-MasterDeck-Terminal-64-hours` (not merged, installed locally) | spec on `docs/working-hours-64` (not pushed) |
| Linked sessions (issue #67; spec and plan in `docs/superpowers/`): link running sessions to each other from the Start dialogs or the details panel (`session-peers.json`, `shared/peers.ts`, `main/peers.ts`, up to 8 links); a linked session gets a block of its peers at start, resume and compaction and a note on its next prompt when a peer's summary changes (`deck/peers/<sid>.delta.json`, `PeerSync`, summaries made on Stop, at most every 2 minutes); **Sync now**, with typed delivery to idle peers where hooks are not live; `peerSync.auto` switches the automatic part off | bed46c0, 6c16bb0, d4bd2dc, 4198668, b7e0d37, ed2983e, 32a18cc, 39e979d, 761c118, a2b727c, 80d88ae, and the spec and plan a2931db (`worktree-MasterDeck-Terminal-67-link-sessions`, not merged) | — |
| Notes (issue #63; the plan is in the backend repo): a panel on the rail (and under More on a phone) for the user's own notes and one note per ticket (**Add note** / **Edit note** in Details, a mark on the Board card); plain text under `<home>/notes/`, one file each, saved 500 ms after typing stops; a save carries its version and a two-place edit asks (Reload / Keep mine); not in `AppState`, the snapshot, a prompt or GitHub; open to the web over the encrypted bridge (list with 120-character previews, a note's text when opened or in a save's conflict answer); a save the store refuses is not retried for ever (Discard), a file that is not a note is left alone; phone sheet that closes when another screen is chosen; from the final review: a save at the latest 2 s after the first unsaved key, a failed disk write is retried and answered without the file's path, a flush when the tab is hidden, the rail's tooltips above the open panel, the phone's More menu above the open sheet | 0e93bb3, 774b374, 30e953e, 50f45b6, 9ff1bbb, db8f97a, 6e3effe, 7b47eac, b886e43, 8c7d56a, b0b7229, 45b81dc (docs), and the final review's fixes (the commit after it): 13 commits (`worktree-MasterDeck-Terminal-63-notes`, not merged) | — |
| The Start dialog in four groups (Ticket, Where it runs, Options, Instructions), Enter starts; **Create worktree** with branch name and base branch (`main/startWorktree.ts`, made before the session, an error stays in the dialog); **Permission mode** (`--permission-mode` through `master add` / `spawn`); **Assign to me**; **Remember these choices** per repository; the description's **Text / Preview** (`shared/markdown.ts`, `MarkdownView.tsx`). "Move to In Dev" was left out: the board flow does it already (#66) | branch `worktree-MasterDeck-Terminal-66-start-session` | — |
| A start Claude Code refuses ("Workspace not trusted") no longer dead-ends: one reader of Claude Code's `.claude.json` in the CLI (`trust.py`, `master trust`, `trusted` in `draft-assign` / `checkout`), the Start dialog says so before starting and opens `claude` in the folder (**Open Claude there…**, a `claude-here` tab; MasterDeck never answers the prompt or writes the file) and comes back once it is trusted, the refused start's tab and the HELD card offer the same with **Try again**, which starts the same held proposal through `master spawn --held-for-trust` (only a start the CLI marked `held_for: "trust"`, never beside a live session; `AssignRequest.retry`, `retryHeld`; a retry used to add a second proposal when a model or account was named), the Start dialog reuses a held refused start, the trust read follows Claude Code's parent walk, a browser can neither open Claude on the Mac nor take its pane, `master spawn` records the folder it was refused in | fix/workspace-trust | — |
| A workspace per GitHub account, and a ticket's session starts in its repository's checkout: `accounts[].workspace` (Setup → Preferences, one field per other account; the top-level `workspace` stays the primary's), one resolver `skills/master/lib/master/checkout.py` (origin match over the workspace, depth 2, 2000 folders, no links out) behind `rules._assign`, `master draft-assign` (`--cwd`, `found`), `master add` / `spawn` without a folder and `master checkout` (PR review, `cwdRepo`); the Start dialog shows the folder, "No checkout of owner/name found in <workspace>", **Choose folder…** and the account. Review round: the origin is read from `.git/config` (2000 folders, 20 git calls, "only the first N folders were searched"), duplicates ranked, only ASSIGN / PR review of a real issue is looked up, a session MasterDeck parks in a main checkout does not take the branch it found there (`parked-sessions.json`, `ownsFolderBranch`; hand-started sessions as before), `Ops.repos()` covers every account's workspace (`main/checkouts.ts`), master's chosen folder, prompt and model survive the Start dialog, Setup swaps workspaces when the primary changes | merge 660c726 (released in v0.8.0) | — |
| Board repository view (plan K; spec and plan in the backend repo, 2026-10-05): a Board tab with repositories picked in its Repos filter, on an account with a board, shows every issue of them, on a board or not, in Todo / In Dev / PR Raised / Done (`shared/repoView.ts`, `main/repoIssues.ts`, `master repo-issues`), read only while such a tab is on screen, ten repositories of an account per GitHub call and as many calls as needed (at most 1200 cards, 500 KB and 30 repositories in the state, none on screen ever dropped for another; only the Board's Refresh / Retry skips the gh cache; a never-read repository is asked for again every 5 minutes); a picked repository that is never read says why (not selected in Setup, another account's with no board, more than 30 picked, no room) instead of loading; with Select all an unlisted repository is read only under the owner of the account that has it (`repoPickable`, `config.repo_readable`); a chip shows the column of an issue that is also on a board; a session can be started from any card (**Start a session** on the Assign and PR popups) and linked to an issue no board holds (`offBoardOk`); a new ticket from the view goes to the first picked repository with no sprint; the Repos filter shows with one repository in a tab with a board; a tab with no board still only filters and keeps its older defaults; a linked session's PR is a closing reference on the issue, also for an issue no board holds; master is unchanged | merge e75ec9c (released in v0.8.0) | — |
| Board without a GitHub project (plan J; spec and plan in the backend repo, 2026-10-05): a tab whose account has no board shows its repositories' issues in Todo / In Dev / PR Raised / Done, worked out by MasterDeck on every state (`shared/derivedBoard.ts`, `master board` repository read, read-only columns, hint and notes); **Create a GitHub board** makes a real one as that account, on the Mac only (`main/boardCreate.ts`: plan, native confirmation, re-check, columns, links, issues 20 a request, Try again, config last, `sprintless`); empty states say what is empty ("No open issues", "Could not read …", "Nothing selected"); linking a session and New ticket / Create with Claude work without a board; master proposes only that account's own Todo issues | merge 7714ec8 (released in v0.8.0) | — (no protocol change) |
| Several GitHub accounts (plan I; spec and plan in the backend repo, 2026-10-03): `config.accounts` + migration, `AccountEnv` token and settings file per account, sessions start/resume as an account (`session-accounts.json`), master spawns as the issue's account, per-account ghcache and calls (`accountClients`), per-account polling, account badges, Board/PRs tab per account, New ticket per account, `session.start.account` | merge 6a83862 (released in v0.8.0) | feat/session-start-account (not pushed) |
| Several GitHub accounts, final review fixes: `GHC_ACCOUNT` in each account's settings env (ghcache keys a bare `GH_TOKEN` on its hash); Needs-you notices when gh's active account is not the primary and when master-agent was not started as the primary; `master spawn` holds an account that is not connected; ticket builder refuses while accounts load; ORPHAN default as the app's; ghc pause per mode; Setup scopes of every account | feat/multi-gh-accounts | — |
| Several GitHub accounts: a Create with Claude session per Board tab as the tab's account (`main/ticketDirs.ts`), and `as @login` at the top of every session (`accountLabel`, `SessionAccount`) | feat/multi-gh-accounts (Task 16b) | — |
| Duplicate sessions: every resume cloned the session (`claude --bg --resume <id>` with any flag starts a copy; MasterDeck always passed `-n`, and `--settings` with two accounts, so each app start after a reboot cloned every running session). Resume is bare now (`resumeAs`, `spawn.command`), recorded or not; a copy only for an account the user picked or a rename, refused while the old one runs (fresh `claude agents` read); never `claude rm`: the old side goes to `superseded-sessions.json` and is hidden while stopped; a session woken without `--settings` is marked and shown as gh's active account; the restorer and `master spawn` skip what runs again (by session id or bg id; unknown holds). Closes "Session accounts across resume and attach" | fix/master-reports-only | — |
| Master reports guard: a PreToolUse hook on `SendMessage` (`hook.sh MasterReport`, installed with the deck hook) denies a report (`#12: done`/blocked/question/answered; `name#12`, `owner/name#12`, after markdown/quote characters) sent to any session but the master; `masterName`/`masterEnabled` read from config.json at run time; the master session (`deck/master-sids`, written at once on start/resume) and subagents are exempt; Settings → Hooks & skills shows it (`HookStatus.masterGuard`) | fix/master-reports-only | — |
| Sessions never hand a report to another session when master-agent is not running: the reply instruction (assign/CI/review/stale prompts, master SKILL) now says to ask the user instead. Seen when a #440 session messaged two sessions named `masterdeck` | fix/master-reply-only | — |
| Phone: Board and PRs filter rows fold into a "Filters (n)" button beside the search box; the controls open in a sheet (Reset, Done, Esc/backdrop). `PhoneFilters.tsx`, `activeBoardFilterCount` (boardFilter.ts); desktop DOM unchanged | feat/phone-filters | — |
| Native PR watch, board moves, /queue hook; skill hooks migrated away (PrWatch: light query per 50 PRs, heavy only when changed; BoardFlow + BoardOps + MasterDeck's own `ticket-links.json`, imported once; Create with Claude hands tickets to MasterDeck; `/queue` through hook.sh with a Stop handshake, `MASTERDECK_QUEUE_DIR`; one-time `migrateLegacyHooks` → `native-hooks.json`; MasterDeck's own self-review gate). Deploy watch and CI-failure messages are deliberate non-goals (Needs you covers failing CI). Final-review fixes: board moves made once (`board-moved.json`), imported links left alone, only own/linked-branch PRs linked; `deck/legacy-sids` for sessions alive at the migration; silent first PR-watch run | 2342f28 … 071b47b, merge f433be5 | plan H |
| Phone layout for the web app (`isWeb() && max-width 760px`: tab bar, one screen at a time, terminal with quick keys, master screen, panel sheet, visual-viewport height) + dev-only preview (`/?preview`, stub deck and fixture state) | 643352a … 68bf172, merge b3c4d4b; deployed | — |
| Remote backend v1 + MasterDeck remote client (snapshot relay, commands run-once, API items, Settings → Remote) | 50d39d7 … 2f694a7, merge 8042d6d (PR #1) | plan A |
| Accounts / OAuth sign-in, device token in Keychain, Settings → Account | 955712d … 27dd416, merge 99d2d68 (PR #3) | plans C/D |
| Desktop loopback sign-in (no code; code flow as fallback) | 66ed2c8 … 83de748, merge ab6df30 | plan E |
| Web app stage 1 + 2 (approved browsers, commit-reveal words, E2E bridge, protocol 3, all views) | 4cb35cf … 4360ece, merge 9c29222 | plans F/G, 5638a44 |
| Snapshot volume: volatile key + 15 s hold, `snapshotPatch` with ack | 9da2877, 83da773, 2c38ce7, abdba04, 0b6d8ed | PR #4 ea53f9e |
| Web bridge state patches (`evp`, resync) | 11f1e4a, 365621c, 75aafa1 | — |
| Remote-connection indicator on the rail | 988116e, def5c23, 0d7e495, 9e9a12e, ce27e5d | PR #5 fccbfee |
| Instant typing for the web terminal | 190a65f … b298895, merge bacb8d6 | — |
| Web terminal, first part (#192): the first output after a quiet moment is no longer held 50 ms; a browser attaches to the pane's screen (a mirror terminal's snapshot), not the raw output; a tab shown again is drawn afresh; WebGL, Unicode 11 widths, the bundled font as a fallback; a pane takes the size of the browser typed in (`MacPanes.typed`); `mdLatency()`; `@xterm/headless` 6 (the predictive echo tests now use the browser's version) | worktree-MasterDeck-Terminal-192-web-terminal-lag | — |
| Web terminal, second part (#192): a direct WebRTC line between a browser and the Mac under the same encrypted channel (`shared/line.ts`, `shared/rtcPeer.ts`, `main/directWindow.ts`), STUN only, the relay as the fallback; checked end to end on one Mac with a local backend | worktree-MasterDeck-Terminal-192-direct-line | — |
