import { parseIdentity, remoteUrl, webAppUrl } from "@shared/account";
import { releaseKey, updateBase } from "@shared/releaseKey";
import type { UpdateState } from "@shared/updates";
import { Updater, updatesOffReason } from "./updater";
import { MacInstaller, macBundle, macDisabledReason, removeMacBackup } from "./updateMac";
import { nsisUpdater, WinInstaller } from "./updateWin";
import { macMenuTemplate, updateMenuLabel } from "./appMenu";
import { Account } from "./account";
import { Watches } from "./watches";
import { BoardFlow, LinkedSteps } from "./boardFlow";
import { PrWatch, prStatesFor } from "./prWatch";
import { canSend } from "@shared/send";
import { resolveTheme, type ThemePref } from "@shared/themes";
import { canDeliver, handedOver, parseWatchRequest } from "@shared/watches";
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  cpSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import { canStop } from "@shared/cleanup";
import { bandFor, boardKeyOf, mergeCatalog, modBand, modBoard, type ModBeat } from "@shared/modBand";
import { isTyping, heldViews } from "@shared/heldMessages";
import { modsReloadOffer, MODS_OFF, type ModsStatus } from "@shared/mods";
import { readFile, writeFile } from "node:fs/promises";
import { hoursAccount, type SessionActivity } from "@shared/hours";
import { homedir, hostname, release, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  net,
  nativeTheme,
  Notification,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  shell,
} from "electron";
import {
  CH,
  type AssignRequest,
  type QueueEdit,
  type SetupTool,
} from "@shared/ipc";
import { diffEvents, newlyNeedsInput } from "@shared/notify";
import { DEEP_LINK_SCHEME, deepLinkArg, findLinkedSession, parseDeepLink, type LinkOffer } from "@shared/deepLink";
import { inboxNotice, type InboxItem } from "@shared/inbox";
import { isSafeBgId } from "@shared/paneCommand";
import { isClaudeCommand, tasklistImage } from "@shared/procs";
import { MASTER_NAME, sessionForProposal, isMasterSession, sessionTicket } from "@shared/derive";
import type {
  AppState,
  CliResult,
  ResumeResult,
  NotifyEvent,
  PaneSpec,
  Session,
  SetupCheck,
} from "@shared/types";
import { getConfig } from "@shared/appConfig";
import { offBoardOk } from "@shared/repoView";
import {
  AccountEnv,
  detectEnv,
  accountsInUse,
  accountsKeyOf,
  migrateLegacyConfig,
} from "./accountEnv";
import { hasProjectScope, parseGhAccounts, setupScopes, type GhAccount } from "@shared/ghAuth";
import {
  defaultAccount,
  isMulti,
  knownProject,
  primaryLogin,
  ticketAccount,
  noreplyEmail,
  parseGhUser,
  prRepo,
  repoFromRemote,
  sessionAccount,
  startAccount,
} from "@shared/accounts";
import {
  bgIdFromOutput,
  wokeFromOutput,
  resumeAs,
  SessionAccounts,
  sessionSettings,
} from "./sessionAccounts";
import { Superseded } from "./superseded";
import { CloneStore } from "./clones";
import { readTail } from "./files";
import { sessionTurns } from "@shared/sessionRead";
import {
  checkFirstMessage,
  cloneArgs,
  cloneBlock,
  cloneNameError,
  cloneOptions,
} from "@shared/clone";
import { ModCatalog, ModOff } from "./modOff";
import { TeamHidden } from "./teamHidden";
import { TeamPresencePublisher } from "./teamPresence";
import { TeamClient } from "./teams";
import { PhoneClient } from "./phones";
import { mobileNote } from "@shared/mobilePush";
import { Handovers, HandoverClient } from "./handovers";
import type { HandoverTarget } from "@shared/handoverWire";
import { ShareBridge } from "./shareBridge";
import { ShareStore } from "./shareStore";
import { ShareClient } from "./shares";
import { shareDetails } from "@shared/shareWire";
import { presenceEntries } from "@shared/teamPresence";
import { primaryRepo } from "@shared/appConfig";
import type { TeamInfo } from "@shared/remote";
import { SessionGroupStore } from "./sessionGroups";
import { SharedPrStore } from "./sharedPrs";
import { byPr, sharedMessage, sharedPrUrl, type SharedOutbox, type SharedPart, type SharedPrOp } from "@shared/sharedPr";
import { NotesStore } from "./notes";
import { ActivityLog } from "./activityLog";
import {
  activityAnswer,
  diffActivity,
  inboxEvent,
  meetingEvent,
  noteEvent,
  releaseEvents,
  runEvent,
  type ActivityEvent,
} from "@shared/activityLog";
import { Scheduler } from "./sched";
import { SCHED_TICK_MS } from "@shared/sched";
import { guardSessions, MeetingsIpc } from "./meetingsIpc";
import { MeetingNotices } from "./meetingNotices";
import { Notices } from "./notices";
import { Notifier, type Note } from "./notifier";
import { CHANNELS, isMeetingNotice, itemTarget, typeOfKind, type NotifyTypeId } from "@shared/notifications";
import { serveMeetingAudio } from "./meetingMedia";
import { copyMeetingsFixture } from "./meetingsFixture";
import { MEDIA_SCHEME } from "@shared/meetingsPage";
import { offerText } from "@shared/meetingApps";
import { claudeOnce, tidyScratch } from "./claudeOnce";
import { keepMeetings, meetingsAgreed, oneAtATime, webState } from "@shared/meetings";
import { pumpNoteRequests } from "./noteRequests";
import { assignNow as assignAs, inRepoFolder, retryHeld } from "./assign";
import { randomUUID } from "node:crypto";
import { RemoteCommands } from "./remoteCommands";
import { CloudSync } from "./cloudSync";
import { IpcRegistry, isRemote } from "./ipcRegistry";
import { PtyBatch } from "./ptyBatch";
import { StateParts } from "@shared/statePart";
import { chosenFolder, claudeFolder, inboxActCall, knownDirsOnly, MacPanes, remoteSettings, sessionFileCall, updateHandlers, worktreeFolder } from "./remoteGuards";
import { SessionFiles } from "./sessionFiles";
import { REWIND_MODES, type RewindMode, type RewindResult } from "@shared/rewind";
import { backupDir, RewindStore, restoreDiff, rewindFiles, tooBigToDiff } from "./rewind";
import { VizIndex } from "./visualize";
import { webFit, type ChangeList, type DiffRead, type FileList, type FileRead } from "@shared/sessionFiles";
import { createWorktree, worktreeInfo } from "./startWorktree";
import { isPermissionMode } from "@shared/startOptions";
import { heldForTrust } from "@shared/trust";
import { ParkedStore } from "./parked";
import { accountChange, BrowserBridge, userChanged } from "./browserBridge";
import { DirectWindow } from "./directWindow";
import { DIRECT_CH, type DirectMsg } from "@shared/directPort";
import { BrowserStore } from "./browserStore";
import { loadMacKey, NO_KEYCHAIN, type SafeStore } from "./macKey";
import { readToken, writeToken } from "./remoteToken";
import { REMOTE_WAIT_MS, agentsFailure, remoteStatusWhenOff, remoteWait, toRemoteSnapshot } from "@shared/remoteSnapshot";
import {
  externalAnswerAllowed,
  optionMessage,
  remoteTextAllowed,
  sendMasterUp,
} from "@shared/remoteGuard";
import { toDefaultBranch } from "./defaultBranch";
import {
  transcriptMessages,
  transcriptWindow,
  type TranscriptMessage,
} from "@shared/history";
import { openInEditor } from "./editor";
import { configuredModel } from "./models";
import {
  editQueue,
  isQueueEdit,
  readQueue,
  shiftQueue,
  unshiftQueue,
} from "./queue";
import { ghErrorText, ghHasData, makeGhRunner, readGhCacheStatus } from "./ghc";
import { GitHub } from "./github";
import { accountClients } from "./accountClients";
import { AssignableUsers } from "./assignUsers";
import { Sender } from "./send";
import { HeldStore } from "./held";
import { ModDelivery } from "./modDeliver";
import { Ops } from "./ops";
import { cleanEnv, loginPath, resolveClaude } from "./env";
import { MasterCli } from "./masterCli";
import { resolvePaths } from "./paths";
import { PtyManager } from "./ptys";
import { makeRunner } from "./run";
import { Sources } from "./sources";
import { BoardOps, linkTicket, ticketBuilderScript } from "./boardOps";
import { cardBoardless, repoBoardless } from "@shared/derivedBoard";
import { accountGh, BoardCreator, columnsOf } from "./boardCreate";
import { folderAccount, pumpTicketDir, ticketBuilderDir, ticketDirOk, ticketDirs, ticketPane } from "./ticketDirs";
import { prepareSetupDir, SetupPump, setupClaudeDir } from "./setupClaude";
import { prReviewBatchLog, prReviewDir, prReviewDirOk, prReviewFolderAccount, prReviewGuard, prReviewPane, prReviewPost, prReviewTurn, writePrReviewAuto, writePrReviewBatch, writePrReviewContext, writePrReviewContextBatch, writePrReviewDir, writePrReviewFiles } from "./prReviewDirs";
import { ReviewBatch } from "./reviewBatch";
import { prsForAccount } from "@shared/teamPrs";
import { AutoReview, paneReady, readTurn } from "./autoReview";
import { prReviewBatch, prReviewBriefing, prReviewContext, type PrReviewContext, type PrReviewRequest } from "@shared/prReview";
import { branchKey, LinkStore } from "./ticketLinks";
import {
  readRemoved,
  reinstallSkill,
  removeSkill,
  syncSkills,
  writeRemoved,
} from "./skills";
import { ModsInstaller } from "./mods";
import { collectHooks, listSkills, WorkflowStore } from "./workflow";
import { LoopStore } from "./loops";
import { LoopQueue } from "./loopQueue";
import { loopNudge, validLoopId } from "@shared/loops";
import { Summaries } from "./summary";
import { BtwAsker, BtwStore, BtwTerminal } from "./btw";
import { sessionScreen } from "./screen";
import {
  DEFAULT_TEMPLATE,
  parseFlow,
  setCustomTriggers,
  validSessionId,
  setMonitors,
  type MonitorDef,
} from "@shared/flow";
import { builtinById } from "@shared/builtinWorkflows";
import { TICKET_TAB, ticketContext } from "@shared/ticketBuilder";
import { lightQuery, parseLight } from "@shared/prWatch";
import { parsePrInput, primaryRepoOf, watchNoticeText, watchOwner, watchReadError } from "@shared/watchPr";
import { shellQuote } from "@shared/workflow";
import { flowActions, type WatchState } from "@shared/flowWatch";
import { commandEvents, flowProgress, type FlowEvent } from "@shared/flowTrack";
import {
  builderContext,
  checkDraft,
  normalizeDraft,
  readDraftSkill,
  type DraftSkill,
  readDraftMonitor,
  type DraftMonitor,
} from "@shared/flowBuilder";
import type { WorkflowDraft } from "@shared/ipc";
import type { FlowTrigger } from "@shared/flow";
import { attentionFor, sessionStatus } from "@shared/review";
import { answerKeys, permissionKey, type MenuAnswer } from "@shared/ask";
import { asTicket, fullRepo, ticketRef } from "@shared/ticket";
import { parsePrUrl } from "@shared/prSummary";
import {
  deckHooksInstalled,
  hookStatus,
  installDeckHooks,
  installReviewGate,
  installWorkflowHooks,
  migrateLegacyHooks,
} from "./hooks";
import { DeckHooks } from "./deckHooks";
import { PeerStore } from "./peers";
import { MAX_PEERS } from "@shared/peers";
import { PeerSync } from "./peerSync";
import { SessionProcs } from "./sessionProcs";
import { isPortUrl, procsAllForRemote } from "@shared/sessionProcs";
import { isWebLink } from "@shared/termLinks";
import {
  installStatusline,
  isInstalled,
  refreshTee,
  uninstallStatusline,
} from "./statusline";

const SMOKE = process.env.MASTERDECK_SMOKE === "1";
// The smoke test never opens the Keychain: a new ad-hoc-signed build makes it ask, and its dialog
// blocks the main thread until answered (the smoke test then hangs with no output).
const keychain: SafeStore = SMOKE ? NO_KEYCHAIN : safeStorage;
// Dev aid: a separate profile so a test run never shares storage with the installed app.
if (process.env.MASTERDECK_USER_DATA)
  app.setPath("userData", process.env.MASTERDECK_USER_DATA);

// masterdeck:// links (shared/deepLink.ts). macOS hands them to the running app (`open-url`, also
// before it is ready). Windows and Linux start a second process with the link as an argument,
// which hands it to the first one (`second-instance`) and quits; the lock is per user-data folder,
// so an isolated test app is its own instance. Packaged builds only: `npm run dev` shares the
// installed app's user data and must still start beside it.
if (
  process.platform !== "darwin" &&
  app.isPackaged &&
  !app.requestSingleInstanceLock()
) {
  console.log("MasterDeck is already running: handed it the arguments and quit");
  app.exit(0);
}
app.on("open-url", (e, url) => {
  e.preventDefault();
  openDeepLink(url);
});
app.on("second-instance", (_e, argv) => {
  const link = deepLinkArg(argv);
  if (link) openDeepLink(link);
  else showWindow();
});

let win: BrowserWindow | null = null;
// The browser bridge (app.masterdeck.dev); every renderer event also goes to it.
let bridge: BrowserBridge | null = null;
/** Panes the Mac's window shows: their size is the Mac's, not a browser's (spec §4). */
const macPanes = new MacPanes();
// Direct connections to browsers (#192): the Mac's end offers its real local addresses, not the
// `.local` names Chromium hides them behind. A browser on the same network can then reach the Mac
// without either side having to look such a name up (which needs the system's permission for the
// local network, and fails without it). They go only to an approved browser, inside its encrypted channel.
if (process.env.MASTERDECK_NO_DIRECT !== "1") {
  // Added to what the command line already disables: a repeated switch keeps only its last value.
  const off = app.commandLine.getSwitchValue("disable-features");
  app.commandLine.appendSwitch("disable-features", [off, "WebRtcHideLocalIpsWithMdns"].filter(Boolean).join(","));
}
const reg = new IpcRegistry(ipcMain);
/** Whether anyone can see the deck: the window (focused, when on battery) or a browser's tab. */
function applyQuiet(): void {
  try {
    const shown = !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
    const looking = shown && (win!.isFocused() || !powerMonitor.isOnBatteryPower());
    sources.setQuiet(!looking && !bridge?.watched());
  } catch {
    // a window being torn down: the next event or tick decides
  }
}
/** When the window last typed into each pane: such a pane is in front, whatever its view last said. */
const paneTypedAt = new Map<string, number>();
const windowShown = () => !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
/** Terminal output to the window, gathered per pane: at once for a pane in front, a few times a second for the others. */
const winPty = new PtyBatch(
  (id, d, seq) => win?.webContents.send(`${CH.ptyData}:${id}`, d, seq),
  (id) => windowShown() && (macPanes.shows(id) || Date.now() - (paneTypedAt.get(id) ?? 0) < 5_000),
);
const PTY_DATA = `${CH.ptyData}:`;
const PTY_EXIT = `${CH.ptyExit}:`;
/** What the window last got of the state: it is sent only the parts that changed since. */
const winState = new StateParts();
/** A new state: its changed parts to the window, the state to any connected browser (which gets patches of it). */
function emitState(state: AppState): void {
  try {
    const part = winState.next(state);
    if (part) win?.webContents.send(CH.statePart, part);
  } catch (e) {
    // A state that cannot be compared still reaches the window, whole.
    console.error(`state parts: ${String(e)}`);
    win?.webContents.send(CH.statePart, { set: state, gone: [] });
  }
  try {
    // Web tabs get the state without the offered call app (webState).
    bridge?.event(CH.state, [webState(state)]);
  } catch (e) {
    console.error(`browser bridge: ${String(e)}`);
  }
}
/** Send to the window and to any connected browser. */
function emit(channel: string, ...args: unknown[]): void {
  if (channel.startsWith(PTY_DATA)) winPty.push(channel.slice(PTY_DATA.length), String(args[0]), Number(args[1]));
  else {
    // The pane's last output before the news that it ended.
    if (channel.startsWith(PTY_EXIT)) winPty.flush(channel.slice(PTY_EXIT.length));
    win?.webContents.send(channel, ...args);
  }
  try {
    // Web tabs get the state without the offered call app (webState).
    bridge?.event(channel, channel === CH.state && args[0] ? [webState(args[0] as AppState), ...args.slice(1)] : args);
  } catch (e) {
    // Never let a browser problem break delivery to the Mac's own window.
    console.error(`browser bridge: ${String(e)}`);
  }
  try {
    // Viewers of a shared session get its terminal output (#214).
    if (channel.startsWith(PTY_DATA) || channel.startsWith(PTY_EXIT)) shareBridge.event(channel, args);
  } catch (e) {
    console.error(`share bridge: ${String(e)}`);
  }
}
let latest: AppState | null = null;

/** The keys a Start dialog asked to link to: strings that are live sessions, unique, at most MAX_PEERS. */
function livePeerKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const live = new Set((latest?.sessions ?? []).filter((s) => s.state !== "done").map((s) => s.key));
  const out: string[] = [];
  for (const k of raw) if (typeof k === "string" && live.has(k) && !out.includes(k)) out.push(k);
  return out.slice(0, MAX_PEERS);
}
let focused: string | null = null;
let pathEnv = process.env.PATH ?? "";
let claudeBin = "claude";

const paths = resolvePaths(
  app.getAppPath(),
  process.resourcesPath,
  app.isPackaged,
);
const linkStore = new LinkStore(paths.ticketLinks, paths.babysitState);
const env = () => cleanEnv(process.env, pathEnv);
const run = makeRunner(env);
const sessionProcs = new SessionProcs(run);
const cli = new MasterCli(run, paths.libDir, paths.python);
// Read-only views of a session's folder for its file and diff tabs.
const sessionFiles = new SessionFiles(run);
// Each connected GitHub account's token and settings file (two or more accounts; see accountEnv.ts).
const accountEnv = new AccountEnv(join(paths.home, "accounts"), run);
// The account each session was started as (resume, Details, PR watch).
const sessionAccounts = new SessionAccounts(
  join(paths.home, "session-accounts.json"),
);
// The old side of a copy (a resume as another account): hidden while it does not run.
const superseded = new Superseded(join(paths.home, "superseded-sessions.json"));
// The sessions Clone started (#136): never superseding their original.
const clones = new CloneStore(join(paths.home, "session-clones.json"));
const modOff = new ModOff(join(paths.home, "mod-off.json"));
// Teams (#143): the sessions hidden from them, what the backend said the teams are, and this Mac's presence.
const teamHidden = new TeamHidden(join(paths.home, "team-hidden.json"));
let myTeams: TeamInfo[] | null = null;
/** Clones of a hidden session whose id was not known at the start: hidden when a poll first lists them by name. */
const hideCloneNamed = new Map<string, number>();
const teamPresence = new TeamPresencePublisher({ send: (entries) => cloud?.sendPresence(entries) ?? false });
const teamClient = new TeamClient({ base: remoteUrl(process.env), token: () => readToken(remoteTokenFile(), keychain) });
const phoneClient = new PhoneClient({ base: remoteUrl(process.env), token: () => readToken(remoteTokenFile(), keychain) });
// Read-only share links (#214): the links this Mac made, and a view-only channel per viewer.
/** The size of an attach opened for viewers only (no tab of the window shows the session). */
const SHARE_COLS = 120;
const SHARE_ROWS = 36;
const shareBridge = new ShareBridge({
  store: new ShareStore(join(paths.home, "shares.json")),
  account: () => {
    const s = account.state();
    return cloudUser && s.kind === "signedIn" && s.email === cloudUser.email ? { userId: cloudUser.id } : null;
  },
  send: (m) => cloud?.sendShare(m) ?? false,
  remote: new ShareClient({ base: remoteUrl(process.env), token: () => readToken(remoteTokenFile(), keychain) }),
  sessions: () => (sessionsLoaded && latest ? latest.sessions : null),
  details: (s) => shareDetails(s, latest ?? { issues: [], prs: [], sessionPrs: {} }, primaryRepo(getConfig()) || null),
  panes: {
    has: (id) => ptys.has(id),
    alive: (id) => ptys.isAlive(id),
    size: (id) => ptys.size(id),
    snapshot: (id) => ptys.snapshot(id),
    // Looking only: the pane's process is `claude attach`, as the window's own tab would start it.
    attach: (id, bgId) => ptys.open(id, { kind: "attach", bgId }, SHARE_COLS, SHARE_ROWS).ok,
    close: (id) => ptys.close(id),
  },
  onChange: () => sources.changed(),
  origin: webAppUrl(process.env),
  log: (l) => console.log(l),
});
// Hand over a session to a teammate (#215): sealed for their Macs, held by the server until they accept.
const handovers = new Handovers({
  file: join(paths.home, "handovers.json"),
  keyFile: join(paths.home, "handover-key.json"),
  client: new HandoverClient({ base: remoteUrl(process.env), token: () => readToken(remoteTokenFile(), keychain) }),
  account: () => {
    const s = account.state();
    return cloudUser && s.kind === "signedIn" && s.email === cloudUser.email ? { userId: cloudUser.id } : null;
  },
  sessions: () => (sessionsLoaded && latest ? latest.sessions : null),
  transcriptOf: (sid) => sources.transcriptOf(sid),
  ticketOf: (s) => {
    const t = sessionTicket(s);
    const repo = t ? (t.repo ?? primaryRepo(getConfig())) : null;
    return t && repo ? { repo, number: t.number } : null;
  },
  git: async (cwd, args) => {
    const r = await run("git", ["-C", cwd, ...args], { timeoutMs: 15_000 });
    return r.code === 0 ? r.stdout : null;
  },
  projectsDir: paths.projectsDir,
  trusted: (folder) => cli.trust(folder),
  start: async (o) => {
    // As the account of the folder's repository (two or more accounts), like any session started there.
    const origin = await originNow(o.cwd);
    const as = await settingsFor(null, async () => accountOfSession({ cwd: o.cwd } as Session, origin));
    if (!as.ok) return { ok: false, message: as.message };
    // Never a permission mode from the package: the session starts in the default mode.
    const r = await run(claudeBin, cloneArgs({ sessionId: o.sessionId, name: o.name, settings: as.args, model: o.model, permissionMode: null, prompt: o.prompt }), { cwd: o.cwd, timeoutMs: 60_000 });
    if (r.code !== 0) return { ok: false, message: (r.stderr || r.stdout).trim().slice(0, 300) || "Claude Code did not start the session." };
    const bg = bgIdFromOutput(r.stdout);
    if (as.account) {
      if (bg) sessionAccounts.set([bg], as.account);
      sessionAccounts.expect(o.name, as.account);
    }
    void sources.refreshAgents();
    return { ok: true, bgId: bg ?? null };
  },
  stop: (bgId) => stopBg(bgId),
  unlink: (sid) => {
    linkStore.unlink(sid);
    sources.changed();
  },
  link: (t, sid, cwd) => linkSession(t, sid, cwd),
  assignMe: async (t) => {
    const login = isMulti(getConfig()) ? cardAccount(t.repo, t.number) : (latest?.me ?? null);
    if (!login) return { ok: false, message: "who you are on GitHub is not known yet" };
    const r = await forCard(t.repo, t.number).github.assign(t, login, []);
    if (r.ok) sources.noteAssigned(t, login);
    return r;
  },
  notify: (title, body, sessionKey) => notifier.dispatch("handover", { title, body, target: sessionKey ? { sessionKey } : {} }),
  onChange: () => sources.changed(),
  log: (l) => console.log(l),
});
/** The session list's tabs (#146). */
const sessionGroups = new SessionGroupStore(join(paths.home, "session-groups.json"));
// Shared PRs (Details → GitHub → Shared PR): a main session and contributor sessions on one PR.
const sharedPrs = new SharedPrStore(join(paths.home, "shared-prs.json"), join(paths.home, "shared-prs"));
sharedPrs.load();
const modCatalog = new ModCatalog(join(paths.home, "mod-catalog.json"));
// Test aid: MASTERDECK_MEETINGS_FIXTURE=<dir> (isolated launches only) puts a meeting and its note
// on disk, before the notes are read.
try {
  const id = copyMeetingsFixture(process.env, paths.home);
  if (id) console.log(`meetings fixture: ${id}`);
} catch (e) {
  console.error(`meetings fixture: ${String(e)}`);
}
// MasterDeck's mods in Claude Code (Setup / Settings → Mods): its folder, install and uninstall.
const mods = new ModsInstaller({
  run,
  claude: () => claudeBin,
  bundled: paths.bundledMods,
  folder: paths.modsDir,
  settings: paths.modsSettings,
  refused: paths.modsSettings
    ? null
    : "This test app keeps Claude Code's settings apart: set CLAUDE_CONFIG_DIR to try mods in it.",
  backupDir: paths.home,
  installedFile: join(paths.home, "mods-installed.json"),
});
let modsStatus: ModsStatus = MODS_OFF;
let modsReadAt = 0;
/** What of the mods settings.json has, read again at most every 30 s (it changes by hand too). */
function modsNow(fresh = false): ModsStatus {
  if (fresh || Date.now() - modsReadAt > 30_000) {
    modsStatus = mods.status();
    modsReadAt = Date.now();
  }
  return modsStatus;
}
/** Running sessions on older mods (or none, started before the install). */
const modsOffer = (sessions: Session[]) =>
  modsReloadOffer(sessions, deckHooks.modBeats(), modsNow().state === "installed", mods.installedAt());
/** Type /reload-plugins into each idle session the offer names, one after another. */
async function reloadMods(): Promise<CliResult> {
  const offer = latest ? modsOffer(latest.sessions) : null;
  const idle = (offer?.idle ?? []).flatMap((k) => latest?.sessions.find((s) => s.key === k) ?? []);
  if (!idle.length) return { ok: false, message: "No idle session runs older mods." };
  const failed: string[] = [];
  // Never relayed through master-agent: its message would not run the command.
  for (const s of idle) {
    const r = await sender.send(s, "/reload-plugins", false, { from: "Mods" });
    if (!r.ok) failed.push(r.message);
  }
  const done = idle.length - failed.length;
  return failed.length
    ? { ok: done > 0, message: `Reloading ${done} of ${idle.length}. ${failed.join("; ")}` }
    : { ok: true, message: `Reloading plugins in ${done} session${done === 1 ? "" : "s"}.` };
}
// The Dashboard's activity log (#183): <home>/activity.jsonl, read through activity:list only; never
// in AppState or the remote snapshot. Fed by the state callback (diffActivity) and the stores' hooks
// below, each through logActivity, so a failure there never breaks the callback or a store's write.
/** When this process started: what the state carries from caches read before it is not news. */
const processStart = Date.now();
const activity = new ActivityLog(join(paths.home, "activity.jsonl"), {
  onChange: () => emit(CH.activityChanged),
});
function logActivity(what: string, make: () => ActivityEvent | ActivityEvent[] | null): void {
  try {
    const e = make();
    for (const x of Array.isArray(e) ? e : e ? [e] : []) activity.add(x);
  } catch (err) {
    console.error(`activity: ${what}: ${String((err as Error)?.message ?? err).slice(0, 200)}`);
  }
}
/**
 * The release lines already logged (subjects), read from the log once, so a restart does not repeat
 * them. The log keeps 14 days: an offer still pending after that may be logged once more.
 */
let releasesSeen: Set<string> | null = null;
function logRelease(s: UpdateState): void {
  logActivity("release", () => releaseEvents(s, (releasesSeen ??= activity.subjects("release")), Date.now()));
}

// The user's notes. They leave this process two ways only: as answers of the notes handlers below,
// and in this change event (a note's NoteMeta: its title, 120-character preview, ticket, `link` (the
// session's key and name, a ticket) and `meeting` (id, title, time), to the window and to web tabs
// that subscribed; never the text). Sessions may add to them (pumpNoteRequests) but never read them.
// The activity log gets "a note was added" and the note's id only (noteEvent).
const notes = new NotesStore(join(paths.home, "notes"), {
  onChange: (c) => {
    emit(CH.notesChanged, c);
    logActivity("note", () => noteEvent(c, Date.now()));
  },
  repoOf: (repo) => fullRepo(repo),
});
// Side questions (Tools → BTW): asked through a forked `claude -p`, and `/btw` typed in a
// terminal, read from Claude Code's prompt history. Their own channels; never in AppState.
// Schedules (#140): sessions started on a timer, through startSession as New Claude session does.
// Their own channels; AppState carries only the session keys a run started (the list's chip).
const scheduler = new Scheduler(join(paths.home, "schedules.json"), {
  now: Date.now,
  // Nothing runs, ends or times out before the first session list.
  state: () =>
    sessionsLoaded && latest
      ? { sessions: latest.sessions, costBook: latest.costBook, allStats: latest.allStats }
      : null,
  start: async (r) => {
    const x = await startSession(r);
    return x.ok ? { ok: true, bgId: x.bgId } : x;
  },
  stop: (bgId) => stopBg(bgId),
  // The schedule's own switches first, then Settings → Notifications (its `schedule-run` row).
  notify: (n) =>
    notify([{ type: "schedule-run", title: n.title, body: n.body, target: n.sessionKey ? { sessionKey: n.sessionKey } : { schedules: true } }]),
  templateName: (id) => workflows().templates().find((t) => t.id === id)?.name ?? null,
  dirOk: (p) => {
    try {
      return statSync(p).isDirectory();
    } catch {
      return false;
    }
  },
  onChange: () => {
    emit(CH.schedChanged);
    sources.changed();
  },
  onRun: (r) => logActivity("schedule", () => runEvent(r, Date.now())),
});
const btwStore = new BtwStore(join(paths.home, "btw"), (ev) => emit(CH.btwEvent, ev));
const btwAsker = new BtwAsker(btwStore, () => claudeBin, env, paths.projectsDir);
const btwTerminal = new BtwTerminal(
  paths.claudeHistory,
  join(paths.home, "btw", "history-offset.json"),
  btwStore,
  (bgId) => sessionScreen(run, claudeBin, bgId),
);
function pollBtw(): void {
  const sessions = (latest?.sessions ?? []).map((s) => ({ key: s.key, sessionId: s.sessionId, bgId: s.kind === "background" ? s.bgId : null }));
  void btwTerminal.poll(sessions).catch((e) => console.error(`btw: ${String(e)}`));
}
/** owner/name of a folder's `origin` remote, by folder (cached for the run; one lookup per folder). */
const ORIGINS_MAX = 200;
const origins = new Map<string, string | null>();
const originLookups = new Map<string, Promise<string | null>>();
function originNow(cwd: string): Promise<string | null> {
  let p = originLookups.get(cwd);
  if (!p) {
    // ponytail: the oldest folder goes past ORIGINS_MAX (remote callers pass any cwd); an LRU if it ever matters.
    if (originLookups.size >= ORIGINS_MAX) {
      const old = originLookups.keys().next().value!;
      originLookups.delete(old);
      origins.delete(old);
    }
    p = run("git", ["remote", "get-url", "origin"], {
      cwd,
      timeoutMs: 5_000,
    }).then((r) => {
      const repo = r.code === 0 ? repoFromRemote(r.stdout) : null;
      origins.set(cwd, repo);
      return repo;
    });
    originLookups.set(cwd, p);
  }
  return p;
}
/** The same for the state build, which can't wait: the answer so far, the state rebuilt once it comes. */
function originOf(cwd: string): string | null {
  if (!originLookups.has(cwd)) void originNow(cwd).then(() => sources.changed());
  return origins.get(cwd) ?? null;
}
/**
 * The origin repository of each folder, for the Costs view's Hours: answered from the state's
 * lookups when they have it, else from git, four at a time, kept in a cache of its own so past
 * sessions' folders never push live ones out of `origins`. A folder that is gone is not asked.
 */
const hoursRepos = new Map<string, string | null>();
async function hoursOrigins(
  dirs: string[],
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const ask: string[] = [];
  for (const d of new Set(dirs)) {
    if (origins.has(d)) out.set(d, origins.get(d) ?? null);
    else if (hoursRepos.has(d)) out.set(d, hoursRepos.get(d) ?? null);
    else if (existsSync(d)) ask.push(d);
  }
  const POOL = 4;
  for (let i = 0; i < ask.length; i += POOL)
    await Promise.all(
      ask.slice(i, i + POOL).map(async (d) => {
        const r = await run("git", ["remote", "get-url", "origin"], {
          cwd: d,
          timeoutMs: 5_000,
        });
        const repo = r.code === 0 ? repoFromRemote(r.stdout) : null;
        // ponytail: past HOURS_REPOS_MAX folders the cache starts again; an LRU if it ever matters.
        if (hoursRepos.size >= HOURS_REPOS_MAX) hoursRepos.clear();
        hoursRepos.set(d, repo);
        out.set(d, repo);
      }),
    );
  return out;
}
const HOURS_REPOS_MAX = 2000;
/** A session's account: recorded at start, its spawn proposal's, its folder's repo, the primary. */
function accountOfSession(
  s: { sessionId: string; key: string; name: string },
  origin: string | null | undefined,
): string | null {
  return sessionAccount(
    {
      recorded: sessionAccounts.get(s),
      spawned:
        latest?.proposals.find(
          (p) => p.target.spawn?.name === s.name && p.target.spawn.account,
        )?.target.spawn?.account ?? null,
      origin,
    },
    getConfig(),
  );
}
/** `--settings` for a session as `account` (or `fallback()`'s); nothing with one account. */
function settingsFor(
  account: string | null | undefined,
  fallback: () => Promise<string | null>,
): ReturnType<typeof sessionSettings> {
  return sessionSettings(
    isMulti(getConfig()),
    (l) => accountEnv.settingsArgs(l),
    account,
    fallback,
  );
}
/** Start a session for an issue (the Start dialog, a browser, a phone): as its account with two or more. */
async function assignNow(
  given: AssignRequest,
): Promise<CliResult & { proposalId?: number }> {
  const cfg = getConfig();
  // The account it runs as: the one picked, else the code's repository's (a PR review: its PR's),
  // else the issue's. Its workspace is where the folder is looked for.
  const picked = given.account && cfg.accounts.some((a) => a.login === given.account) ? given.account : null;
  // With the card's board (the one the dialog names, else the loaded board that holds it), so a
  // repository no account lists starts as the account its card's calls use (`accountForCard`).
  const project = knownProject(given.project, cfg) ?? sources.boardOf(given.repo ?? null, given.issue);
  const as = picked ?? startAccount(given.repo ?? null, cfg, given.cwdRepo, project);
  // A PR review names its repository, not a folder: the CLI's resolver picks it.
  const req = await inRepoFolder(cli, given, isMulti(cfg) ? as : null);
  return assignAs(cli, req, {
    settings: (account) => settingsFor(account, async () => as),
    proposalAccount: (id) =>
      latest?.proposals.find((p) => p.id === id)?.target.spawn?.account ??
      null,
    expect: (name, login) => sessionAccounts.expect(name, login),
    owner: (id) => {
      const p = latest?.proposals.find((x) => x.id === id);
      return (p && latest ? sessionForProposal(p, latest.sessions)?.name : null) ?? null;
    },
  });
}
const ptys = new PtyManager(
  env,
  (channel, ...args) => emit(channel, ...args),
  () => claudeBin,
  () => join(paths.home, "installer"),
  () => builderDir(),
  (spec) =>
    ticketPane(paths.home, isMulti(getConfig()), spec, (l) =>
      accountEnv.settingsArgs(l),
    ),
  // As master: the primary, or gh's active account while the primary needs to log in again.
  () => {
    const s = accountEnv.settingsArgs(null);
    return s.ok ? s.args : [];
  },
  (spec) =>
    prReviewPane(paths.home, isMulti(getConfig()), spec, (l) =>
      accountEnv.settingsArgs(l),
    ),
  () => setupClaudeDir(paths.home),
);
// A pane keeps its screen mirror from the start only on a Mac with an approved browser (#192).
ptys.mirrors = () => (bridge?.browsers().length ?? 0) > 0;

/** Setup's "Let Claude do it": its helper's requests, answered here or by the Setup window. */
const setupPump = new SetupPump(() => setupClaudeDir(paths.home), {
  tools: async () => {
    const ids: SetupTool[] = ["claude", "gh", "python", "git", "jq"];
    const got = await Promise.all(ids.map((t) => setupTool(t)));
    return { ok: true, tools: Object.fromEntries(ids.map((t, i) => [t, got[i]])) };
  },
  accounts: async () => {
    const r = await ghAccounts();
    return {
      ok: true,
      accounts: r.accounts.map((a) => ({ login: a.login, active: a.active, ok: a.ok, projectScope: hasProjectScope(a) })),
      ...(r.error ? { error: r.error } : {}),
    };
  },
  // As the account's own token, read-only (as Setup's Repos & boards step); never gh's active account.
  discover: async (login) => {
    const r = await detectEnv(login, false, [], tokenEnv);
    return "error" in r ? { ok: false, message: r.error } : detectAllAs(r.env);
  },
});

/**
 * What an account can reach (`master config detect --all` with its env), for Setup's Repos & boards
 * and its Claude session. Test aid: MASTERDECK_DETECT_FIXTURE=<json> replaces the GitHub reads.
 */
async function detectAllAs(env: Record<string, string>): Promise<{ ok: true; data: unknown } | { ok: false; message: string }> {
  const fx = process.env.MASTERDECK_DETECT_FIXTURE;
  return fx ? { ok: true, data: JSON.parse(readFileSync(fx, "utf8")) } : cli.configDetectAll(env);
}

/** Keys of the sessions named `name` listed now (done ones too): a start into a tab never pulls those in (#171). */
function keysNamed(name: string): string[] {
  return (latest?.sessions ?? []).filter((s) => s.name === name).map((s) => s.key);
}

/**
 * A Claude session without a ticket: `claude --bg -n <name> [--model] [first message]` in a folder.
 * New Claude session (`CH.startClaude`) and Schedules (#140) start through it.
 */
async function startSession(raw: unknown): Promise<{ ok: true; message: string; bgId: string | null } | { ok: false; message: string }> {
  const o = (raw ?? {}) as {
    name?: unknown;
    cwd?: unknown;
    prompt?: unknown;
    model?: unknown;
    workflow?: unknown;
    mode?: unknown;
    account?: unknown;
    peers?: unknown;
    group?: unknown;
  };
  const mode =
    typeof o.mode === "string" &&
    ["plan", "acceptEdits", "auto", "manual"].includes(o.mode)
      ? o.mode
      : "";
  const name = typeof o.name === "string" ? o.name.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name))
    return {
      ok: false,
      message: "name: letters, digits, dot, dash and underscore",
    };
  if (latest?.sessions.some((s) => s.name === name && s.state !== "done"))
    return {
      ok: false,
      message: `a session named ${name} is already running`,
    };
  const cwd = typeof o.cwd === "string" ? o.cwd : "";
  if (!cwd || !existsSync(cwd) || !statSync(cwd).isDirectory())
    return { ok: false, message: "pick a folder that exists" };
  const prompt = typeof o.prompt === "string" ? o.prompt.trim() : "";
  // A message starting with "-" would read as a flag.
  if (prompt.startsWith("-"))
    return { ok: false, message: "the first message can't start with -" };
  const model =
    typeof o.model === "string" && /^[\w.[\]-]{1,80}$/.test(o.model)
      ? o.model
      : "";
  const as = await settingsFor(
    typeof o.account === "string" ? o.account : null,
    () =>
      originNow(cwd).then((origin) =>
        defaultAccount({ origin }, getConfig()),
      ),
  );
  if (!as.ok) return { ok: false, message: as.message };
  if (
    typeof o.workflow === "string" &&
    o.workflow &&
    o.workflow !== DEFAULT_TEMPLATE
  )
    workflows().setPending(name, o.workflow);
  const linked = livePeerKeys(o.peers);
  if (linked.length) peerStore.expect(name, linked);
  sessionGroups.expect(name, o.group, keysNamed(name));
  // A start that throws leaves no wait behind either (a later session of that name would take it).
  const r = await run(
    claudeBin,
    [
      "--bg",
      ...as.args,
      "-n",
      name,
      ...(model ? ["--model", model] : []),
      ...(mode ? ["--permission-mode", mode] : []),
      ...(prompt ? [prompt] : []),
    ],
    {
      cwd,
      timeoutMs: 60_000,
    },
  ).catch((e: unknown) => {
    sessionGroups.unexpect(name);
    throw e;
  });
  if (r.code !== 0) {
    sessionGroups.unexpect(name);
    return {
      ok: false,
      message: (r.stderr || r.stdout).trim().slice(0, 300),
    };
  }
  if (as.account) {
    // On disk at once when claude printed the bg id (a quit before the first claim keeps it).
    const bg = bgIdFromOutput(r.stdout);
    if (bg) sessionAccounts.set([bg], as.account);
    sessionAccounts.expect(name, as.account);
  }
  void sources.refreshAgents();
  return { ok: true, message: name, bgId: bgIdFromOutput(r.stdout) };
}

/** Session transitions, workflow steps…: each through the notifier, as its type (Settings → Notifications). */
function notify(events: NotifyEvent[]): void {
  for (const e of events.slice(0, 4))
    notifier.dispatch(e.type, { title: e.title, body: e.body, target: e.target });
}

const gh = makeGhRunner(run, paths.libDir, paths.python);
const github = new GitHub(run, gh);
const boardOps = new BoardOps(gh);
// Which account each of MasterDeck's own GitHub calls goes out as (two or more; with one, the three above).
const { forAccount, forRepo, forCard, forBoard, cardAccount, ghRouted, ghDirect, boardOps: boardOpsByRepo } = accountClients({
  config: getConfig,
  base: { gh, github, ops: boardOps },
  run,
  runEnv: (l) => accountEnv.runEnv(l),
  ghFor: (account) => makeGhRunner(run, paths.libDir, paths.python, process.platform, account),
  // A card of a repository no account lists goes out as the account whose board holds it.
  boardOf: (repo, number) => sources.boardOf(repo, number),
});
// The Assign popup's people: who can be assigned in the card's repository, read as that repository's account.
const assignableUsers = new AssignableUsers({
  // The same account `assignIssue` assigns a card of that repository as (`forCard`).
  read: (repo) => forCard(repo).github.assignableUsers(false, repo),
  config: getConfig,
  boardRepos: () => sources.boardRepos(),
  boardStamp: () => sources.boardStamp(),
});
// "Create a GitHub board" for an account that has none (the Board's hint). Every call goes out as
// that account; the confirmation is the Mac's own dialog, built from main's fresh read.
const boardCreator = new BoardCreator({
  config: getConfig,
  // forAccount answers an unknown login with the primary's runner; here that would create a board
  // as another account, so a login that is not connected (any more) fails the call instead.
  gh: accountGh(getConfig, (login) => forAccount(login).gh),
  ghLogins: async () => (await ghAccounts()).accounts,
  confirm: async (message, lines) => {
    if (!win) return false;
    const choice = await dialog.showMessageBox(win, {
      type: "question",
      buttons: ["Cancel", "Create board"],
      defaultId: 1,
      cancelId: 0,
      message,
      detail: lines.map((l) => `• ${l}`).join("\n"),
    });
    return choice.response === 1;
  },
  save: (patch) => cli.configSave(patch),
  refresh: () => {
    sources.loadConfig();
    void sources.refreshGithub(true);
  },
  // The column the Board shows now becomes the issue's Status on the new board; null (the run is
  // refused) while the account's issues are not loaded.
  columns: (login) => columnsOf(latest?.board, login),
  // To the Mac's own window only: a browser cannot start this, so it has nothing to follow.
  progress: (p) => win?.webContents.send(CH.boardCreateProgress, p),
});
// MasterDeck messages never mix with what the user is typing (#123): the core mod takes them
// without typing (deck/deliver/), else they are typed only into an empty prompt box, else held.
const heldStore = new HeldStore(join(paths.home, "held-messages.json"), () => sources.changed());
const modDelivery = new ModDelivery(join(paths.home, "deck"));
let beatsRead = 0;
let beatsNow: Record<string, ModBeat> = {};
/** The session's core mod takes messages (its heartbeat, read again at most every 5 s). */
function modDelivers(sessionId: string): boolean {
  if (Date.now() - beatsRead > 5_000) {
    beatsNow = deckHooks.modBeats();
    beatsRead = Date.now();
  }
  return !!beatsNow[sessionId]?.deliver;
}
const sender = new Sender(
  ptys,
  cli,
  env,
  () => claudeBin,
  (key) => latest?.sessions.find((x) => x.key === key),
  {
    held: heldStore,
    mod: modDelivery,
    modTakes: (s) => modDelivers(s.sessionId),
    log: (m) => console.error(m),
  },
);
const ops = new Ops(
  run,
  paths,
  () => claudeBin,
  ghRouted,
  () =>
    isMulti(getConfig()) ? getConfig().accounts.map((a) => a.email).filter(Boolean) : [],
  // Sessions also start in the other accounts' workspaces: Janitor, Remove and the + menu reach them.
  () => getConfig().accounts.flatMap((a) => (a.workspace ? [a.workspace] : [])),
);
// Board moves for linked sessions whose workflow keeps the `ticket` built-in (no global switch).
const boardFlow = new BoardFlow({
  ops: boardOpsByRepo,
  links: linkStore,
  // One batched light read per tick (≤ 50 PRs a query, ghc-cached); none while GitHub is paused.
  prStates: async (urls) =>
    sources.isGithubPaused()
      ? {}
      : prStatesFor((l) => forAccount(l || null).gh, getConfig(), urls),
  link: linkSession,
  // `master start`'s ticket starts: the user, as the session's account (else the card's; one account: gh's login).
  assignMe: async (t, account) => {
    const login = isMulti(getConfig()) ? (account ?? cardAccount(t.repo, t.number)) : (latest?.me ?? null);
    if (!login) return { ok: false, message: "who you are on GitHub is not known yet" };
    const r = await forCard(t.repo, t.number).github.assign(t, login, []);
    if (r.ok) sources.noteAssigned(t, login);
    return r;
  },
  builtinOn: (sid) => workflows().builtinsFor(sid).includes("ticket"),
  onMoved: (t, status) => sources.noteStatus(t, status),
  log: (m) => console.error(m),
  linkTriedFile: join(paths.home, "board-link-tried.json"),
  createdPrs: (sid) => sources.prsOpenedBy(sid),
  movedFile: join(paths.home, "board-moved.json"),
});
// The `linked` trigger's steps for links MasterDeck makes (no tt.sh link runs, so no hook fires).
const linkedSteps = new LinkedSteps({
  file: join(paths.home, "linked-steps.json"),
  markDir: tmpdir(),
  steps: (sid) => workflows().compiledFor(sid),
  send: (s, text) =>
    sender.send(
      s,
      text,
      latest?.master.kind === "attached" ||
        latest?.master.kind === "elsewhere",
      { from: "Workflow" },
    ),
  logRun: (sid, trigger, ids) => workflows().logRun(sid, trigger, ids),
  log: (m) => console.error(m),
});
// MasterDeck's PR watch: each open PR a session made (Settings → Sessions → Watch new PRs).
const prWatch = new PrWatch(join(paths.home, "pr-watch.json"), {
  gh,
  ghFor: (account) => forAccount(account ?? null).gh,
  paused: (o) => sources.isGithubPaused(o),
  send: (s, text) =>
    sender.send(
      s,
      text,
      latest?.master.kind === "attached" ||
        latest?.master.kind === "elsewhere",
      { from: "PR watch" },
    ),
  onChange: () => sources.changed(),
  ended: (url) => void sources.prEnded(url).catch(() => {}),
  ownPost: (key) => sources.ownPost(key),
  // A watch no session owns (#182): its PR tab's Review with Claude session, through Automate Review.
  review: {
    say: (w, text) => autoReview.say(watchTab(w), text),
    rereview: (w) => autoReview.rereview(watchTab(w), w.url),
    notify: (w, kind, head) => autoReview.watchNotice(watchTab(w), w.url, watchNoticeText(w, w.title ?? "", kind), head),
    stopped: (w) => autoReview.unwatch(w.account ?? null, w.url),
  },
});
/** The PR tab a manual watch was started from, as Automate Review knows tabs. */
function watchTab(w: { tabId?: string; tabName?: string; account?: string }) {
  return { tabId: w.tabId ?? "", name: w.tabName ?? "PRs", account: w.account ?? null };
}
// Monitors MasterDeck runs for sessions (Settings → Monitors run by: MasterDeck).
const watches = new Watches(
  join(paths.home, "watches.json"),
  env,
  (s, text) =>
    sender.send(
      s,
      text,
      latest?.master.kind === "attached" ||
        latest?.master.kind === "elsewhere",
      { from: "Monitor" },
    ),
  () => sources.changed(),
  // Settings → Notifications → Monitor event: one per monitor a minute at most.
  (w, lines) => {
    const s = latest?.sessions.find((x) => x.sessionId === w.sessionId);
    notifier.dispatch("monitor", {
      title: `${s?.name ?? "A session"}: ${w.description}`,
      body: lines[lines.length - 1].slice(0, 240),
      target: s ? { sessionKey: s.key } : {},
      coalesce: `monitor:${w.id}`,
    });
  },
);
/** Whether a review folder has a conversation to continue (`claude --continue`). */
function prReviewCanContinue(dir: string): boolean {
  try {
    return readdirSync(join(paths.projectsDir, dir.replace(/[^A-Za-z0-9]/g, "-"))).some((f) => f.endsWith(".jsonl"));
  } catch {
    return false;
  }
}
// Automate Review and Merge automatically (#157): the PR tabs' review sessions, fed by MasterDeck.
const autoReview = new AutoReview(join(paths.home, "auto-review.json"), {
  ghFor: (account) => forAccount(account).gh,
  paused: (o) => sources.isGithubPaused(o),
  scope: (account) => {
    const cfg = getConfig();
    const a = cfg.accounts.find((x) => x.login === account) ?? cfg.accounts.find((x) => x.primary);
    return { owner: a?.owner || cfg.owner || null, ownerType: a?.ownerType ?? cfg.ownerType };
  },
  panes: {
    live: (tab) => ptys.ids(`pr-review:${tab}:`).find((id) => ptys.isAlive(id)) ?? null,
    ready: (tab, id, sentAt) =>
      paneReady(readTurn(prReviewTurn(prReviewGuard(paths.home, tab))), sentAt, ptys.inputAt(id), ptys.tail(id, 3000), Date.now()),
    type: (id, text) => {
      ptys.write(id, text);
      setTimeout(() => ptys.write(id, "\r"), 150);
    },
    start: (tabId, tab, prompt) => {
      // The window's panel adopts it (state.autoReview.tabs[id].pane).
      let dir: string;
      try {
        dir = prReviewDir(paths.home, tabId);
      } catch (e) {
        return { error: (e as Error).message };
      }
      if (!prReviewDirOk(paths.home, dir)) return { error: "refusing a PR review folder that is a link" };
      const multi = isMulti(getConfig());
      if (multi && !tab.account) return { error: "the tab has no account" };
      const guard = prReviewGuard(paths.home, tabId);
      const post = prReviewPost(paths.home, tabId);
      const briefing = prReviewBriefing(tab.account ?? latest?.me ?? null, post);
      try {
        // The window's context (the picked PR) stays; a folder never set up gets one from the tab.
        if (existsSync(join(dir, "CLAUDE.md"))) writePrReviewFiles(dir, briefing, guard, post);
        else
          writePrReviewDir(
            dir,
            withBatch(tabId, prReviewContext({ tabId, tab: tab.name, ...(multi && tab.account ? { account: tab.account } : {}), filters: tab.filters }, latest?.teamPrs ?? [])),
            briefing,
            guard,
            post,
          );
      } catch (e) {
        return { error: (e as Error).message };
      }
      const id = `pr-review:${tabId}:auto${Date.now()}`;
      const r = ptys.open(
        id,
        { kind: "pr-review", resume: prReviewCanContinue(dir), tab: tabId, prompt, ...(multi && tab.account ? { account: tab.account } : {}) },
        0,
        0,
      );
      return r.ok ? { paneId: id } : { error: r.message ?? "could not start the review session" };
    },
  },
  writeQueue: (tabId, urls) => {
    try {
      writePrReviewAuto(prReviewGuard(paths.home, tabId), urls);
    } catch (e) {
      console.error(`auto review: ${String(e)}`);
    }
  },
  notify: (n) =>
    notifier.dispatch("auto-review", {
      title: n.title,
      body: n.body,
      url: n.url,
      target: { needsYou: true },
      click: () => void shell.openExternal(n.url),
    }),
  onChange: () => sources.changed(),
});
// Review selected (#176): the PR tabs' batches, reviewed by their review sessions in parallel.
const reviewBatch = new ReviewBatch(join(paths.home, "review-batch.json"), {
  logFile: (tabId) => prReviewBatchLog(prReviewGuard(paths.home, tabId)),
  writeBatch: (tabId, entries) => writePrReviewBatch(prReviewGuard(paths.home, tabId), entries),
  writeContext: (tabId, items) => writePrReviewContextBatch(prReviewDir(paths.home, tabId), prReviewBatch(items, latest?.teamPrs ?? [])),
  onChange: () => sources.changed(),
});
/** A context written whole carries the tab's batch (main's own, never the folder's). */
const withBatch = (tabId: string, ctx: PrReviewContext): PrReviewContext => ({ ...ctx, batch: prReviewBatch(reviewBatch.items(tabId), latest?.teamPrs ?? []) });
/**
 * The account a PR tab's review session works as: two or more accounts, the tab's own, connected
 * (a browser never moves a tab's session to another account); one, none (gh's active account).
 */
function reviewTabAccount(remote: boolean, cfg: Parameters<typeof isMulti>[0], tabId: string, want: unknown, what: string): { account?: string } | { error: string } {
  if (!isMulti(cfg)) return {};
  const w = typeof want === "string" ? want.toLowerCase() : "";
  const account = cfg.accounts.find((a) => a.login.toLowerCase() === w)?.login;
  if (!account) return { error: `refusing ${what} as an account that is not connected` };
  const held = prReviewFolderAccount(paths.home, tabId);
  if (remote && held && held.toLowerCase() !== account.toLowerCase()) return { error: `refusing ${what} as ${account}: that tab's session works as ${held}` };
  return { account };
}
function mtimeMs(p: string): number {
  try {
    return statSync(p).mtimeMs;
  } catch {
    return 0;
  }
}
/** Hook status in the UI, and whether MasterDeck's hook leaves /queue to the skill's hooks. */
function refreshHooks(): void {
  const h = hookStatus(paths.claudeSettings);
  sources.setHooks(h);
  if (process.platform !== "win32") deckHooks.setQueueOff(h.foreignQueue);
}
/** Monitor calls already answered (the hook removes its file once it read the answer). */
const answeredWatches = new Map<string, number>();
/** settings.json's mtime when queue-off was last worked out. */
let settingsSeen = 0;
/** Take over the Monitor calls the hook hands in, then give sessions what their monitors printed. */
function pumpWatches(): void {
  // A session's turn ended with a MasterDeck message held for it: its Stop hook gets it first (#123).
  deckHooks.setHeldMarks(sender.heldSessionIds());
  deckHooks.pumpQueue(undefined, undefined, {
    take: (sid) => sender.takeHeldFor(sid),
    delivered: (id) => sender.heldDelivered(id),
  });
  // Sessions adding to the notes (the masterdeck-notes skill's note.sh). They get the note's id back, never its text.
  pumpNoteRequests(deckHooks.dir, notes);
  // The queue skill's hooks installed by hand while MasterDeck runs: leave /queue to them now.
  const m = mtimeMs(paths.claudeSettings);
  if (m !== settingsSeen) {
    settingsSeen = m;
    refreshHooks();
  }
  const by = sources.getSettings().monitorsBy;
  const now = Date.now();
  for (const [id, at] of answeredWatches)
    if (now - at > 60_000) answeredWatches.delete(id);
  for (const r of deckHooks.watchRequests()) {
    // The hook gives up after 10s: a file older than that is left over (the hook was killed).
    const age = now - Number(r.id.split("-")[0]) * 1000;
    if (answeredWatches.has(r.id) || !(age < 20_000)) {
      if (!(age < 20_000)) deckHooks.answerWatch(r.id, null);
      continue;
    }
    answeredWatches.set(r.id, now);
    const req = parseWatchRequest(r.text);
    // Not ours to run (setting off, a WebSocket monitor, a bad file): Claude Code runs it.
    if (!req || by !== "masterdeck") {
      deckHooks.answerWatch(r.id, null);
      continue;
    }
    const { already } = watches.add(req);
    deckHooks.answerWatch(r.id, handedOver(req.description, already));
  }
  watches.deliver(latest?.sessions ?? []);
}
const summaries = new Summaries(
  run,
  () => claudeBin,
  join(paths.home, "summaries"),
  paths.projectsDir,
);
const deckHooks = new DeckHooks(paths.home, undefined, paths.config);
const peerStore = new PeerStore(join(paths.home, "session-peers.json"));
peerStore.load();
const sources = new Sources(
  paths,
  run,
  cli,
  (state) => {
    const prev = latest;
    latest = state;
    // Accounts changed (Setup saved, config edited): new tokens and settings files.
    if (accountsKeyOf(state.config) !== accountsKey) void refreshAccounts();
    // A session's account recorded just now is in the next state, not this one: ask for it (an
    // idle Mac gives no other for up to 12 s).
    if (sessionAccounts.claim(state.sessions)) sources.changed();
    // A past session resumes as the account it was started as (shown in the Start dialog).
    if (isMulti(state.config))
      for (const list of Object.values(state.pastSessions))
        for (const p of list)
          p.account = sessionAccounts.get({ sessionId: p.sessionId, key: p.sessionId.slice(0, 8) }) ?? undefined;
    // Each session's own workflow: copied the first time it shows up.
    if (process.platform !== "win32")
      try {
        workflows().snapshot(
          state.sessions.filter(
            (s) => s.name !== MASTER_NAME && s.state !== "done",
          ),
        );
      } catch (e) {
        console.error(`workflow copy: ${String(e)}`);
      }
    try {
      runFlowWatch(state);
    } catch (e) {
      console.error(`workflow watch: ${String(e)}`);
    }
    // The master session may send anything; the reports guard (hook.sh MasterReport) reads this.
    if (process.platform !== "win32" && sources.isHealthy("agents")) {
      const master = getConfig().masterName.trim().toLowerCase();
      deckHooks.setMasterSessions(
        state.sessions
          .filter((s) => s.name.toLowerCase() === master)
          .map((s) => s.sessionId),
      );
    }
    if (process.platform !== "win32" && sources.isHealthy("agents"))
      deckHooks.pruneLegacy(
        new Set(
          state.sessions
            .filter((s) => s.state !== "done")
            .map((s) => s.sessionId),
        ),
      );
    // MasterDeck's mods (mods/) read band/<id>.json and boards/<key>.json; the core writes mods/<id>.json.
    if (sources.isHealthy("agents")) {
      const live = state.sessions.filter((s) => s.state !== "done");
      const boardKeys = new Set<string>();
      for (const s of live) {
        const key = boardKeyOf(s, state.config);
        boardKeys.add(key);
        deckHooks.setBand(s.sessionId, bandFor(modBand(state, s, key), modOff.of(s.key)));
      }
      deckHooks.pruneBands(new Set(live.map((s) => s.sessionId)));
      modDelivery.prune(new Set(live.map((s) => s.sessionId)));
      // One board file per account a live session works as (masterdeck-board's /md-board).
      for (const key of boardKeys) deckHooks.setBoard(key, modBoard(state.board, key, state.config));
      deckHooks.pruneBoards(boardKeys);
      if (state.sessions.length) modOff.prune(new Set(state.sessions.map((s) => s.key)));
    }
    state.modOff = modOff.all();
    for (const [name, at] of hideCloneNamed) {
      const clone = state.sessions.find((s) => s.name === name && s.clonedFrom);
      if (clone) teamHidden.hide(clone.key, true);
      if (clone || Date.now() - at > 10 * 60_000) hideCloneNamed.delete(name);
    }
    if (sources.isHealthy("agents") && state.sessions.length) teamHidden.prune(new Set(state.sessions.map((s) => s.key)));
    state.teamHidden = teamHidden.all();
    if (myTeams) state.teams = myTeams;
    // Read-only share links (#214): the links and who watches now, never a key.
    const shares = shareBridge.views();
    if (shares.length) state.shares = shares;
    // Hand-overs (#215): offers to and from this account. A session started from one gets its ticket once it is listed.
    const ho = handovers.views();
    if (ho.incoming.length || ho.outgoing.length) state.handovers = ho;
    if (sources.isHealthy("agents")) handovers.onSessions(state.sessions);
    // Viewers hear what changed for their session, and links whose time is over end.
    shareBridge.refresh();
    // Done sessions are still listed, so a stopped one keeps its tab until it is removed. A session
    // started into a tab (#171) is put there before this state goes out.
    if (sources.isHealthy("agents") && state.sessions.length) {
      sessionGroups.claim(state.sessions);
      sessionGroups.prune(new Set(state.sessions.map((s) => s.key)));
      // A merged or closed shared PR ends; a session no longer listed leaves it.
      sharedPrs.prune(new Set(state.sessions.map((s) => s.key)), (url) => byPr(state.prLive, url)?.state ?? null);
    }
    state.sharedPrs = sharedPrs.views();
    deliverShared(state.sessions);
    state.sessionGroups = sessionGroups.all();
    state.held = heldViews(heldStore.list());
    const beats = deckHooks.modBeats();
    state.modLive = Object.fromEntries(
      state.sessions
        .filter((s) => beats[s.sessionId])
        .map((s) => {
          const b = beats[s.sessionId];
          return [s.key, { version: b.version, claude: b.claude, mods: b.mods }];
        }),
    );
    // Every mod any session reported, kept so Tools → Mods can list them all.
    let catalog = modCatalog.entries();
    for (const b of Object.values(beats)) catalog = mergeCatalog(catalog, b.mods) ?? catalog;
    if (catalog !== modCatalog.entries()) modCatalog.replace(catalog);
    state.modCatalog = catalog;
    // The rail's recording indicator (never in toRemoteSnapshot).
    state.meetingLive = meetings.live();
    state.schedRuns = scheduler.tags();
    state.mods = modsNow();
    // Both catch their own errors; board moves run at most every 30 s.
    void boardFlow.tick(state);
    try {
      prWatch.sync(
        state,
        (s) =>
          state.settings.watchPrs &&
          workflows().builtinsFor(s.sessionId).includes("pr-watch"),
        Date.now(),
        (url) => watchOwner(url, state),
        // A shared PR's running main session takes its watch (one that ended takes nothing).
        (url) => {
          const main = sharedPrs.list().find((p) => p.url === sharedPrUrl(url))?.main;
          return main && state.sessions.some((x) => x.key === main && x.state !== "done") ? main : null;
        },
      );
    } catch (e) {
      console.error(`PR watch: ${String(e)}`);
    }
    void linkedSteps.deliver(state.sessions);
    try {
      pumpLoopQueue(state);
    } catch (e) {
      console.error(`queue after a loop: ${String(e)}`);
    }
    emitState(state);
    resolveDeepLink();
    // The session list is in: commands that waited while MasterDeck was closed can run now.
    if (!sessionsLoaded && sources.isHealthy("agents")) {
      sessionsLoaded = true;
      // Schedules: what is due (or was missed while MasterDeck was closed) without waiting for the timer.
      if (!SMOKE) void scheduler.tick();
    }
    // The remote line must never break the state callback (notifications, badge, auto-open below).
    try {
      // Board presence: only from a real session list, or a failed read would tell the team everything stopped.
      if (sessionsLoaded && !sources.isHealthy("agents")) teamPresence.onUnknown();
      if (sessionsLoaded && sources.isHealthy("agents"))
        teamPresence.onEntries(
          presenceEntries({
            sessions: state.sessions,
            lastActivity: state.lastActivity,
            needsYou: new Set(state.inbox.open.flatMap((i) => (i.item.sessionKey ? [i.item.sessionKey] : []))),
            hidden: teamHidden.set(),
            primaryRepo: primaryRepo(state.config),
            primaryLogin: primaryLogin(state.config),
          }),
        );
    } catch (e) {
      console.error(`team presence: ${String(e)}`);
    }
    try {
      // Not before the session list: an empty one would wipe what the phone and web still show.
      if (sessionsLoaded) cloud?.push(toRemoteSnapshot(state, app.getVersion()));
    } catch (e) {
      console.error(`remote snapshot: ${String(e)}`);
    }
    try {
      if (
        // While waiting: dial once the list is in or the wait is over, and keep the reason current.
        (!remoteReady && remoteWaitSince !== null) ||
        state.settings.remoteEnabled !== prev?.settings.remoteEnabled
      )
        syncRemote();
    } catch (e) {
      console.error(`remote sync: ${String(e)}`);
    }
    notify(diffEvents(prev, state, focused));
    logActivity("state", () => diffActivity(prev, state, Date.now(), processStart));
    // Dock badge: the Needs-you count.
    if (state.settings.dockBadge) app.setBadgeCount(state.inbox.open.length);
    else if (prev?.settings.dockBadge) app.setBadgeCount(0);
    // Auto-open: a session that just blocked on a prompt gets its tab (not focused) and a dock bounce.
    const blocked = newlyNeedsInput(prev, state);
    if (blocked.length && state.settings.autoOpenNeedsInput) {
      for (const key of blocked) emit(CH.autoOpen, key);
      if (process.platform === "darwin" && !win?.isFocused())
        app.dock?.bounce("informational");
    }
    if (SMOKE && sources.isHealthy("agents") && sources.isHealthy("ledger")) {
      console.log(
        `SMOKE OK sessions=${state.sessions.length} issues=${state.issues.length} master=${state.master.kind}`,
      );
      app.exit(0);
    }
  },
  () => claudeBin,
  github,
  ghRouted,
  () => readGhCacheStatus(undefined, undefined, isMulti(getConfig())),
);
sources.setPeerStore(peerStore);
sources.setSharedPrs(sharedPrs);
/** Sessions a shared-PR message is being typed into. */
const sharingNow = new Set<string>();
/** Per session: no new message before this time (after a send, and after a failed one). */
const sharingWait = new Map<string, number>();
/**
 * Type what waits for each session on a shared PR (its roles, PRs it left) as one message once its
 * turn is over. ponytail: after a send the session's state comes from the next agents poll, so a
 * fixed 30 s pause keeps a second message out of the turn the first one started; an event from
 * the session's own hooks would be exact.
 */
function deliverShared(sessions: Session[]): void {
  const byKey = new Map<string, SharedOutbox[]>();
  for (const o of sharedPrs.outbox()) byKey.set(o.key, [...(byKey.get(o.key) ?? []), o]);
  for (const [key, items] of byKey) {
    if (sharingNow.has(key) || (sharingWait.get(key) ?? 0) > Date.now()) continue;
    const s = sessions.find((x) => x.key === key);
    if (!s || s.state === "done" || !canDeliver(s)) continue;
    const briefs = sources.sharedBriefsFor(key);
    const parts: SharedPart[] = [];
    const done: SharedOutbox[] = [];
    for (const o of items) {
      const ref = parsePrUrl(o.url);
      const b = briefs.find((x) => x.pr.url === o.url);
      if (o.kind === "left" && ref) parts.push({ kind: "left", pr: ref });
      // A role whose PR it left before it was told is dropped.
      else if (o.kind === "role" && b) parts.push({ kind: "role", brief: b.text });
      done.push(o);
    }
    if (!parts.length) {
      for (const o of done) sharedPrs.sent(o);
      continue;
    }
    sharingNow.add(key);
    sharingWait.set(key, Date.now() + 30_000);
    void sender
      .send(s, sharedMessage(parts), sendMasterUp(true, latest?.master.kind), { from: "Shared PR" })
      .then(
        (r) => {
          if (r.ok) for (const o of done) sharedPrs.sent(o);
          else {
            sharingWait.set(key, Date.now() + 60_000);
            console.error(`shared PR: could not tell ${s.name}: ${r.message}`);
          }
        },
        (e) => {
          sharingWait.set(key, Date.now() + 60_000);
          console.error(`shared PR: could not tell ${s.name}: ${String(e)}`);
        },
      )
      .finally(() => sharingNow.delete(key));
  }
}
/** Summarize a session from its transcript (the Summary panel's button and PeerSync). */
async function makeSummaryFor(key: string) {
  const s = latest?.sessions.find((x) => x.key === key);
  if (!s) return { ok: false as const, message: "session not found" };
  const f = sources.sessionFacts(s.sessionId, s.key);
  if (!f.transcript)
    return { ok: false as const, message: "no transcript for this session yet" };
  return summaries.make({
    sessionId: s.sessionId,
    name: s.name,
    transcript: f.transcript,
    cwd: f.cwd ?? s.cwd,
    issue: s.issue !== null ? ticketRef(s.issueRepo, s.issue) : null,
    prs: f.prs,
  });
}
// Linked sessions: a fresh summary on Stop, then a delta on each peer's next prompt.
const peerSync = new PeerSync({
  store: peerStore,
  sessions: () => latest?.sessions ?? [],
  facts: (k) => sources.peerFacts(k),
  summaryStale: (key) => {
    const s = latest?.sessions.find((x) => x.key === key);
    if (!s) return false;
    const summary = summaries.get(s.sessionId);
    const t = sources.sessionFacts(s.sessionId, s.key).transcript;
    const size = t && existsSync(t) ? statSync(t).size : 0;
    return !summary || size > summary.size;
  },
  makeSummary: makeSummaryFor,
  setDelta: (sid, json) => deckHooks.setDelta(sid, json),
  clearDelta: (sid) => deckHooks.clearDelta(sid),
  deltaPending: (sid) => deckHooks.hasDelta(sid),
  rewriteContext: () => sources.rewriteSessionContext(),
  hooksLive: () =>
    process.platform !== "win32" && deckHooksInstalled(paths.claudeSettings),
  deliver: (s, text) =>
    sender.send(s, text, sendMasterUp(true, latest?.master.kind), { from: "Linked sessions" }),
  auto: () => getConfig().peerSync?.auto !== false,
});
sources.onSessionStop((sid) => peerSync.onStop(sid));
// A session started with linked peers appeared: its context file and its peers' deltas follow.
sources.onPeersClaimed((keys) => peerSync.refreshAll(keys));
sources.setMasterAccount((s) => sessionAccounts.get(s));
sources.setAccountRunners({
  github: (login) => forAccount(login).github,
  // The current branch's PR (gh pr view in the folder): the folder's `origin` account, looked up first.
  ghForDir: (dir) =>
    isMulti(getConfig())
      ? async (args, opts) => forRepo(await originNow(dir)).gh(args, opts)
      : gh,
});
sources.setSessionAccount(
  (s) => accountOfSession(s, s.cwd ? originOf(s.cwd) : null),
  (s) => sessionAccounts.ghActive(s),
);
sources.setSuperseded(() => superseded.ids());
sources.setClones(clones);
// Meetings' Needs-you items: a small file of their own, read here (it asks macOS nothing).
const meetingNotices = new MeetingNotices(join(paths.home, "meeting-notices.json"), () => sources.changed());
sources.setMeetingNotices(() => meetingNotices.list());

/** Bring the window forward as it is (false when there is none). */
function showWindow(): boolean {
  if (!win) return false;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  return true;
}

/**
 * A masterdeck:// link waiting for the window and the session list (a link can start the app), or
 * a refused link's message waiting for the window.
 */
let pendingLink: { id: string; at: number } | { error: string } | null = null;
const LINK_WAIT_MS = 60_000;

/** A masterdeck:// link was opened: bring the app forward and, once the sessions are listed, open its session. */
function openDeepLink(raw: string): void {
  const link = parseDeepLink(raw);
  // Never a window of its own: until whenReady has made it (it awaits the login shell first) the
  // link waits in pendingLink, and the window is the one whenReady makes.
  if (showWindow() && process.platform === "darwin")
    // From a browser the app is in the background: a window brought forward alone stays behind it.
    app.focus({ steal: true });
  if (!link) console.error(`deep link refused: ${String(raw).slice(0, 200)}`);
  pendingLink = link
    ? { id: link.id, at: Date.now() }
    : { error: "That MasterDeck link is not one MasterDeck can open." };
  resolveDeepLink();
  setTimeout(resolveDeepLink, LINK_WAIT_MS + 1_000);
}

/** Tell the window why a link opened nothing (a toast; never the web app). */
function linkMissed(message: string): void {
  win?.webContents.send(CH.linkMissed, message);
}

/**
 * Open the waiting link's session once the window has loaded and `claude agents` has answered
 * (called from the state callback too). A link to no listed session asks: Resume (its conversation
 * found on disk) or New session; it never guesses another session.
 * Sent to the window only: a link opened on the Mac does not move a browser's view.
 */
function resolveDeepLink(): void {
  const p = pendingLink;
  if (!p || !win || win.webContents.isLoading()) return;
  if ("error" in p) {
    pendingLink = null;
    linkMissed(p.error);
    return;
  }
  const loaded = latest !== null && sources.isHealthy("agents");
  if (!loaded && Date.now() - p.at < LINK_WAIT_MS) return;
  pendingLink = null;
  const s = loaded ? findLinkedSession(latest?.sessions ?? [], p.id) : null;
  if (s) win.webContents.send(CH.focusSession, s.key);
  else if (loaded) {
    const t = sources.linkTarget(p.id, latest?.sessions ?? []);
    if (t.kind === "listed") win.webContents.send(CH.focusSession, t.key);
    else if (t.kind === "hidden")
      linkMissed("That session is running, but not in the session list (a builder or review session).");
    else {
      const offer: LinkOffer = { id: p.id, ended: t.kind === "ended" ? t.ended : null };
      win.webContents.send(CH.linkOffer, offer);
    }
  } else
    linkMissed("The session list did not load: open the link again in a moment.");
}

/** Bring the window forward, showing a Needs-you item (or a session, or the list). */
function reveal(target: NotifyEvent["target"]): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (target.itemId) emit(CH.showInboxItem, target.itemId);
  else if (target.sessionKey)
    emit(CH.focusSession, target.sessionKey);
  else if (target.schedules) emit(CH.showSchedules);
  else emit(CH.showNeedsYou);
}

/** Notifications still showing, kept so they are not garbage-collected before a click (macOS). */
const shown = new Set<Notification>();

/** The System notification channel: an Electron notification (on macOS with its button and reply field). */
function showSystem(note: Note): void {
  if (SMOKE || !Notification.isSupported()) return;
  const mac = process.platform === "darwin";
  const n = new Notification({
    title: note.title,
    body: note.body,
    silent: false,
    ...(mac && note.action
      ? { actions: [{ type: "button" as const, text: note.action.label }] }
      : {}),
    ...(mac && note.reply ? { hasReply: true, replyPlaceholder: "Reply…" } : {}),
  });
  n.on("click", () => (note.click ? note.click() : reveal(note.target)));
  n.on("action", () => note.action?.run());
  n.on("reply", (_e, text) => note.reply?.(text));
  // Kept until it closes, so its handlers are not garbage-collected before a click.
  n.on("close", () => shown.delete(n));
  shown.add(n);
  n.show();
}

// Events routed to Needs you (Settings → Notifications): a small file, read on every build.
const notices = new Notices(join(paths.home, "notices.json"), () => sources.changed());
sources.setNotices(() => notices.list());

/**
 * Mobile push (#223): the note goes to the server, which passes it to the account's phones. Nothing
 * is sent while no phone takes notifications (CloudSync knows), and `mobileNote` keeps on the Mac
 * what a phone may not see.
 */
function sendMobile(note: Note, type: NotifyTypeId | "test"): void {
  const entry = note.itemId ? sources.inbox.get(note.itemId) : undefined;
  // An item that is gone again by now has nothing to open.
  if (note.itemId && !entry) return;
  const item = entry?.item ?? null;
  const sessionKey = note.target.sessionKey ?? item?.sessionKey ?? undefined;
  // From Sources, not the last state: a new item is announced while its state is still being built.
  const menu = item?.kind === "menu" && item.sessionKey ? sources.menuFor(item.sessionKey) : undefined;
  const open = sources.inbox.view().open;
  const m = mobileNote({
    id: randomUUID(),
    type,
    title: note.title,
    body: note.body,
    sessionKey,
    url: note.url,
    item,
    permission: menu?.permission ?? null,
    badge: open.filter((e) => e.item.kind !== "meeting" && !isMeetingNotice(e.item)).length,
  });
  if (m) cloud?.sendNotify(m);
}

/** Every notification goes through here (#135; shared/notifications.ts has the types and channels). */
const notifier = new Notifier(() => sources.getSettings(), {
  system: showSystem,
  needsYou: (note, type) =>
    void notices.add({
      // The test shows as a plain item (its type always lists in Needs you).
      type: type === "test" ? "needs-you" : type,
      title: note.title,
      body: note.body,
      sessionKey: note.target.sessionKey ?? null,
      ...(note.url ? { url: note.url } : {}),
    }),
  mobile: sendMobile,
});

/**
 * A new Needs-you item's notification (Settings: "Notify me…"). Clicking it opens the item. On
 * macOS it can also act without opening the app: a button for the item's main action, a reply
 * field for a question; both go through the inbox like the cards do.
 */
function notifyItem(entry: Parameters<typeof inboxNotice>[0]): void {
  const n = inboxNotice(entry);
  if (!n) return;
  const id = entry.item.id;
  const type = typeOfKind(entry.item);
  // Its type's Needs-you cell off: no card to show, so a click opens the session (or the list).
  const target = itemTarget(sources.getSettings(), entry.item, n.target);
  const done = (r: CliResult) => {
    if (!r.ok)
      notifier.dispatch(type, { title: "Could not do that", body: r.message, target, itemId: id });
  };
  const act = n.action;
  notifier.dispatch(type, {
    title: n.title,
    body: n.body,
    target,
    itemId: id,
    action: act
      ? {
          label: act.label,
          run: () =>
            void sources.inbox
              .act(id, act.type, { by: "notification" }, runInboxAction)
              .then((r) => (sources.changed(), done(r))),
        }
      : undefined,
    reply: n.reply
      ? (text) =>
          void sources.inbox
            .act(id, "reply", { text, by: "notification" }, runInboxAction)
            .then((r) => (sources.changed(), done(r)))
      : undefined,
  });
}

// Needs you: a new item announces itself (the inbox's events; items there at startup stay quiet).
// A resolution is logged (not a dismissed one, nor an item the last run left that is gone at launch);
// the inbox resolves nothing while it is silent.
sources.inbox.on("event", (e) => {
  if (e.type === "added") notifyItem(e.entry);
  else if (e.type === "resolved") logActivity("inbox", () => inboxEvent(e.entry, Date.now(), processStart));
});

/** Answer the menu on a session's screen, if it is still the question the user saw. */
async function answerMenuFor(
  key: string,
  question: unknown,
  answer: unknown,
): Promise<CliResult> {
  const s = latest?.sessions.find((x) => x.key === key);
  if (!s) return { ok: false, message: "session not found" };
  // Questions MasterDeck's hook holds (AskUserQuestion): all answered at once, through the hook.
  const asked = latest?.menus[key]?.asked;
  if (asked && question === `asked:${asked.requestId}`) {
    const o = (answer ?? {}) as { answers?: unknown };
    const answers =
      o.answers && typeof o.answers === "object"
        ? (Object.fromEntries(
            Object.entries(o.answers as Record<string, unknown>).filter(
              ([, v]) => typeof v === "string",
            ),
          ) as Record<string, string>)
        : {};
    const r = sources.answerHookQuestions(asked.requestId, answers);
    return r.ok ? { ok: true, message: `${s.name}: answered` } : r;
  }
  // A permission MasterDeck's hook holds: answered through the hook, in any terminal, no keys.
  const held = latest?.menus[key]?.permission;
  if (
    held?.requestId &&
    typeof question === "string" &&
    question === `permission:${permissionKey(held)}`
  ) {
    const o = (answer ?? {}) as { picks?: unknown; text?: unknown };
    const n =
      Array.isArray(o.picks) &&
      o.picks.length === 1 &&
      typeof o.picks[0] === "number"
        ? o.picks[0]
        : -1;
    const r = sources.answerHookRequest(
      held.requestId,
      n,
      typeof o.text === "string" ? o.text.slice(0, 2000) : undefined,
    );
    return r.ok ? { ok: true, message: `${s.name}: ${r.message}` } : r;
  }
  // Read the screen again: answer only the question the user saw.
  const menu = await sources.readMenu(s);
  if (
    menu?.permission ||
    (typeof question === "string" && question.startsWith("permission:"))
  ) {
    if (
      !menu?.permission ||
      `permission:${permissionKey(menu.permission)}` !== question
    ) {
      void sources.pollMenus(true);
      return {
        ok: false,
        message: `${s.name}: the permission on its screen changed; look again`,
      };
    }
    const pick = (answer as { picks?: unknown } | null)?.picks;
    const n =
      Array.isArray(pick) && pick.length === 1 && typeof pick[0] === "number"
        ? pick[0]
        : -1;
    if (
      !Number.isInteger(n) ||
      n < 0 ||
      n >= menu.permission.options.length ||
      n > 8
    )
      return { ok: false, message: "no such option" };
    const r = await sender.answerMenu(s, [{ keys: String(n + 1), wait: 700 }]);
    void sources.pollMenus(true);
    return r.ok
      ? { ok: true, message: `${s.name}: ${menu.permission.options[n]}` }
      : r;
  }
  const now = menu?.question?.question ?? null;
  if (!menu || now !== (typeof question === "string" ? question : null)) {
    void sources.pollMenus(true);
    return {
      ok: false,
      message: `${s.name}: the question on its screen changed; look again`,
    };
  }
  let a: MenuAnswer | "submit" = "submit";
  if (answer !== "submit") {
    const o = (answer ?? {}) as { picks?: unknown; text?: unknown };
    a = {
      picks: Array.isArray(o.picks)
        ? o.picks.filter((p): p is number => typeof p === "number")
        : [],
      text: typeof o.text === "string" ? o.text.slice(0, 2000) : undefined,
    };
  }
  const steps = answerKeys(menu, a);
  if (typeof steps === "string") return { ok: false, message: steps };
  const r = await sender.answerMenu(s, steps);
  void sources.pollMenus(true);
  return r;
}

const remoteTokenFile = () => join(paths.home, "remote-token");
const REMOTE = remoteUrl(process.env);
const identityFile = () => join(paths.home, "account.json");
const browserStore = new BrowserStore(join(paths.home, "browsers.json"));
/** The Mac's browser key (Keychain); loaded once the app is ready. */
let macKey: Awaited<ReturnType<typeof loadMacKey>> = null;
/** The account the backend says this Mac belongs to (CloudSync welcome). */
let cloudUser: { id: string; email: string } | null = null;
let accountEmail: string | null = null;
/** Sign-out or another account: approved browsers belong to the old one (spec "Same account", RF1). */
function publishBrowsers(): void {
  const b = bridge!;
  sources.setBrowsers(
    b.browsers().map(({ id, name, approvedAt, connected, connectedAt, device }) => ({ id, name, approvedAt, connected, connectedAt, device })),
    b.requests(),
    b.warning(),
  );
}
/** DELETE /v1/browsers/:id with this Mac's device token: the hub then closes that browser with 4003. */
async function revokeBrowserRow(id: string): Promise<boolean> {
  const token = readToken(remoteTokenFile(), keychain);
  if (!token) return false;
  try {
    const r = await fetch(`${REMOTE}/v1/browsers/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    return r.ok;
  } catch {
    return false;
  }
}
function forgetBrowsers(): void {
  browserStore.wipe();
  bridge?.closeAll();
  // The links of the account that left go with it (#214).
  shareBridge.closeAll();
}
const account = new Account({
  baseUrl: REMOTE,
  fetch: (input, init) => fetch(input, init),
  openBrowser: (url) => void shell.openExternal(url),
  deviceName: hostname().replace(/\.local$/, "").slice(0, 80) || "Mac",
  saveToken: (t) => writeToken(remoteTokenFile(), t, keychain),
  readIdentity: () => {
    try {
      return parseIdentity(readFileSync(identityFile(), "utf8"));
    } catch {
      return null;
    }
  },
  saveIdentity: (id) => {
    // A failed write must throw so Account can undo the token and the device.
    if (id) writeFileSync(identityFile(), JSON.stringify(id));
    else
      try {
        rmSync(identityFile(), { force: true });
      } catch (e) {
        console.error("account.json", e);
      }
  },
  onChange: (s) => {
    const c = accountChange(accountEmail, s);
    if (c.forget) forgetBrowsers();
    accountEmail = c.email;
    sources.setAccount(s);
    syncRemote();
  },
});
{
  const s = account.state();
  accountEmail = s.kind === "signedIn" ? s.email : null;
}
sources.setAccount(account.state());
// The Mac's ends of the direct connections to browsers (#192): a hidden window with no UI, made when a
// browser first offers one. MASTERDECK_NO_DIRECT=1 leaves every browser on the relay.
let directWin: BrowserWindow | null = null;
const directWindow = new DirectWindow({
  create: () => {
    try {
      const w = new BrowserWindow({
        show: false,
        webPreferences: {
          preload: join(__dirname, "../preload/direct.js"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          backgroundThrottling: false,
        },
      });
      directWin = w;
      const gone = () => {
        if (directWin !== w) return;
        directWin = null;
        directWindow.gone();
      };
      w.on("closed", gone);
      w.webContents.on("render-process-gone", () => {
        gone();
        if (!w.isDestroyed()) w.destroy();
      });
      // It never opens a window or goes anywhere else.
      w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      w.webContents.on("will-navigate", (e) => e.preventDefault());
      void (process.env.ELECTRON_RENDERER_URL
        ? w.loadURL(`${process.env.ELECTRON_RENDERER_URL}/direct.html`)
        : w.loadFile(join(__dirname, "../renderer/direct.html"))
      ).catch(() => {
        // A page that cannot load leaves no window behind (a hidden one would keep the app from quitting).
        gone();
        if (!w.isDestroyed()) w.destroy();
      });
      return {
        send: (channel, cmd) => {
          if (!w.isDestroyed()) w.webContents.send(channel, cmd);
        },
        destroy: () => {
          if (directWin === w) directWin = null;
          if (!w.isDestroyed()) w.destroy();
        },
      };
    } catch (e) {
      console.log(`direct connections: no window: ${String(e)}`);
      return null;
    }
  },
  onEvent: (ev) => bridge?.directEvent(ev),
});
ipcMain.on(DIRECT_CH.ev, (e, m: DirectMsg) => {
  // Only from that window's own page.
  if (directWin && !directWin.isDestroyed() && e.sender === directWin.webContents) directWindow.onMessage(m);
});
bridge = new BrowserBridge({
  direct: process.env.MASTERDECK_NO_DIRECT === "1" ? undefined : directWindow,
  store: browserStore,
  paneLeft: (id) => {
    const back = macPanes.remoteGone(id);
    if (back) ptys.resize(id, back[0], back[1]);
  },
  key: () => macKey,
  account: () => {
    const s = account.state();
    return cloudUser && s.kind === "signedIn" && s.email === cloudUser.email
      ? { userId: cloudUser.id, email: cloudUser.email }
      : null;
  },
  send: (m) => cloud?.sendBrowser(m) ?? false,
  revokeRemote: (id) => revokeBrowserRow(id),
  call: (ch, a) => reg.call(ch, a),
  onChange: () => publishBrowsers(),
  hello: { appVersion: app.getVersion(), platform: process.platform, home: homedir() },
  log: (l) => console.log(l),
  logins: () => getConfig().accounts.map((a) => a.login),
  ticketAccount: (tab) => folderAccount(paths.home, tab),
  prReviewAccount: (tab) => prReviewFolderAccount(paths.home, tab),
});
/** Move a card to a column of its GitHub board: the Board's drag, the web app's, and the remote `card.move`. */
async function setCardStatus(issue: unknown, status: string): Promise<CliResult> {
  const t0 = asTicket(issue);
  if (!t0) return { ok: false, message: "bad issue" };
  // The card's board (the Board names it; a selected one only), else the loaded board that holds it.
  const project =
    knownProject((issue as { project?: unknown }).project, getConfig()) ?? sources.boardOf(t0.repo, t0.number);
  const t = { ...t0, project };
  // No board on its account: the columns are MasterDeck's own, there is nothing to write. Asked
  // of the card's account (`accountForCard`), never just of the repository's, and only when no
  // board holds the card: one on another account's board is moved there, as that account.
  if (!project && cardBoardless(t.repo, null, getConfig()))
    return { ok: false, message: "this account has no GitHub board; MasterDeck works out its columns" };
  // Moved as the account whose board holds the card (`forBoard`).
  const r = await boardOpsByRepo.setStatus(t, status);
  if (r.ok) sources.noteStatus(t, status);
  return r;
}

/** How much of a transcript's end `session.read` looks at. */
const READ_TAIL_BYTES = 8 * 1024 * 1024;
const remoteCommands = new RemoteCommands(
  {
    // No state before the first session list: a command is answered "still loading" (retried) while it
    // loads, and fails at once with the reason while `claude agents` fails.
    state: () => (sessionsLoaded ? latest : null),
    notLoaded: () => {
      const a = sources.sourceHealth("agents");
      return !sessionsLoaded && a.health === "error" ? `MasterDeck has no session list: ${agentsFailure(a.error)}` : null;
    },
    // remote = true: a client token is less trusted than the window (see runInboxAction).
    inboxAct: (id, type, payload) => inboxAct(id, type, payload, true),
    draftAssign: (t) => cli.draftAssign(t),
    startAssign: (req) => assignNow(req),
    stopBg,
    resume: (id, name, cwd) => resumeBg(id, name, cwd),
    // Never relayed through master-agent: remote text goes straight to the session or not at all.
    sendNow: (s, text) => sender.send(s, text, sendMasterUp(true, latest?.master.kind), { from: "Remote" }),
    queueEdit: (sessionId, edit) => {
      const { ok, message } = editQueue(sessionId, edit);
      return { ok, message };
    },
    setManualStatus: (key, status) => sources.setManualStatus(key, status),
    isMulti: () => isMulti(getConfig()),
    configLogins: () => getConfig().accounts.map((a) => a.login),
    moveCard: (t, status) => setCardStatus(t, status),
    // Read when asked, and only the file's end: a long session's transcript is hundreds of megabytes.
    readTurns: (s, turns) => {
      const path = sources.transcriptOf(s.sessionId);
      const tail = path ? readTail(path, READ_TAIL_BYTES) : null;
      if (!tail) return null;
      const lines = tail.text.split("\n");
      return sessionTurns(s.key, tail.fromStart ? lines : lines.slice(1), turns, !tail.fromStart);
    },
  },
  join(paths.home, "remote-done.json"),
);
let cloud: CloudSync | null = null;
let cloudKey = "";
/** True once `claude agents` has answered; until then remote commands are answered "still loading". */
let sessionsLoaded = false;
/** True once the line may be dialled: the session list is in, or `REMOTE_WAIT_MS` went by without it. */
let remoteReady = false;
/** While the line waits for the session list: when the wait began, the text shown, the timer that ends it. */
let remoteWaitSince: number | null = null;
let remoteWaitMessage: string | null = null;
let remoteWaitTimer: NodeJS.Timeout | null = null;

function deviceId(): string {
  const f = join(paths.home, "remote-device-id");
  try {
    const v = readFileSync(f, "utf8").trim();
    if (v) return v;
  } catch {
    // first run
  }
  const v = randomUUID();
  try {
    mkdirSync(paths.home, { recursive: true });
    writeFileSync(f, v);
  } catch (e) {
    console.error(`remote device id not saved, using one for this run: ${String(e)}`);
  }
  return v;
}

/** Start, restart or stop the line to the backend to match Settings → Remote and the token. */
function syncRemote(): void {
  const s = latest?.settings ?? sources.getSettings();
  const token = readToken(remoteTokenFile(), keychain);
  const url = REMOTE;
  const key = s.remoteEnabled && token ? `${url}\n${token}` : "";
  if (key && key === cloudKey) return;
  if (key && !remoteReady) {
    // Pending commands arrive on connect; running them before the sessions load would fail them.
    if (remoteWaitSince === null) {
      remoteWaitSince = Date.now();
      remoteWaitTimer = setTimeout(() => {
        remoteWaitTimer = null;
        syncRemote();
      }, REMOTE_WAIT_MS);
    }
    const agents = sources.sourceHealth("agents");
    const wait = remoteWait(agents.health, agents.error, Date.now() - remoteWaitSince);
    if (!wait.connect) {
      cloud?.stop();
      cloud = null;
      cloudKey = "";
      // Only on a change: setRemote emits a state, whose callback calls this again.
      if (wait.message !== remoteWaitMessage) {
        remoteWaitMessage = wait.message;
        sources.setRemote({ conn: "connecting", message: wait.message, lastSyncAt: null, hasToken: true });
      }
      return;
    }
    remoteReady = true;
    if (agents.health !== "ok")
      console.log(`remote: no session list after ${REMOTE_WAIT_MS / 1000} s (claude agents: ${agents.error ?? agents.health}); connecting anyway`);
  }
  if (remoteWaitTimer) clearTimeout(remoteWaitTimer);
  remoteWaitTimer = null;
  remoteWaitSince = null;
  remoteWaitMessage = null;
  cloud?.stop();
  cloud = null;
  cloudKey = key;
  // Another account, or none: nothing of the last one's teams stays.
  teamClient.forget();
  sources.setExternalItems([]);
  if (!key) {
    sources.setRemote(remoteStatusWhenOff(s, !!token));
    return;
  }
  cloud = new CloudSync({
    url,
    token: token!,
    deviceId: deviceId(),
    appVersion: app.getVersion(),
    platform: `${process.platform}-${process.arch}`,
    osVersion: release(),
    run: (cmd) => remoteCommands.run(cmd),
    onItems: (items) => sources.setExternalItems(items),
    onStatus: (st) => sources.setRemote({ ...st, hasToken: true }),
    onSignedOut: (m) => account.signedOutRemotely(m),
    log: (line) => console.log(line),
    macPublicKey: () => macKey?.publicKey ?? null,
    onBrowser: (m) => void bridge!.onServer(m).catch((e) => console.error(`browser bridge: ${String(e)}`)),
    onUser: (u) => {
      if (userChanged(cloudUser, u)) forgetBrowsers();
      cloudUser = u;
      publishBrowsers();
      // Links ended while the line was down are told to the server now.
      if (u) void shareBridge.flush().catch(() => undefined);
      // Hand-overs: this Mac's key is registered and the offers read at every connection.
      if (u) void handovers.connected();
      else handovers.forget();
    },
    // Channels only: approval requests survive a blip and complete after the reconnect.
    onDisconnect: () => {
      bridge!.dropChannels();
      shareBridge.dropChannels();
    },
    onShare: (m) => void shareBridge.onServer(m).catch((e) => console.error(`share bridge: ${String(e)}`)),
    onHandovers: () => void handovers.sync(),
    onClients: (c) => sources.setRemoteClients(c),
    onPhones: (n) => sources.setMobilePush(n),
    onTeams: (t) => {
      const was = JSON.stringify(myTeams);
      myTeams = t;
      teamPresence.onTeams(t);
      if (JSON.stringify(t) !== was) {
        teamClient.forget();
        sources.changed();
      }
    },
    onPresenceRetry: () => teamPresence.retry(),
  });
  cloud.start();
  if (latest && sessionsLoaded) cloud.push(toRemoteSnapshot(latest, app.getVersion()));
}

/** Stop a background session (no confirmation: callers ask first). */
async function stopBg(bgId: string): Promise<CliResult> {
  if (!isSafeBgId(bgId)) return { ok: false, message: "bad background id" };
  const r = await run(claudeBin, ["stop", bgId], { timeoutMs: 30_000 });
  // Read the session list now: a stopped session leaves the sidebar at once.
  await sources.refreshAgents();
  return r.code === 0
    ? { ok: true, message: "stopped" }
    : { ok: false, message: (r.stderr || r.stdout).trim() };
}

/** The inbox's act, shared by the window's IPC and the remote commands (`remote` = true). */
async function inboxAct(
  id: string,
  type: string,
  payload: Record<string, unknown>,
  remote = false,
): Promise<CliResult> {
  const r = await sources.inbox.act(id, type, payload, (item, t, p) =>
    runInboxAction(item, t, p, remote),
  );
  if (r.ok && type === "dismiss" && id.startsWith("ext-"))
    cloud?.dismissItem(id);
  sources.changed();
  return r;
}

/**
 * Open Claude there…: a tab in the Mac's window running `claude` in a folder Claude Code was never
 * allowed to work in, so the user answers its trust prompt. MasterDeck does not answer it, and
 * never writes Claude Code's own config.
 */
function openClaude(folder: unknown, remote: boolean): CliResult {
  const dir = claudeFolder(remote, folder);
  if (!dir.ok) return dir;
  if (!win) return { ok: false, message: "the MasterDeck window is not open" };
  // The window only: a browser has no tab for it.
  win.webContents.send(CH.openClaude, dir.cwd);
  return { ok: true, message: `opened claude in ${dir.cwd}` };
}

/**
 * Carry out an inbox item's action: the one path the Needs-you cards, notifications and (later) a
 * phone all use. The inbox has checked the item is still open; this checks the session is still in
 * a state where the action makes sense, then uses the same code as the rest of the app.
 */
async function runInboxAction(
  item: InboxItem,
  type: string,
  payload: Record<string, unknown>,
  /** From a remote client: never relayed through master-agent, and its text must pass noEscape. */
  remote = false,
): Promise<CliResult> {
  const masterUp = sendMasterUp(remote, latest?.master.kind);
  const d = item.detail;
  const owner = (): Session | undefined => {
    if (item.sessionKey)
      return latest?.sessions.find((x) => x.key === item.sessionKey);
    if (d.type === "proposal")
      return latest
        ? (sessionForProposal(d.proposal, latest.sessions) ?? undefined)
        : undefined;
    return undefined;
  };
  const text =
    typeof payload.text === "string" ? payload.text.slice(0, 20_000) : "";
  switch (type) {
    case "reply":
    case "option": {
      if (d.type === "external") {
        const answer = (
          type === "option" && typeof payload.text === "string"
            ? payload.text
            : text
        )
          .trim()
          .slice(0, 10_000);
        if (!answer) return { ok: false, message: "nothing to answer" };
        if (!externalAnswerAllowed(d.item, answer))
          return { ok: false, message: "answer with one of the options" };
        const by =
          typeof payload.by === "string" && payload.by
            ? payload.by.slice(0, 40)
            : "desktop";
        return cloud?.answerItem(item.id, answer, by)
          ? { ok: true, message: "answered" }
          : { ok: false, message: "not connected to the remote backend" };
      }
      const s = owner();
      if (!s) return { ok: false, message: "no live session to reply to" };
      const msg = type === "option" ? optionMessage(payload.key, text) : text;
      if (msg === null)
        return { ok: false, message: "an option key is 1-3 letters or digits" };
      if (!msg.trim()) return { ok: false, message: "nothing to send" };
      if (remote && !remoteTextAllowed(msg))
        return {
          ok: false,
          message:
            "remote text may not start with / or ! or contain control characters",
        };
      return sender.send(s, msg, masterUp, { from: "Needs you" });
    }
    case "menu":
      if (!item.sessionKey) return { ok: false, message: "no session" };
      return answerMenuFor(item.sessionKey, payload.question, payload.answer);
    case "continue":
    case "compact": {
      const s = owner();
      if (!s) return { ok: false, message: "no live session" };
      if (type === "continue" && s.state !== "idle")
        return { ok: false, message: `${s.name} is ${s.state}, not idle` };
      return sender.send(
        s,
        type === "continue" ? "continue" : "/compact",
        masterUp,
        { from: "Needs you" },
      );
    }
    case "approve":
    case "reject":
      if (d.type !== "proposal")
        return { ok: false, message: "not a proposal" };
      // Try again on a start that was held: the same proposal is spawned again (held → sent).
      if (type === "approve" && d.proposal.status === "held")
        return retryHeld(cli, d.proposal, {
          expect: (name, login) => {
            if (isMulti(getConfig())) sessionAccounts.expect(name, login);
          },
          owner: () => owner()?.name ?? null,
        });
      return type === "approve"
        ? cli.approve([d.proposal.id])
        : cli.reject([d.proposal.id]);
    case "reload":
      return d.type === "mods" ? reloadMods() : { ok: false, message: "not a mods item" };
    case "trust": {
      const held = d.type === "proposal" ? heldForTrust(d.proposal) : null;
      if (!held) return { ok: false, message: "not a start Claude Code refused" };
      return openClaude(held.folder, remote);
    }
    case "send": {
      if (d.type !== "offer") return { ok: false, message: "not a PR offer" };
      // master's own proposal: approving it lets master send it (and track it).
      if (d.offer.proposal) {
        const r = await cli.approve([d.offer.proposal.id]);
        return r.ok ? { ok: true, message: "approved; master sends it" } : r;
      }
      const s = owner();
      if (!s)
        return { ok: false, message: "no session owns this PR; start one" };
      const r = await sender.send(s, d.offer.message, masterUp, { from: "Needs you" });
      return r.ok ? { ok: true, message: `sent to ${s.name}` } : r;
    }
    case "loop-more": {
      if (d.type !== "loop") return { ok: false, message: "not a loop" };
      const s = owner();
      if (!s) return { ok: false, message: "no live session" };
      const r = loopStore.more(s.sessionId, d.loopId);
      if (!r.ok) return r;
      sources.pollLoops();
      return nudgeLoop(s.sessionId, r.name ?? "loop", remote);
    }
    case "loop-continue": {
      // A paused loop: the same fixed text as Run 5 more's nudge, typed only into an idle session.
      if (d.type !== "loop") return { ok: false, message: "not a loop" };
      const s = owner();
      if (!s) return { ok: false, message: "no live session" };
      const v = latest?.loops?.[s.sessionId]?.find((x) => x.id === d.loopId);
      if (v?.state !== "open") return { ok: false, message: "the loop is not running" };
      return nudgeLoop(s.sessionId, v.name, remote, "the session is working; the loop goes on at its next turn end");
    }
    case "loop-stop": {
      if (d.type !== "loop") return { ok: false, message: "not a loop" };
      const s = owner();
      if (!s) return { ok: false, message: "no live session" };
      const v = latest?.loops?.[s.sessionId]?.find((x) => x.id === d.loopId);
      // From a browser the web UI asked first; the window asks here.
      if (v && !remote && !(await confirmLoopStop(v.name)))
        return { ok: false, message: "cancelled" };
      const r = loopStore.stop(s.sessionId, d.loopId);
      if (r.ok) sources.pollLoops();
      return r;
    }
    case "open":
    case "rematch":
    case "retry": {
      // Meetings are the Mac's window only: a browser or a phone neither opens nor matches them.
      if (d.type !== "meeting") return { ok: false, message: `${type} is done in the window` };
      if (remote) return { ok: false, message: "Do this in MasterDeck on the Mac." };
      if (type === "open") {
        // The window opens the meeting itself; this marks the item seen, so it resolves.
        meetings.seen(d.meetingId);
        return { ok: true, message: "opened" };
      }
      const r = type === "rematch" ? await meetings.rematch({}, d.meetingId) : await meetings.retry({}, d.meetingId);
      return r.ok
        ? { ok: true, message: type === "rematch" ? "matching again" : "transcribing again" }
        : { ok: false, message: r.message };
    }
    case "login": {
      if (d.type !== "account")
        return { ok: false, message: "not a GitHub account item" };
      // gh's browser login opens a browser on the Mac: not from a phone or browser.
      if (remote)
        return {
          ok: false,
          message: `log in to GitHub on the Mac: run gh auth login for ${d.login}`,
        };
      emit(CH.ghLogin, d.login);
      return { ok: true, message: `opened gh auth login for ${d.login}` };
    }
    default:
      return { ok: false, message: `${type} is done in the window` };
  }
}

function statuslineOpts() {
  return {
    settingsPath: paths.claudeSettings,
    home: paths.home,
    scriptPath: paths.installedTee,
    python: paths.python,
  };
}

function installHook(): CliResult {
  try {
    mkdirSync(paths.home, { recursive: true });
    copyFileSync(paths.bundledTee, paths.installedTee);
  } catch (e) {
    return {
      ok: false,
      message: `could not copy the status line script: ${String(e)}`,
    };
  }
  const r = installStatusline(statuslineOpts());
  sources.statuslineInstalled = isInstalled(
    paths.claudeSettings,
    paths.installedTee,
  );
  return r;
}

/**
 * Link an existing session to an issue: MasterDeck's own ticket links (see linkTicket), then the
 * ticket moves to In Dev when the session's workflow keeps the `ticket` built-in.
 */
async function linkSession(
  raw: unknown,
  sessionId: string,
  cwd: string | null,
): Promise<CliResult> {
  const t = asTicket(raw);
  if (!t) return { ok: false, message: "bad issue" };
  if (!/^[0-9a-f-]{36}$/i.test(sessionId))
    return { ok: false, message: "bad session id" };
  const r = await linkTicket(
    {
      // The issue's board item is read, and moved, as the account whose board holds it.
      ops: { issueInfo: (tk) => forBoard(tk).ops.issueInfo(tk), move: boardOpsByRepo.move },
      link: (sid, tk, title, branch) => linkStore.link(sid, tk, title, branch),
      // A session MasterDeck parked in a main checkout is still on the branch it found there:
      // not its own, so not recorded. Any other session: as always.
      branch: async (dir) => {
        const s = latest?.sessions.find((x) => x.sessionId === sessionId) ?? null;
        const head = await run("git", ["-C", dir, "symbolic-ref", "--quiet", "--short", "HEAD"], { timeoutMs: 10_000 });
        // 0: a branch; 1: a detached HEAD; anything else (no repo, a timeout): not known.
        const now = head.code === 0 ? head.stdout.trim() || undefined : head.code === 1 ? null : undefined;
        return sources.ownsBranch(dir, s, now, false) ? branchKey(run, dir) : "";
      },
      moves: (sid) => workflows().builtinsFor(sid).includes("ticket"),
      mark: (sid, trigger) => sources.markReached(sid, trigger),
      reload: () => sources.reloadLinks(),
      noteStatus: (tk, s) => sources.noteStatus(tk, s),
      boardless: (tk) => repoBoardless(tk.repo, getConfig()),
      // An issue of a selected repository that no board holds (the Board's repository view shows these).
      offBoard: (tk) => offBoardOk(tk.repo, getConfig()),
    },
    t,
    sessionId,
    cwd,
  );
  if (r.ok) linkedSteps.queue(sessionId);
  return r;
}

/** Is `pid` a running claude process? Guards the stop against a pid reused by something else. */
async function isClaudePid(pid: number): Promise<boolean> {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  if (process.platform === "win32") {
    const r = await run(
      "tasklist",
      ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
      { timeoutMs: 10_000 },
    );
    const image = tasklistImage(r.stdout);
    return image !== null && isClaudeCommand(image);
  }
  const r = await run("ps", ["-p", String(pid), "-o", "comm="], {
    timeoutMs: 10_000,
  });
  return r.code === 0 && isClaudeCommand(r.stdout);
}

async function stopPid(pid: number): Promise<void> {
  if (process.platform === "win32")
    await run("taskkill", ["/PID", String(pid)], { timeoutMs: 10_000 });
  else {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
  for (let i = 0; i < 20 && (await isClaudePid(pid)); i++)
    await new Promise((r) => setTimeout(r, 250));
}

/**
 * Start a session that is running in another terminal here: resume its conversation as a
 * background session (then the tab attaches it). With `stopOther`, first stop the other copy,
 * but only when its pid really is a claude process.
 */
/** `claude --bg --resume <id>`: continue a stopped session in the background under the same id (resumeAs: no flags, so no copy). */
async function resumeBg(
  id: string,
  name: string,
  cwd: string | null,
  account: string | null = null,
  key: string | null = null,
  grantMaster = false,
): Promise<ResumeResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id))
    return { ok: false, message: "bad session id" };
  // As listed before the resume (see grantMaster below).
  const wasRows = sources.sessionsNow();
  const dir = cwd && existsSync(cwd) ? cwd : homedir();
  // Bare (`claude --bg --resume <id>`) unless the account must change: see resumeAs.
  const r = await resumeAs(resumeDeps(dir), {
    id,
    key,
    name,
    cwd: dir,
    account,
  });
  if (r.ok) {
    // master-agent resumed: the reports guard lets it send anything at once. Only for the window
    // (never a remote caller), and only when the session list names this id as the master.
    if (
      grantMaster &&
      process.platform !== "win32" &&
      isMasterSession(wasRows, id, getConfig().masterName)
    )
      deckHooks.addMasterSession(id);
    void sources.refreshAgents();
  }
  // The id it runs under, for the window to open it (#133): a copy's new one, else the woken one's.
  return r.ok
    ? {
        ok: true,
        message: name,
        key: bgIdFromOutput(r.stdout) ?? wokeFromOutput(r.stdout)?.id ?? null,
      }
    : r;
}

/**
 * Clone (#136): `claude --bg --resume <id> --fork-session -n <name>` in the session's folder, as its
 * account, with its model and permission mode when they can be validated. Not a copy: the original
 * keeps running and is never superseded. Ids and folder come from the session list, never the request.
 */
async function cloneSession(raw: unknown, remote: boolean): Promise<CliResult> {
  const o = (raw ?? {}) as Record<string, unknown>;
  const s =
    typeof o.key === "string"
      ? latest?.sessions.find((x) => x.key === o.key)
      : undefined;
  if (!s) return { ok: false, message: "that session is not listed" };
  const blocked = cloneBlock(s, !!latest?.menus[s.key]);
  if (blocked) return { ok: false, message: blocked };
  const transcript = sources.transcriptOf(s.sessionId);
  if (!transcript) return { ok: false, message: "It has no conversation yet." };
  const name = typeof o.name === "string" ? o.name.trim() : "";
  const bad = cloneNameError(name);
  if (bad) return { ok: false, message: bad };
  if (sources.sessionsNow()?.some((x) => x.name === name && x.state !== "done"))
    return { ok: false, message: `a session named ${name} is already running` };
  const first = checkFirstMessage(o.prompt, remote);
  if (!first.ok) return first;
  if (!s.cwd || !existsSync(s.cwd))
    return { ok: false, message: `its folder is gone: ${s.cwd || "(none)"}` };
  const as = await settingsFor(s.account ?? null, async () =>
    accountOfSession(s, await originNow(s.cwd)),
  );
  if (!as.ok) return { ok: false, message: as.message };
  const tail = readTail(transcript, 512 * 1024);
  const opts = tail
    ? cloneOptions(tail.text, tail.fromStart)
    : { model: null, permissionMode: null };
  // The folder's branch now: the clone takes that branch's PR only once it moved off it.
  const head = await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: s.cwd,
    timeoutMs: 10_000,
  });
  const branch =
    head.code === 0 && head.stdout.trim() && head.stdout.trim() !== "HEAD"
      ? head.stdout.trim()
      : null;
  const ticket = o.keepTicket === true ? sessionTicket(s) : null;
  const rec = {
    from: { key: s.key, name: s.name },
    at: Date.now(),
    branch,
    ...(ticket ? { ticket: { repo: ticket.repo, number: ticket.number } } : {}),
  };
  const r = await run(
    claudeBin,
    cloneArgs({
      sessionId: s.sessionId,
      name,
      settings: as.args,
      model: opts.model,
      permissionMode: opts.permissionMode,
      prompt: first.text,
    }),
    { cwd: s.cwd, timeoutMs: 60_000 },
  );
  if (r.code !== 0)
    return { ok: false, message: (r.stderr || r.stdout).trim().slice(0, 300) };
  const bg = bgIdFromOutput(r.stdout);
  if (bg) clones.add(bg, rec);
  else clones.expect(name, rec);
  // A clone of a session hidden from the team starts hidden (it may keep the ticket link).
  if (bg) teamHidden.carry(s.key, bg);
  else if (teamHidden.set().has(s.key)) hideCloneNamed.set(name, Date.now());
  if (as.account) {
    if (bg) sessionAccounts.set([bg], as.account);
    sessionAccounts.expect(name, as.account);
  }
  void sources.refreshAgents();
  return { ok: true, message: name };
}

/** What resumeAs needs: the account resolved as for any session, recorded in sessionAccounts. */
function resumeDeps(dir: string): Parameters<typeof resumeAs>[0] {
  return {
    run,
    claude: claudeBin,
    accounts: sessionAccounts,
    settings: settingsFor,
    accountOf: async (s) => accountOfSession(s, await originNow(dir)),
    multi: () => isMulti(getConfig()),
    live: () => sources.sessionsNow(),
    refresh: () => sources.refreshAgents(),
    copied: (old, copy) => {
      superseded.add([old.bgId, old.sessionId]);
      sources.noteCopy(old, copy);
      sessionGroups.carry(old.bgId, copy);
      teamHidden.carry(old.bgId, copy);
      sources.changed();
    },
  };
}

/** The Board's ticket sessions work here (one shared, or one per Board tab with two or more accounts; see ticketDirs.ts). */
const ticketRoot = () => join(paths.home, "ticket-builder");
let ticketPumping = false;
/** Create-with-Claude asks for a ticket: in each ticket folder, claim the request, create it as that folder's account, answer, log it. */
async function pumpTicketRequests(): Promise<void> {
  if (ticketPumping) return;
  ticketPumping = true;
  try {
    const cfg = getConfig();
    for (const dir of ticketDirs(paths.home, isMulti(cfg)))
      await pumpTicketDir(dir, (p, picked) =>
        // `account`: the tab's, so a tab without a board never puts a ticket on another account's.
        forAccount(ticketAccount(picked, p.repo || null, getConfig())).ops.create({ ...p, account: picked }),
      );
  } finally {
    ticketPumping = false;
  }
}
/** created.jsonl lines already seen, per ticket folder; the first read (launch) counts the old ones as seen. */
const ticketsSeen = new Map<string, number>();
let ticketsRead = false;
/** Tickets the Board's sessions created (a created.jsonl grew): refresh the board, and tell the page. */
function readCreatedTickets(): void {
  // Every folder, whatever the mode, so switching modes never re-announces old tickets.
  const fresh: string[] = [];
  for (const dir of [ticketRoot(), ...ticketDirs(paths.home, true)]) {
    const f = join(dir, "created.jsonl");
    let lines: string[];
    try {
      lines = readFileSync(f, "utf8").split("\n").filter(Boolean);
    } catch {
      continue;
    }
    const seen = ticketsSeen.get(f) ?? (ticketsRead ? 0 : lines.length);
    ticketsSeen.set(f, lines.length);
    if (lines.length > seen) fresh.push(...lines.slice(seen));
  }
  ticketsRead = true;
  const made = fresh.flatMap((l) => {
    try {
      const o = JSON.parse(l) as {
        ok?: boolean;
        url?: string;
        number?: number;
      };
      return o.ok && o.url ? [{ url: o.url, number: o.number ?? 0 }] : [];
    } catch {
      return [];
    }
  });
  if (!made.length) return;
  void sources.refreshGithub(true);
  emit(CH.ticketsCreated, made);
}

const repoMetaCache = new Map<
  string,
  {
    at: number;
    meta: { labels: string[]; milestones: string[]; assignees: string[] };
  }
>();

/** The Workflow window's builder session works here: its CLAUDE.md, current.json, drafts. */
const builderDir = () => join(paths.home, "workflow-builder");

/** The builder's latest draft, checked; null when there is none (or it was applied or discarded). */
let builderDraft: WorkflowDraft | null = null;
let draftSig = "";
const draftSkillsDir = () => join(builderDir(), "skills");
const draftMonitorsDir = () => join(builderDir(), "monitors");

/** The monitors a draft defines, each with its script (monitors/<id>.sh) read and syntax-checked. */
function draftMonitors(defs: MonitorDef[]): DraftMonitor[] {
  return defs.map((d) => {
    const path = join(draftMonitorsDir(), `${d.id}.sh`);
    let script: string | null = null;
    try {
      script = readFileSync(path, "utf8");
    } catch {
      /* not written */
    }
    let syntax: string | null = null;
    if (script !== null) {
      const r = spawnSync("bash", ["-n", path], {
        encoding: "utf8",
        timeout: 5000,
      });
      if (r.status !== 0) syntax = (r.stderr || "does not parse").trim();
    }
    return readDraftMonitor({ ...d, path }, script, syntax);
  });
}

/** The skills the builder wrote (skills/<name>/), each read and checked. */
function draftSkills(): DraftSkill[] {
  let dirs: string[] = [];
  try {
    dirs = readdirSync(draftSkillsDir(), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
  return dirs.map((name) => {
    const dir = join(draftSkillsDir(), name);
    let text: string | null = null;
    try {
      text = readFileSync(join(dir, "SKILL.md"), "utf8");
    } catch {
      /* none yet */
    }
    let files = 0;
    try {
      files = readdirSync(dir, { recursive: true }).length;
    } catch {
      /* gone */
    }
    return readDraftSkill(name, text, files);
  });
}

/** What changed in the builder's folder: the draft and its skills (names, times). */
function draftSignature(): string {
  const parts: string[] = [];
  try {
    parts.push(String(statSync(join(builderDir(), "draft.json")).mtimeMs));
  } catch {
    return "";
  }
  for (const dir of [draftSkillsDir(), draftMonitorsDir()])
    try {
      for (const e of readdirSync(dir, { recursive: true }).map(String).sort())
        parts.push(`${dir}/${e}:${statSync(join(dir, e)).mtimeMs}`);
    } catch {
      /* none */
    }
  return parts.join("|");
}

function readDraft(force = false): void {
  const f = join(builderDir(), "draft.json");
  const sig = draftSignature();
  if (!sig) {
    if (builderDraft) {
      builderDraft = null;
      emit(CH.workflowDraft, null);
    }
    draftSig = "";
    return;
  }
  if (sig === draftSig && !force) return;
  draftSig = sig;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(f, "utf8"));
  } catch (e) {
    // Mid-write, or not JSON: say so, for the builder to fix.
    writeFileSync(
      join(builderDir(), "check.json"),
      JSON.stringify(
        {
          ok: false,
          problems: [`draft.json is not valid JSON: ${String(e)}`],
          dropped: [],
          warnings: [],
          plans: [],
        },
        null,
        2,
      ) + "\n",
    );
    return;
  }
  const skills = draftSkills();
  const installed = listSkills(paths.skillsDir, dirname(paths.claudeSettings), [
    paths.masterWorkspace,
    ...ops.repos(),
  ]).map((x) => x.name);
  const norm = normalizeDraft(raw);
  const monitors = draftMonitors(norm.monitors);
  const check = checkDraft(raw, {
    library: workflows().triggers(),
    installedSkills: installed,
    skills,
    monitorLibrary: workflows().monitors(),
    monitors,
  });
  writeFileSync(
    join(builderDir(), "check.json"),
    JSON.stringify(check, null, 2) + "\n",
  );
  const { name, flow, triggers } = norm;
  builderDraft = {
    name,
    flow,
    triggers,
    skills,
    monitors,
    check,
    at: Date.now(),
  };
  emit(CH.workflowDraft, builderDraft);
}

/** Throw the builder's draft away: the workflow, its triggers and its skills (nothing was installed). */
function clearDraft(): void {
  for (const f of ["draft.json", "check.json"])
    try {
      unlinkSync(join(builderDir(), f));
    } catch {
      /* already gone */
    }
  rmSync(draftSkillsDir(), { recursive: true, force: true });
  rmSync(draftMonitorsDir(), { recursive: true, force: true });
  readDraft(true);
}

/** The workflows: the default, templates, and each session's copy (hooks in ~/.claude/settings.json). */
let workflowStore: WorkflowStore | null = null;
const workflows = () => (workflowStore ??= new WorkflowStore(paths.home));
/** Workflow loops (`workflows/loops/`): names and limits from each session's compiled workflow. */
const loopStore = new LoopStore(paths.home, (sid) =>
  workflows()
    .compiledFor(sid)
    .flatMap((s) => s.loops ?? []),
);
sources.setLoopStore(loopStore);

/**
 * Run 5 more's nudge (the Details action and the Needs-you one): MasterDeck's own fixed text, so
 * the loop's next round happens. Only an idle session gets it; a busy one meets the reopened loop
 * at its next turn end anyway.
 */
async function nudgeLoop(
  sessionId: string,
  name: string,
  remote: boolean,
  busy = "5 more iterations; the loop goes on at the next turn end",
): Promise<CliResult> {
  const s = latest?.sessions.find((x) => x.sessionId === sessionId);
  if (!s || s.state !== "idle") return { ok: true, message: busy };
  return sender.send(s, loopNudge(name), sendMasterUp(remote, latest?.master.kind), { from: "Loop" });
}
/**
 * Send next: the session's first queued prompt typed in as the user's (Queue tab, and the queue
 * after a loop closed on an idle session).
 */
async function sendNextQueued(s: Session): Promise<CliResult> {
  const next = shiftQueue(s.sessionId);
  if (next === null) return { ok: false, message: "the queue is empty" };
  const masterUp =
    latest?.master.kind === "attached" || latest?.master.kind === "elsewhere";
  const r = await sender.send(s, next, !!masterUp, { from: "Queue" });
  // Not sent: back to the front, so the Stop hook still runs it later.
  if (!r.ok) unshiftQueue(s.sessionId, next);
  return r;
}
/**
 * The queue after a loop (#82): the deck hook's Stop skipped the turn that closed the loop (it saw
 * the loop open), so a session left idle with prompts queued gets the next one here, once.
 */
const loopQueue = new LoopQueue();
function pumpLoopQueue(state: AppState): void {
  if (process.platform === "win32") return;
  for (const s of loopQueue.tick(
    state.loops,
    state.sessions,
    (sid) => (deckHooks.ownsQueue(sid) ? readQueue(sid).length : 0),
    (sid) => deckHooks.queueServedAt(sid),
    Date.now(),
  ))
    void sendNextQueued(s).then((r) => {
      if (!r.ok) console.error(`queue after a loop: ${r.message}`);
    });
}
/** The window's ask before Stop loop (Details, Needs you): a stopped loop cannot be given more. */
async function confirmLoopStop(name: string): Promise<boolean> {
  const choice = await dialog.showMessageBox(win!, {
    type: "warning",
    buttons: ["Cancel", "Stop loop"],
    defaultId: 0,
    cancelId: 0,
    message: `Stop the loop “${name}”?`,
    detail: "The session finishes its turn and the loop does not go on.",
  });
  return choice.response === 1;
}

/** The built-in workflows MasterDeck ships, into the templates (#104); a failure only logs. */
const seedWorkflows = () => {
  try {
    workflows().seedBuiltins();
  } catch (e) {
    console.error(`built-in workflows: ${String(e)}`);
  }
};

/** Put the trigger hooks in (or take them out when no workflow has a step). */
/**
 * Put the workflow hooks in: one per built-in trigger, and one per event the custom triggers use.
 * The custom trigger library is registered first, so compiling and the editor know it.
 */
const syncWorkflowHooks = () => {
  const customs = workflows().triggers();
  setCustomTriggers(customs);
  setMonitors(workflows().monitors());
  // The loop hook's script first, so its Stop hook entry never points at a missing file.
  try {
    workflows().setupLoopHook();
  } catch (e) {
    return { ok: false, message: `could not write the loop hook: ${String(e)}` };
  }
  return installWorkflowHooks(
    paths.claudeSettings,
    paths.home,
    paths.home,
    true,
    customs.map((c) => c.event),
  );
};

/** The needs-you and idle triggers: MasterDeck acts on them itself (notifications, a message). */
let watch: Record<string, WatchState> = {};
function runFlowWatch(state: AppState): void {
  const live = state.sessions.filter(
    (s) =>
      s.name !== MASTER_NAME && s.state !== "done" && s.state !== "suspended",
  );
  const r = flowActions(
    watch,
    live.map((s) => ({
      key: s.key,
      status: sessionStatus(
        s,
        state.prStage[s.key],
        attentionFor(s, state.proposals),
        state.manualStatus[s.key],
      ).key,
    })),
    (key) => {
      const s = live.find((x) => x.key === key);
      return s ? workflows().compiledFor(s.sessionId) : [];
    },
    Date.now(),
  );
  watch = r.next;
  const masterUp =
    state.master.kind === "attached" || state.master.kind === "elsewhere";
  for (const a of r.actions) {
    const s = live.find((x) => x.key === a.key);
    if (!s) continue;
    workflows().logRun(s.sessionId, a.trigger, [a.step]);
    notify(
      a.notify.map((body) => ({
        type: "workflow" as const,
        title: `${s.name}: workflow`,
        body,
        target: { sessionKey: s.key },
      })),
    );
    if (a.message)
      void sender
        .send(s, `Workflow step (idle): ${a.message}`, masterUp)
        .then((res) => {
          if (!res.ok)
            console.error(`workflow message to ${s.name}: ${res.message}`);
        });
  }
}

/** Which skills the user removed in the Skills popup. */
const skillsFile = () => join(paths.home, "skills.json");

function refreshSkills(): void {
  sources.setSkills(
    syncSkills(
      paths.bundledSkills,
      paths.skillsDir,
      app.getVersion(),
      readRemoved(skillsFile()),
    ).skills,
  );
}

async function startHere(o: {
  sessionId: string;
  name: string;
  cwd: string;
  pid: number | null;
  stopOther: boolean;
}): Promise<CliResult> {
  if (!/^[0-9a-f-]{36}$/i.test(o.sessionId))
    return { ok: false, message: "bad session id" };
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,99}$/.test(o.name))
    return { ok: false, message: `bad session name: ${o.name}` };
  if (o.stopOther && o.pid !== null) {
    if (!(await isClaudePid(o.pid)))
      return {
        ok: false,
        message: `pid ${o.pid} is not a running claude process; nothing was stopped`,
      };
    await stopPid(o.pid);
    if (await isClaudePid(o.pid))
      return {
        ok: false,
        message: `pid ${o.pid} did not stop; close it in its terminal and try again`,
      };
  }
  const cwd = o.cwd && existsSync(o.cwd) ? o.cwd : homedir();
  const r = await resumeAs(resumeDeps(cwd), {
    id: o.sessionId,
    key: null,
    name: o.name,
    cwd,
    account: null,
  });
  return r.ok
    ? { ok: true, message: r.stdout.trim().split("\n")[0] ?? "started" }
    : r;
}

/** Transcripts read for the History reader, by path and mtime; the last few are kept. */
const transcriptCache = new Map<
  string,
  { mtime: number; messages: TranscriptMessage[] }
>();
async function readTranscript(path: string): Promise<TranscriptMessage[]> {
  const st = statSync(path);
  const hit = transcriptCache.get(path);
  if (hit && hit.mtime === st.mtimeMs) return hit.messages;
  const text = await readFile(path, "utf8");
  const messages = transcriptMessages(text.split("\n"));
  transcriptCache.delete(path);
  transcriptCache.set(path, { mtime: st.mtimeMs, messages });
  while (transcriptCache.size > 3)
    transcriptCache.delete(transcriptCache.keys().next().value!);
  return messages;
}

/** Visualize (#189): items per answer. A web tab's must fit one bridge frame (~1 MB of JSON; an item is ~250 bytes). */
const VIZ_LOCAL_MAX = 20_000;
const VIZ_REMOTE_MAX = 1_500;
/** A web answer's size in characters of JSON: at three bytes a character still under the bridge's frame. */
const VIZ_REMOTE_CHARS = 250_000;
const vizIndex = new VizIndex(
  (sessionId) => sources.transcriptOf(sessionId),
  async (path, uuid) => {
    const w = transcriptWindow(await readTranscript(path), "", uuid, 24);
    return { messages: w.messages, focus: w.focus };
  },
  Date.now,
  () => rewindStore.list(),
);
/** Rewind (#200): the rewinds made from MasterDeck, for the timeline. */
const rewindStore = new RewindStore(join(paths.home, "rewinds.json"));

/** A listed session and the prompt of it to rewind to, with the files that would change; or why not. */
async function rewindPoint(key: unknown, uuid: unknown) {
  const s = typeof key === "string" ? latest?.sessions.find((x) => x.key === key) : undefined;
  if (!s || typeof uuid !== "string") return { ok: false as const, message: "That session is not listed." };
  const cp = await vizIndex.checkpoint(s.key, s.sessionId, uuid);
  if (!cp) return { ok: false as const, message: "The session can no longer go back to this prompt." };
  const files = cp.files ? await rewindFiles(run, cp.files, backupDir(cp.transcript, s.sessionId), s.cwd) : [];
  return { ok: true as const, s, cp, files };
}

async function rewindSession(key: unknown, uuid: unknown, mode: RewindMode, interrupt: boolean): Promise<RewindResult> {
  const p = await rewindPoint(key, uuid);
  if (!p.ok) return p;
  const { s, cp } = p;
  const r = await sender.rewind(s, { text: cp.text, at: cp.turn.start, since: cp.since }, cp.since[0] ?? null, mode, interrupt);
  if (!r.ok) return r;
  // An interrupted turn may have changed more files: compared again now that Claude Code put them back.
  const left = mode === "conversation" ? [] : (await rewindPoint(key, uuid).catch(() => null)) ?? null;
  const still = left && "ok" in left && left.ok ? left.files.map((f) => f.path) : [];
  rewindStore.add({
    id: randomUUID(),
    at: Date.now(),
    uuid: cp.turn.uuid,
    mode,
    files: mode === "conversation" ? [] : p.files.filter((f) => !still.includes(f.path)).flatMap((f) => (f.also ? [f.path, f.also] : [f.path])),
  });
  return still.length ? { ok: true, message: `${r.message} ${still.length === 1 ? "One file is" : `${still.length} files are`} not as before: ${still.slice(0, 3).join(", ")}` } : r;
}

async function openEditor(dir: string): Promise<CliResult> {
  return openInEditor(run, dir, join(paths.home, "editor-probe"), (p) =>
    shell.openPath(p),
  );
}

let masterStartingUntil = 0;

/**
 * Start master-agent in the background. Refused unless the session list is known to be current and
 * shows no master, and locked for 90 s after a start so a second click cannot start a second master
 * (two sessions named master-agent make the CLI refuse every write).
 */
async function startMaster(): Promise<CliResult> {
  if (!getConfig().masterEnabled)
    return {
      ok: false,
      message:
        "master-agent is turned off (Settings → Set up MasterDeck → Preferences)",
    };
  if (!sources.isHealthy("agents"))
    return {
      ok: false,
      message: "the session list is not loaded yet; try again in a few seconds",
    };
  if (latest && latest.master.kind !== "absent")
    return { ok: false, message: `master is already ${latest.master.kind}` };
  if (Date.now() < masterStartingUntil)
    return { ok: false, message: "master-agent is already starting" };
  masterStartingUntil = Date.now() + 90_000;
  // The primary account; master starts even when it needs to log in again (its sweeps read each
  // account with that account's own token, so its own env matters little).
  const as = isMulti(getConfig()) ? accountEnv.settingsArgs(null) : null;
  const asArgs = as?.ok ? as.args : [];
  const r = await run(claudeBin, ["--bg", ...asArgs, "-n", MASTER_NAME, "/master"], {
    cwd: paths.masterWorkspace,
    timeoutMs: 60_000,
  });
  if (r.code !== 0) masterStartingUntil = 0;
  else if (as?.ok && as.account) {
    // Recorded as the primary, so Needs you can tell a master-agent started without it (by hand,
    // or before a second account) and ask for a restart.
    const bg = bgIdFromOutput(r.stdout);
    if (bg) sessionAccounts.set([bg], as.account);
    sessionAccounts.expect(MASTER_NAME, as.account);
  }
  // The reports guard lets the master send anything: known at once, not at the next poll.
  if (r.code === 0 && process.platform !== "win32") {
    const bg = bgIdFromOutput(r.stdout);
    if (bg) deckHooks.addMasterSession(bg);
  }
  return r.code === 0
    ? { ok: true, message: r.stdout.trim() }
    : { ok: false, message: (r.stderr || r.stdout).trim() };
}

/** Folders live sessions work in (a worktree containing one is IN USE), from the main process's own state. */
function liveDirs(): string[] {
  const s = latest;
  if (!s) return [];
  const dirs: string[] = [];
  for (const x of s.sessions) {
    if (x.state === "done") continue;
    if (x.cwd) dirs.push(x.cwd);
    const cur = s.stats[x.sessionId]?.currentDir ?? s.tails[x.sessionId]?.cwd;
    if (cur) dirs.push(cur);
  }
  for (const g of Object.values(s.git)) dirs.push(g.dir);
  return dirs;
}

/**
 * The workspace and the repositories MasterDeck found in it (`Ops.repos()`): the + menu's and the
 * web app's folder pick, and the only folders a browser may choose for a ticket's session.
 */
function workspaceFolders(): string[] {
  const seen = new Set<string>();
  return [paths.masterWorkspace, ...ops.repos()]
    .filter((p) => typeof p === "string" && p && existsSync(p))
    .map((p) => resolve(p))
    .filter((p) => !seen.has(p) && seen.add(p));
}

function registerIpc(): void {
  reg.handle(CH.getState, (e) => {
    if (latest && isRemote(e)) return webState(latest);
    // The window now holds this state whole: its next part is what differs from it. (A state whose
    // callback failed before `emitState` would otherwise leave the two a state apart.)
    if (latest) {
      try {
        winState.next(latest);
      } catch (err) {
        console.error(`state parts: ${String(err)}`);
      }
    }
    return latest;
  });
  reg.handle(CH.approve, (_e, id: number) => cli.approve([id]));
  reg.handle(CH.reject, (_e, id: number) => cli.reject([id]));
  reg.handle(
    CH.draftAssign,
    (e, issue: unknown, title?: string, url?: string, cwd?: unknown, account?: unknown) => {
      const t = asTicket(issue);
      if (!t) return { ok: false, message: "bad issue" };
      // The window's must be a real folder; a browser's one of the folders MasterDeck found (its pick).
      const dir = chosenFolder(isRemote(e), cwd, isRemote(e) ? workspaceFolders() : []);
      // Another connected account (two or more): its workspace is looked in. Anything else is dropped.
      const as = isMulti(getConfig()) && getConfig().accounts.some((a) => a.login === account) ? (account as string) : undefined;
      return dir.ok ? cli.draftAssign(t, title, url, dir.cwd, as) : dir;
    },
  );
  reg.on(CH.setSprint, (_e, sprint: string) => sources.setSprint(sprint));
  reg.handle(CH.sendText, async (_e, key: string, text: string) => {
    const s = latest?.sessions.find((x) => x.key === key);
    if (!s) return { ok: false, message: "session not found" };
    const masterUp =
      latest?.master.kind === "attached" || latest?.master.kind === "elsewhere";
    return sender.send(s, text, !!masterUp, { from: "You" });
  });
  // Never relayed through master-agent for a browser (as every remote send).
  reg.handle(CH.heldSend, (e, id: unknown) =>
    typeof id === "string"
      ? sender.sendHeld(id, sendMasterUp(isRemote(e), latest?.master.kind))
      : { ok: false, message: "bad id" },
  );
  reg.handle(CH.heldDrop, (_e, id: unknown) =>
    typeof id === "string" ? sender.dropHeld(id) : { ok: false, message: "bad id" },
  );
  reg.handle(
    CH.answerMenu,
    (_e, key: string, question: string | null, answer: unknown) =>
      answerMenuFor(String(key), question, answer),
  );
  reg.handle(
    CH.inboxAct,
    async (e, id: unknown, type: unknown, payload: unknown) => {
      // The web app's actions run as the window's, as always; only opening Claude on the Mac is refused for it.
      const c = inboxActCall(isRemote(e), id, type, payload);
      return c.ok ? inboxAct(c.id, c.type, c.payload) : c;
    },
  );
  reg.handle(CH.queueList, (_e, sessionId: string) =>
    readQueue(String(sessionId)),
  );
  reg.handle(CH.queueEdit, (_e, sessionId: string, edit: QueueEdit) =>
    isQueueEdit(edit)
      ? editQueue(String(sessionId), edit)
      : { ok: false, message: "bad queue edit", items: [] },
  );
  reg.handle(CH.queueSendNext, async (_e, key: string) => {
    const s = latest?.sessions.find((x) => x.key === key);
    if (!s) return { ok: false, message: "session not found" };
    return sendNextQueued(s);
  });
  reg.handle(CH.getSettings, () => sources.getSettings());
  reg.handle(CH.setStatus, (_e, issue: unknown, status: string) => setCardStatus(issue, status));
  reg.handle(
    CH.standupCommits,
    (e, since: number, dirs: string[], until?: number) =>
      ops.standupCommits(
        since,
        [
          ...(isRemote(e)
            ? knownDirsOnly(dirs, [
                ...liveDirs(),
                ...(latest?.sessions ?? []).flatMap((x) => (x.cwd ? [x.cwd] : [])),
                ...ops.repos(),
              ])
            : dirs),
          ...ops.repos(),
        ],
        until,
      ),
  );
  reg.handle(CH.janitor, (_e, dirs: string[], force?: boolean) =>
    ops.janitor(dirs, force === true),
  );
  reg.handle(
    CH.removeWorktree,
    (_e, repo: string, path: string, force: boolean) =>
      ops.removeWorktree(repo, path, force, liveDirs()),
  );
  reg.handle(CH.removeSession, (_e, bgId: string) =>
    ops.removeSession(bgId),
  );
  reg.handle(CH.searchHistory, (_e, q: string) => ops.searchHistory(q));
  reg.handle(
    CH.historyTranscript,
    async (_e, p: unknown, query: unknown, focus: unknown) => {
      // A session transcript under ~/.claude/projects only; the renderer names it from a search hit.
      if (typeof p !== "string" || !p.endsWith(".jsonl")) return null;
      const full = resolve(p);
      if (!full.startsWith(resolve(paths.projectsDir) + sep)) return null;
      try {
        const all = await readTranscript(full);
        return transcriptWindow(
          all,
          typeof query === "string" ? query : "",
          typeof focus === "string" ? focus : null,
        );
      } catch {
        return null;
      }
    },
  );
  reg.handle(CH.templates, () => ops.templates());
  reg.handle(CH.saveTemplate, (_e, t: { name: string; text: string }) =>
    ops.saveTemplate(t),
  );
  reg.handle(CH.deleteTemplate, (_e, name: string) =>
    ops.deleteTemplate(name),
  );
  // A session's files and diffs: the folder is the listed session's own (sessionFileCall); a web
  // answer is cut to fit the bridge (webFit).
  const sessionFilesAt = (key: unknown, want?: { path?: unknown; base?: unknown }) =>
    sessionFileCall(latest?.sessions ?? [], key, want);
  const fit = <T extends FileList | FileRead | ChangeList | DiffRead>(remote: boolean, a: T): T => (remote ? webFit(a) : a);
  reg.handle(CH.filesList, async (e, key: unknown) => {
    const c = sessionFilesAt(key);
    return c.ok ? fit(isRemote(e), await sessionFiles.list(c.root)) : c;
  });
  reg.handle(CH.filesRead, async (e, key: unknown, path: unknown) => {
    const c = sessionFilesAt(key, { path });
    return c.ok ? fit(isRemote(e), await sessionFiles.read(c.root, c.path!)) : c;
  });
  reg.handle(CH.diffList, async (e, key: unknown, base: unknown) => {
    const c = sessionFilesAt(key, { base });
    return c.ok ? fit(isRemote(e), await sessionFiles.changes(c.root, c.base!)) : c;
  });
  reg.handle(CH.diffFile, async (e, key: unknown, path: unknown, base: unknown) => {
    const c = sessionFilesAt(key, { path, base });
    return c.ok ? fit(isRemote(e), await sessionFiles.fileDiff(c.root, c.path!, c.base!)) : c;
  });
  // Notes: the store checks every argument itself (ids, limits, characters).
  reg.handle(CH.notesList, () => notes.list());
  reg.handle(CH.notesGet, (_e, id: unknown) => notes.get(id));
  reg.handle(CH.notesSearch, (_e, query: unknown) => notes.search(query));
  reg.handle(CH.notesSave, (_e, input: unknown) => notes.save(input));
  reg.handle(CH.notesDelete, async (e, id: unknown, base?: unknown) => {
    const note = notes.get(id);
    if (!note) return notes.delete(id, base);
    // From a browser: the web UI asked first; no native dialog on the Mac.
    const choice = isRemote(e) ? { response: 1 } : await dialog.showMessageBox(win!, {
      type: "warning",
      buttons: ["Cancel", "Delete note"],
      defaultId: 0,
      cancelId: 0,
      message: note.ticket
        ? `Delete the note for ${note.ticket.repo}#${note.ticket.number}?`
        : `Delete "${note.title.trim() || "Untitled"}"?`,
      detail: "The note is removed from this Mac. This cannot be undone.",
    });
    if (choice.response !== 1) return { ok: false, message: "cancelled" };
    // `base` is checked after the dialog: an edit made while it was open is not deleted.
    return notes.delete(id, base);
  });
  // Schedules (#140). The web asked with webConfirm before a delete; the window asks here.
  reg.handle(CH.schedList, () => scheduler.list());
  // The Dashboard's Timeline (#183): activityAnswer checks the range (at most 31 days).
  // A web tab gets meetings without their titles (forRemote): meetings are the Mac's only.
  reg.handle(CH.activityList, (e, since: unknown, until: unknown) =>
    activityAnswer((s, u) => activity.list(s, u), since, until, isRemote(e)),
  );
  reg.handle(CH.schedSave, (_e, input: unknown) => scheduler.save(input));
  reg.handle(CH.schedEnable, (_e, id: unknown, on: unknown) =>
    typeof id === "string" ? scheduler.enable(id, on === true) : { ok: false, message: "no schedule" },
  );
  reg.handle(CH.schedRunNow, (_e, id: unknown) =>
    typeof id === "string" ? scheduler.runNow(id) : { ok: false, message: "no schedule" },
  );
  reg.handle(CH.schedDelete, async (e, id: unknown) => {
    const s = typeof id === "string" ? scheduler.list().schedules.find((x) => x.id === id) : undefined;
    if (!s) return { ok: false, message: "that schedule is gone" };
    const choice = isRemote(e) ? { response: 1 } : await dialog.showMessageBox(win!, {
      type: "warning",
      buttons: ["Cancel", "Delete schedule"],
      defaultId: 0,
      cancelId: 0,
      message: `Delete the schedule "${s.name.slice(0, 80)}"?`,
      detail: "It stops starting sessions and its run history goes. Sessions it started keep running.",
    });
    if (choice.response !== 1) return { ok: false, message: "cancelled" };
    return scheduler.delete(s.id);
  });
  // Meetings: the window's only (blocked on the web; each refuses a browser and any OS but macOS).
  reg.handle(CH.meetingsSetup, (e) => meetings.setup(e));
  reg.handle(CH.meetingsConsent, (e, agree: unknown) => meetings.consent(e, agree));
  reg.handle(CH.meetingsPermission, (e, kind: unknown) => meetings.permission(e, kind));
  reg.handle(CH.meetingsModel, (e, op: unknown, id: unknown) => meetings.model(e, op, id));
  reg.handle(CH.meetingsRestart, (e) => meetings.restart(e));
  reg.handle(CH.meetingsStart, (e, title: unknown) => meetings.start(e, title));
  reg.handle(CH.meetingsStop, (e) => meetings.stop(e));
  reg.handle(CH.meetingsPause, (e, paused: unknown) => meetings.pause(e, paused));
  reg.handle(CH.meetingsMicOff, (e, on: unknown) => meetings.micOff(e, on));
  reg.handle(CH.meetingsMuteCheck, (e) => meetings.muteCheck(e));
  reg.handle(CH.meetingsRetry, (e, id: unknown) => meetings.retry(e, id));
  reg.handle(CH.meetingsRematch, (e, id: unknown) => meetings.rematch(e, id));
  reg.handle(CH.meetingsList, (e, from: unknown, to: unknown) => meetings.list(e, from, to));
  reg.handle(CH.meetingsGet, (e, id: unknown) => meetings.get(e, id));
  reg.handle(CH.meetingsRename, (e, id: unknown, title: unknown) => meetings.rename(e, id, title));
  reg.handle(CH.meetingsDelete, (e, id: unknown) => meetings.delete(e, id));
  reg.handle(CH.meetingsDeleteAudio, (e, id: unknown) => meetings.deleteAudio(e, id));
  reg.handle(CH.meetingsExport, (e, id: unknown, kind: unknown) => meetings.export(e, id, kind));
  reg.handle(CH.meetingsJanitor, (e) => meetings.janitor(e));
  reg.handle(CH.meetingsClean, (e, req: unknown) => meetings.clean(e, req));
  reg.handle(CH.meetingsNotNow, (e) => meetings.notNow(e));
  // Side questions: the store and the asker check every argument (key, id, question).
  reg.handle(CH.btwList, (_e, key: unknown) => btwStore.list(key));
  reg.handle(CH.btwAsk, (_e, key: unknown, question: unknown) => {
    const s = latest?.sessions.find((x) => x.key === key);
    if (!s) return { ok: false, message: "session not found" };
    const model = latest?.tails[s.sessionId]?.model ?? null;
    return btwAsker.ask({ key: s.key, sessionId: s.sessionId, model }, question);
  });
  reg.handle(CH.btwStop, (_e, key: unknown, id: unknown) => btwAsker.stop(key, id));
  reg.handle(CH.btwRemove, (_e, key: unknown, id: unknown) => {
    // An answer still on its way is not removed: it would come back when it ends (Stop it first).
    const asking = btwStore.list(key).some((x) => x.id === id && x.status === "asking");
    if (asking) return false;
    return btwStore.remove(key, id);
  });
  // New ticket (Board): an issue created, put on the board with its status and sprint, by
  // BoardOps.create (the Board's Claude session asks for it through create-ticket.sh).
  reg.handle(CH.ticketCreate, async (_e, raw: unknown) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const str = (v: unknown, n: number) =>
      typeof v === "string" ? v.slice(0, n) : "";
    const list = (v: unknown) =>
      Array.isArray(v)
        ? v
            .filter((x): x is string => typeof x === "string" && !!x.trim())
            .slice(0, 20)
        : [];
    const title = str(o.title, 256).trim();
    if (!title) return { ok: false, message: "give it a title" };
    // The account picked in the dialog creates it (a connected one); else the repo's account.
    const res = await forAccount(
      ticketAccount(str(o.account, 100) || null, str(o.repo, 140) || null, getConfig()),
    ).ops.create({
      title,
      body: str(o.body, 60_000),
      repo: str(o.repo, 140) || undefined,
      project: str(o.project, 140) || undefined,
      status: str(o.status, 100) || undefined,
      assignees: list(o.assignees),
      labels: list(o.labels),
      milestone: str(o.milestone, 200) || undefined,
      sprint: str(o.sprint, 200) || undefined,
      sprintField: str(o.sprintField, 100) || undefined,
      dryRun: o.dryRun === true,
      account: str(o.account, 100) || null,
    });
    if (!res.ok)
      return {
        ok: false,
        message: `${res.error}${res.url ? `: ${res.url}` : ""}`,
        url: res.url,
      };
    if (!res.dryRun) void sources.refreshGithub(true);
    const extra = [
      res.status ? `in ${res.status}` : "",
      res.sprint
        ? `sprint ${res.sprint === "@current" ? "(current)" : res.sprint}`
        : "",
    ]
      .filter(Boolean)
      .join(", ");
    return {
      ok: true,
      message: res.dryRun
        ? "checked (dry run)"
        : `created #${res.number}${extra ? ` ${extra}` : ""}`,
      url: res.url,
      number: res.number,
    };
  });
  // Create with Claude (Board): the ticket session's folder gets the boards, the people, where
  // the + was clicked, and a create command it may run without asking.
  reg.handle(CH.ticketBuilderPrepare, (_e, ctx: unknown) => {
    const cfg = latest?.config;
    if (!cfg)
      return {
        ok: false,
        message: "the board is not loaded yet",
        canContinue: false,
      };
    // Two or more accounts: the tab's own folder (its session runs as the tab's account).
    let dir: string;
    try {
      dir = ticketBuilderDir(
        paths.home,
        (ctx as { tabId?: string } | null)?.tabId ?? null,
        isMulti(cfg),
      );
    } catch (e) {
      return { ok: false, message: (e as Error).message, canContinue: false };
    }
    if (!ticketDirOk(paths.home, dir))
      return { ok: false, message: "refusing a ticket builder folder that is a link", canContinue: false };
    mkdirSync(join(dir, ".claude"), { recursive: true });
    const script = join(dir, "create-ticket.sh");
    writeFileSync(script, ticketBuilderScript(dir));
    chmodSync(script, 0o755);
    // The Bash it may run unasked: the create command, and reading GitHub.
    writeFileSync(
      join(dir, ".claude", "settings.json"),
      JSON.stringify(
        {
          permissions: {
            allow: [
              "Bash(./create-ticket.sh:*)",
              `Bash(${script}:*)`,
              "Bash(gh issue view:*)",
              "Bash(gh issue list:*)",
              "Bash(gh label list:*)",
              "Bash(gh search issues:*)",
            ],
          },
        },
        null,
        2,
      ) + "\n",
    );
    const people = [
      ...new Set([
        ...(latest?.me ? [latest.me] : []),
        ...(latest?.board?.cards.flatMap((c) => c.assignees) ?? []),
      ]),
    ];
    writeFileSync(
      join(dir, "CLAUDE.md"),
      // The tab's account: one with no board gets only its own repositories, and no board.
      ticketContext(
        cfg,
        latest?.sprints ?? [],
        people,
        latest?.me ?? null,
        typeof (ctx as { account?: unknown } | null)?.account === "string"
          ? (ctx as { account: string }).account
          : null,
      ),
    );
    writeFileSync(
      join(dir, "context.json"),
      JSON.stringify(ctx ?? {}, null, 2) + "\n",
    );
    const proj = join(paths.projectsDir, dir.replace(/[^A-Za-z0-9]/g, "-"));
    let canContinue = false;
    try {
      canContinue = readdirSync(proj).some((f) => f.endsWith(".jsonl"));
    } catch {
      /* first time */
    }
    return { ok: true, message: "ready", canContinue };
  });
  // Review with Claude (Pull requests): the tab's folder gets the briefing, and the selected PR as
  // MasterDeck's own list has it (a browser names only the URL). `context: true`: only the context
  // changed (another PR picked, the filters), so the rest is left as written.
  reg.handle(CH.prReviewPrepare, (e, raw: unknown) => {
    const o = (raw ?? {}) as Partial<Record<keyof PrReviewRequest, unknown>>;
    const cfg = latest?.config;
    if (!cfg || !latest)
      return { ok: false, message: "the PRs are not loaded yet", canContinue: false };
    let dir: string;
    try {
      dir = prReviewDir(paths.home, typeof o.tabId === "string" ? o.tabId : null);
    } catch (err) {
      return { ok: false, message: (err as Error).message, canContinue: false };
    }
    if (!prReviewDirOk(paths.home, dir))
      return { ok: false, message: "refusing a PR review folder that is a link", canContinue: false };
    const who = reviewTabAccount(isRemote(e), cfg, o.tabId as string, o.account, "a PR review");
    if ("error" in who) return { ok: false, message: who.error, canContinue: false };
    const account = who.account;
    const ctx = withBatch(o.tabId as string, prReviewContext(
      {
        tabId: o.tabId as string,
        tab: typeof o.tab === "string" ? o.tab : "",
        ...(account ? { account } : {}),
        filters: o.filters as PrReviewRequest["filters"],
        ...(typeof o.url === "string" ? { url: o.url } : {}),
      },
      latest.teamPrs,
    ));
    const guard = prReviewGuard(paths.home, o.tabId as string);
    try {
      if (o.context === true && existsSync(join(dir, "CLAUDE.md"))) writePrReviewContext(dir, ctx, guard);
      else {
        const post = prReviewPost(paths.home, o.tabId as string);
        writePrReviewDir(dir, ctx, prReviewBriefing(account ?? latest.me ?? null, post), guard, post);
      }
    } catch (err) {
      return { ok: false, message: (err as Error).message, canContinue: false };
    }
    const canContinue = prReviewCanContinue(dir);
    return { ok: true, message: ctx.selected ? `reviewing ${ctx.selected.repo}#${ctx.selected.number}` : "ready", canContinue };
  });
  // Automate Review / Merge automatically for a PR tab (#157). Two or more accounts: the tab's own,
  // connected; a browser never moves a tab to another account, nor turns Merge automatically on.
  reg.handle(CH.autoReviewSet, (e, tabId: unknown, raw: unknown) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    // A browser's tabs are its own (same ids as the window's): only the window forgets a tab.
    if (o.forget === true && typeof tabId === "string") {
      if (isRemote(e)) return { ok: true, message: "kept" };
      autoReview.forget(tabId);
      prWatch.forgetTab(tabId);
      return { ok: true, message: "forgotten" };
    }
    const cfg = getConfig();
    let account: string | null = null;
    if (isMulti(cfg)) {
      const want = typeof o.account === "string" ? o.account.toLowerCase() : "";
      account = cfg.accounts.find((a) => a.login.toLowerCase() === want)?.login ?? null;
      if (!account) return { ok: false, message: "refusing Automate Review as an account that is not connected" };
      const held = typeof tabId === "string" ? prReviewFolderAccount(paths.home, tabId) : null;
      if (isRemote(e) && held && held.toLowerCase() !== account.toLowerCase())
        return { ok: false, message: `refusing Automate Review as ${account}: that tab's session works as ${held}` };
    }
    return autoReview.set(tabId, { ...o, account }, isRemote(e));
  });
  // Review selected (#176): the ticked PRs join the tab's batch, each looked up in MasterDeck's own
  // list of the tab's account (a browser names only URLs). The window types the answered line.
  const batchGate = (remote: boolean, tabId: unknown, want: unknown) => {
    const cfg = latest?.config;
    if (!cfg || !latest) return { error: "the PRs are not loaded yet" };
    let dir: string;
    try {
      dir = prReviewDir(paths.home, typeof tabId === "string" ? tabId : null);
    } catch (err) {
      return { error: (err as Error).message };
    }
    if (!prReviewDirOk(paths.home, dir)) return { error: "refusing a PR review folder that is a link" };
    const who = reviewTabAccount(remote, cfg, tabId as string, want, "a batch review");
    if ("error" in who) return who;
    return { prs: who.account ? prsForAccount(latest.teamPrs, who.account, primaryLogin(cfg)) : latest.teamPrs };
  };
  reg.handle(CH.reviewBatchAdd, (e, raw: unknown) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const g = batchGate(isRemote(e), o.tabId, o.account);
    return "error" in g ? { ok: false, message: g.error } : reviewBatch.add(o.tabId, o.urls, g.prs);
  });
  // A browser cancels a batch, never forgets a tab (its tabs are its own, with the window's ids).
  reg.handle(CH.reviewBatchCancel, (e, tabId: unknown, forget: unknown) => reviewBatch.cancel(tabId, forget === true && !isRemote(e)));
  reg.handle(CH.reviewBatchRetry, (e, tabId: unknown, url: unknown, account: unknown) => {
    const g = batchGate(isRemote(e), tabId, account);
    return "error" in g ? { ok: false, message: g.error } : reviewBatch.retry(tabId, url);
  });
  // Watch any PR (#182): the eye and the Watched PRs list, for a PR tab, as its account. A browser
  // asked with webConfirm before stopping a session's own watch; the window asks here.
  reg.handle(CH.prWatchSet, async (e, raw: unknown) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    if (typeof o.tabId !== "string" || !TICKET_TAB.test(o.tabId)) return { ok: false, message: "refusing a watch for a bad PR tab" };
    const tabId = o.tabId;
    const tabName = typeof o.tabName === "string" && o.tabName.trim() ? o.tabName.slice(0, 100) : "PRs";
    const cfg = getConfig();
    let account: string | null = null;
    if (isMulti(cfg)) {
      const want = typeof o.account === "string" ? o.account.toLowerCase() : "";
      account = cfg.accounts.find((a) => a.login.toLowerCase() === want)?.login ?? null;
      if (!account) return { ok: false, message: "refusing a watch as an account that is not connected" };
    }
    const acct = cfg.accounts.find((a) => a.login === account) ?? cfg.accounts.find((a) => a.primary);
    const primary = primaryRepoOf(typeof o.repo === "string" ? o.repo : "", acct?.owner || cfg.owner, acct?.issueRepo || cfg.issueRepo);
    const p = parsePrInput(typeof o.pr === "string" ? o.pr.slice(0, 500) : "", primary);
    if ("error" in p) return { ok: false, message: p.error };
    const rows = prWatch.rows(latest?.sessions ?? []);
    const row = rows.find((r) => r.url === p.url);
    if (o.on !== true) {
      if (!row) return { ok: true, message: "Not watched" };
      if (!row.manual && !isRemote(e)) {
        const choice = await dialog.showMessageBox(win!, {
          type: "warning",
          buttons: ["Cancel", "Stop watching"],
          defaultId: 0,
          cancelId: 0,
          message: `Stop watching ${row.repo}#${row.number}?`,
          detail: "MasterDeck watches it for its session. The session won't hear about new comments, reviews or conflicts on it, and the watch won't start again by itself.",
        });
        if (choice.response !== 1) return { ok: false, message: "cancelled" };
      }
      return prWatch.stop(`pr:${p.url}`) ? { ok: true, message: "Stopped" } : { ok: false, message: "Not watched" };
    }
    if (row) return { ok: true, reused: true, message: "Already watched" };
    // One read of the PR as the tab's account, past the cache: it exists, the account can read it, it is open.
    const r = await forAccount(account).gh(["api", "graphql", "-f", `query=${lightQuery([p.ref])}`], { force: true, timeoutMs: 30_000 });
    const l = ghHasData(r) ? parseLight(r.stdout, 1)[0] : null;
    if (!l) return { ok: false, message: watchReadError(ghErrorText(r) || r.stderr, p.ref) };
    if (l.state !== "OPEN") return { ok: false, message: `${p.ref.owner}/${p.ref.repo}#${p.ref.number} is ${l.state.toLowerCase() || "not open"}: nothing to watch` };
    const st = latest;
    return prWatch.start({ url: p.url, ...p.ref, tabId, tabName, account, title: l.title, head: l.head }, st ? watchOwner(p.url, st) : null);
  });
  // Labels, milestones and people who can be assigned in a repo (the New ticket dialog), cached a while.
  reg.handle(CH.ticketRepoMeta, async (_e, repo: unknown) => {
    if (
      typeof repo !== "string" ||
      !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo)
    )
      return { labels: [], milestones: [], assignees: [] };
    const hit = repoMetaCache.get(repo);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.meta;
    const lines = async (args: string[]) => {
      const r = await ghDirect(repo, args, { timeoutMs: 30_000 });
      return r.code === 0
        ? r.stdout
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean)
        : [];
    };
    const [labels, milestones, assignees] = await Promise.all([
      lines([
        "label",
        "list",
        "-R",
        repo,
        "--limit",
        "200",
        "--json",
        "name",
        "-q",
        ".[].name",
      ]),
      lines([
        "api",
        `repos/${repo}/milestones?state=open&per_page=100`,
        "-q",
        ".[].title",
      ]),
      lines(["api", `repos/${repo}/assignees?per_page=100`, "-q", ".[].login"]),
    ]);
    const meta = {
      labels: labels.sort((a, b) => a.localeCompare(b)),
      milestones,
      assignees: assignees.sort((a, b) => a.localeCompare(b)),
    };
    repoMetaCache.set(repo, { at: Date.now(), meta });
    return meta;
  });
  // The + menu: the workspace and its repos, to open a terminal or a session in.
  reg.handle(CH.workspaceRepos, () =>
    workspaceFolders().map((p) => ({ name: basename(p), path: p })),
  );
  // A Claude session without a ticket (startSession).
  reg.handle(CH.startClaude, async (_e, raw: unknown) => {
    const r = await startSession(raw);
    return r.ok ? { ok: true, message: r.message } : r;
  });
  reg.handle(
    CH.resumeSession,
    (e, id: string, name: string, cwd: string | null, account?: unknown) =>
      resumeBg(
        id,
        name,
        cwd,
        typeof account === "string" && account ? account : null,
        null,
        !isRemote(e),
      ),
  );
  reg.handle(CH.cloneSession, (e, raw: unknown) => cloneSession(raw, isRemote(e)));
  // A new session's account for a folder (its origin remote's account, else the primary).
  reg.handle(CH.accountFor, async (_e, cwd: unknown) =>
    typeof cwd === "string" && cwd && isMulti(getConfig())
      ? defaultAccount({ origin: await originNow(cwd) }, getConfig())
      : null,
  );
  // Open to the web: startClaude already tells a browser whether a folder exists.
  reg.handle(CH.folderExists, (_e, p: unknown) => {
    if (typeof p !== "string" || p.length > 4096 || !isAbsolute(p)) return false;
    try {
      return statSync(p).isDirectory();
    } catch {
      return false;
    }
  });
  reg.handle(CH.resumeStopped, () => sources.resumeStopped());
  reg.handle(CH.tokensByDay, (_e, ids: unknown) =>
    sources.tokensByDay(Array.isArray(ids) ? ids : []),
  );
  // Working hours (issue #64) stay on this Mac: DECK_ACCESS blocks both, and main refuses a remote call too.
  reg.handle(CH.hoursActivity, async (e, ids: unknown, since: unknown) => {
    if (isRemote(e)) return {};
    const raw = await sources.hoursActivity(
      Array.isArray(ids) ? ids : [],
      typeof since === "number" && Number.isFinite(since) ? since : 0,
    );
    // Only sessions with no recorded account need their folder's origin.
    const recorded = new Map(
      Object.entries(raw).map(([id, a]) => [
        id,
        sessionAccounts.get({ sessionId: id, key: a.key }),
      ]),
    );
    const repos = await hoursOrigins(
      Object.entries(raw)
        .filter(([id, a]) => !recorded.get(id) && a.cwd)
        .map(([, a]) => a.cwd!),
    );
    const out: Record<string, SessionActivity> = {};
    for (const [id, a] of Object.entries(raw))
      out[id] = {
        spans: a.spans,
        account: hoursAccount(
          {
            recorded: recorded.get(id) ?? null,
            origin: a.cwd ? (repos.get(a.cwd) ?? null) : null,
            ticket: a.ticket,
          },
          getConfig(),
        ),
      };
    return out;
  });
  reg.handle(CH.hoursExport, async (e, csv: unknown, name: unknown) => {
    if (isRemote(e) || typeof csv !== "string" || csv.length > 5_000_000)
      return null;
    const file =
      typeof name === "string" && /^[\w.-]{1,80}\.csv$/.test(name)
        ? name
        : "hours.csv";
    const r = await dialog.showSaveDialog(win!, {
      defaultPath: join(app.getPath("downloads"), file),
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (r.canceled || !r.filePath) return null;
    await writeFile(r.filePath, csv);
    return r.filePath;
  });
  reg.handle(CH.dismissStopped, () => sources.dismissStopped());
  reg.handle(CH.setSettings, (e, s: unknown) => {
    const cur = sources.getSettings();
    // The meetings consent and sound check change only through meetings:*; a browser changes no meetings setting.
    const saved = sources.setSettings(
      keepMeetings(isRemote(e) ? remoteSettings(s, cur) : s, cur.meetings, isRemote(e)),
    );
    // Your microphone (follow / always) applies to a recording running now.
    meetings.settingsChanged();
    // Another update channel checks again; automatic downloads switched on take a waiting offer.
    updater?.settingsChanged(cur, saved);
    return saved;
  });
  // Settings → Notifications: a browser may ask too (it only shows a notification on the Mac).
  reg.handle(CH.notifyTest, () => {
    const to = notifier.test();
    const names = to.map((c) => CHANNELS.find((d) => d.id === c)?.label ?? c);
    return { ok: true, message: `Sent to ${names.join(" and ")}` };
  });
  // In-app updates: the Mac's window only (DECK_ACCESS blocks them; refused here too: updateHandlers).
  const upd = updateHandlers(() => updater, restartToUpdate);
  reg.handle(CH.updateState, (e) => upd.state(isRemote(e)));
  reg.handle(CH.updateCheck, (e) => upd.check(isRemote(e)));
  reg.handle(CH.updateDownload, (e) => upd.download(isRemote(e)));
  reg.handle(CH.updateRestart, (e) => upd.restart(isRemote(e)));
  reg.handle(CH.updateLater, (e) => upd.later(isRemote(e)));
  reg.handle(CH.watchStop, (_e, id: unknown) =>
    typeof id === "string"
      ? id.startsWith("pr:")
        ? prWatch.stop(id)
        : id.startsWith("review:")
          ? autoReview.stop(id)
          : watches.stop(id)
      : false,
  );
  reg.handle(CH.watchEvents, (_e, id: unknown) =>
    typeof id === "string" && id.length <= 300
      ? id.startsWith("pr:")
        ? prWatch.events(id)
        : id.startsWith("review:")
          ? autoReview.events(id)
          : watches.events(id)
      : [],
  );
  reg.handle(CH.startHere, (_e, o: Parameters<typeof startHere>[0]) =>
    startHere(o),
  );
  reg.handle(CH.prSummary, (_e, url: string, project?: unknown) =>
    // A PR of a repository no account lists: as the account whose board holds the card it was opened
    // from (`project`), else a board that holds a card of that repository.
    forCard(prRepo(String(url)), undefined, knownProject(project, getConfig())).github.prSummary(url),
  );
  reg.handle(CH.prDetail, (_e, url: unknown, fresh?: unknown) =>
    typeof url === "string" && parsePrUrl(url)
      ? forCard(prRepo(url)).github.prDetail(url, fresh === true)
      : { ok: false, message: "not a PR URL" },
  );
  // Only the workspace from Setup: + Shell opens there, and nothing else should be switched.
  reg.handle(CH.shellPrepare, (_e, dir: unknown) =>
    typeof dir === "string" && dir && dir === getConfig().workspace
      ? toDefaultBranch(run, dir)
      : { ok: true, message: null },
  );
  reg.handle(CH.ticketMemory, (_e, ticket: unknown) => {
    const t = asTicket(ticket);
    return t ? sources.ticketMemory(t) : [];
  });
  reg.handle(CH.issueBody, (_e, ticket: unknown) => {
    const t = asTicket(ticket);
    return t
      ? forCard(t.repo, t.number).github.issueBody(t)
      : { ok: false, message: "bad ticket" };
  });
  reg.handle(CH.issueSubIssues, (_e, ticket: unknown) => {
    const t = asTicket(ticket);
    return t
      ? forCard(t.repo, t.number).github.subIssues(t)
      : { ok: false, message: "bad ticket" };
  });
  // The Assign popup's people: the card's repository's, read as that repository's account (also
  // from the web: a read; the repository is checked in AssignableUsers.get).
  reg.handle(CH.assignableUsers, (_e, repo: unknown) => assignableUsers.get(repo));
  reg.handle(
    CH.assignIssue,
    async (_e, issue: unknown, login: string, current: string[]) => {
      const t = asTicket(issue);
      if (!t) return { ok: false, message: "bad issue" };
      const r = await forCard(t.repo, t.number).github.assign(t, login, current);
      if (r.ok) sources.noteAssigned(t, login);
      return r;
    },
  );
  // The Start dialog's "Create worktree": only from the Mac's own window (a folder on this Mac).
  reg.handle(CH.worktreeInfo, (e, cwd: unknown) => {
    const dir = worktreeFolder(isRemote(e), cwd);
    return dir.ok ? worktreeInfo(run, dir.cwd) : dir;
  });
  reg.handle(CH.worktreeCreate, (e, cwd: unknown, branch: unknown, base: unknown) => {
    const dir = worktreeFolder(isRemote(e), cwd);
    return dir.ok ? createWorktree(run, dir.cwd, branch, base) : dir;
  });
  reg.handle(CH.assign, (_e, given: AssignRequest) => {
    // Only a mode the Start dialog offers: the web reaches this handler too.
    const req: AssignRequest = { ...given, permissionMode: isPermissionMode(given?.permissionMode) && given.permissionMode ? given.permissionMode : undefined };
    // The template picked in the Start dialog: the new session copies it instead of the default.
    if (
      typeof req?.workflow === "string" &&
      req.workflow !== DEFAULT_TEMPLATE &&
      typeof req.name === "string"
    )
      workflows().setPending(req.name, req.workflow);
    const peers = livePeerKeys(given?.peers);
    if (peers.length && typeof req.name === "string") peerStore.expect(req.name, peers);
    if (typeof req.name !== "string") return assignNow(req);
    const name = req.name;
    sessionGroups.expect(name, given?.group, keysNamed(name));
    return assignNow(req).then(
      (r) => {
        if (!r.ok) sessionGroups.unexpect(name);
        return r;
      },
      (e: unknown) => {
        sessionGroups.unexpect(name);
        throw e;
      },
    );
  });
  reg.handle(CH.defaultModel, () => configuredModel(paths.claudeSettings));
  // The Refresh buttons: fetch from GitHub even when the shared gh cache has an answer.
  reg.handle(CH.refresh, async () => {
    await refreshAccounts();
    return sources.refreshGithub(true, true);
  });
  reg.handle(CH.boardRefresh, () => sources.refreshGithub(true, true));
  reg.handle(CH.setupCheck, () => setupCheck());
  reg.handle(CH.setupTool, (_e, tool: SetupTool) => setupTool(tool));
  reg.handle(CH.ghAccounts, () => ghAccounts());
  // Setup's "Let Claude do it" (the Mac's window only: blocked in DECK_ACCESS, refused here too).
  reg.handle(CH.setupClaudePrepare, (e) => {
    if (isRemote(e)) return { ok: false, message: "set up with Claude on the Mac" };
    try {
      setupPump.reset();
      prepareSetupDir(setupClaudeDir(paths.home), process.platform);
      return { ok: true, message: "" };
    } catch (err) {
      return { ok: false, message: `could not prepare Claude's folder: ${(err as Error).message}` };
    }
  });
  reg.handle(CH.setupClaudePoll, (e, known: unknown) =>
    isRemote(e)
      ? { requests: [], found: {} }
      : setupPump.poll(Array.isArray(known) ? known.filter((k): k is string => typeof k === "string") : []),
  );
  reg.handle(CH.setupClaudeAnswer, (e, id: unknown, answer: unknown) =>
    !isRemote(e) && typeof id === "string" && setupPump.answer(id, answer),
  );
  // Setup: a newly connected account's commit identity (GitHub name, noreply email; editable there).
  reg.handle(CH.ghUser, async (_e, login: unknown) => {
    if (typeof login !== "string" || !GH_LOGIN.test(login))
      return { name: "", email: "" };
    const tok = await tokenEnv(login);
    const env = tok && { ...tok, GHC_ACCOUNT: login };
    // No token: no read at all (never gh's active account); a token for another login is ignored.
    const got = env
      ? parseGhUser((await run("gh", ["api", "user"], { env, timeoutMs: 20_000 })).stdout)
      : null;
    const u = got && got.login.toLowerCase() === login.toLowerCase() ? got : null;
    return { name: u?.name ?? login, email: noreplyEmail(login, u?.id ?? null) };
  });
  reg.handle(CH.ghOwners, async () => {
    // Straight to gh, not the shared cache (no account here).
    const [user, orgs] = await Promise.all([
      run("gh", ["api", "user", "--jq", ".login"], { timeoutMs: 20_000 }),
      run("gh", ["api", "user/orgs", "--paginate", "--jq", ".[].login"], {
        timeoutMs: 30_000,
      }),
    ]);
    const login = user.stdout.trim();
    if (user.code !== 0 || !/^[A-Za-z0-9-]{1,39}$/.test(login))
      return {
        user: null,
        orgs: [],
        error:
          (user.stderr || user.stdout).trim().slice(0, 300) ||
          "gh is not logged in",
      };
    return {
      user: login,
      orgs: orgs.stdout
        .split("\n")
        .map((x) => x.trim())
        .filter((x) => /^[A-Za-z0-9-]{1,39}$/.test(x)),
      ...(orgs.code !== 0
        ? {
            error: `organizations: ${(orgs.stderr || orgs.stdout).trim().slice(0, 200)}`,
          }
        : {}),
    };
  });
  // As the account Setup shows (its token, read-only, even with one account); from a browser only
  // for connected accounts. No login: gh's active account.
  reg.handle(CH.configDetectAll, async (e, login: unknown) => {
    const r = await detectEnv(
      login,
      isRemote(e),
      getConfig().accounts.map((a) => a.login),
      tokenEnv,
    );
    return "error" in r
      ? { ok: false as const, message: r.error }
      : detectAllAs(r.env);
  });
  reg.handle(CH.configDetect, (_e, owner: unknown, project: unknown) =>
    typeof owner === "string"
      ? cli.configDetect(
          owner.trim(),
          typeof project === "number" ? project : undefined,
        )
      : { ok: false, message: "owner required" },
  );
  reg.handle(CH.configSave, async (_e, patch: unknown) => {
    const r = await cli.configSave(patch);
    if (r.ok) sources.loadConfig();
    return r;
  });
  reg.handle(CH.trust, (e, cwd: unknown, wait: unknown) => {
    if (isRemote(e) || typeof cwd !== "string") return null;
    return cli.trust(cwd, typeof wait === "number" && wait > 0 ? wait : 0);
  });
  reg.handle(CH.openClaudeIn, (e, cwd: unknown) => openClaude(cwd, isRemote(e)));
  reg.handle(CH.pickFolder, async (_e, start: unknown) => {
    const r = await dialog.showOpenDialog(win!, {
      properties: ["openDirectory", "createDirectory"],
      defaultPath: typeof start === "string" && start ? start : homedir(),
    });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  reg.handle(CH.skillReinstall, (_e, name: unknown) => {
    if (typeof name !== "string")
      return { ok: false, message: "bad skill name" };
    const r = reinstallSkill(
      paths.bundledSkills,
      paths.skillsDir,
      name,
      app.getVersion(),
    );
    // Added back: no longer one the user removed.
    if (r.ok)
      writeRemoved(
        skillsFile(),
        readRemoved(skillsFile()).filter((x) => x !== name),
      );
    refreshSkills();
    return r;
  });
  reg.handle(CH.summaryGet, (_e, key: string) => {
    const s = latest?.sessions.find((x) => x.key === key);
    if (!s) return { summary: null, stale: false };
    const summary = summaries.get(s.sessionId);
    const t = sources.sessionFacts(s.sessionId, s.key).transcript;
    const size = t && existsSync(t) ? statSync(t).size : 0;
    return { summary, stale: !!summary && size > summary.size };
  });
  reg.handle(CH.summaryMake, (_e, key: string) => makeSummaryFor(key));
  reg.handle(CH.summaryPost, async (_e, key: string) => {
    const s = latest?.sessions.find((x) => x.key === key);
    if (!s) return { ok: false, message: "session not found" };
    if (s.issue === null)
      return { ok: false, message: "this session is not linked to an issue" };
    const summary = summaries.get(s.sessionId);
    if (!summary) return { ok: false, message: "no summary yet" };
    const body = `### Session summary: ${s.name}\n\n${summary.text}\n\n<sub>Made by MasterDeck from the session's transcript.</sub>\n`;
    const r = await ghDirect(
      s.issueRepo ?? null,
      [
        "issue",
        "comment",
        String(s.issue),
        "-R",
        fullRepo(s.issueRepo),
        "--body-file",
        "-",
      ],
      { stdin: body, timeoutMs: 30_000 },
    );
    return r.code === 0
      ? { ok: true, message: r.stdout.trim() || "posted" }
      : { ok: false, message: (r.stderr || r.stdout).trim().slice(0, 300) };
  });
  reg.handle(CH.workflowGet, () => ({
    hooks: collectHooks(dirname(paths.claudeSettings), [
      paths.masterWorkspace,
      ...ops.repos(),
    ]),
    skills: listSkills(paths.skillsDir, dirname(paths.claudeSettings), [
      paths.masterWorkspace,
      ...ops.repos(),
    ]),
    flow: workflows().template(DEFAULT_TEMPLATE)?.flow ?? null,
    templates: workflows().templates(),
    triggers: workflows().triggers(),
    monitors: workflows().monitors(),
    builtinsRemoved: workflows().builtinsRemoved(),
  }));
  reg.handle(CH.workflowSave, (_e, raw: unknown) => {
    workflows().saveTemplate(DEFAULT_TEMPLATE, "Default", parseFlow(raw));
    return syncWorkflowHooks();
  });
  reg.handle(
    CH.workflowTemplateSave,
    (_e, id: unknown, name: unknown, raw: unknown) => {
      const tid = workflows().saveTemplate(
        typeof id === "string" ? id : null,
        typeof name === "string" ? name : "",
        parseFlow(raw),
      );
      if (!tid)
        return {
          ok: false,
          message:
            typeof id === "string" && builtinById(id) && !workflows().template(id)
              ? "that built-in was deleted: restore it first (Restore built-ins)"
              : "give the template a name",
        };
      const r = syncWorkflowHooks();
      // The store's word on a built-in (edited, renamed), so the window need not work it out.
      return r.ok
        ? {
            ok: true,
            message: "template saved",
            id: tid,
            builtin: workflows().template(tid)?.builtin,
          }
        : r;
    },
  );
  reg.handle(CH.workflowTemplateDelete, async (e, id: unknown) => {
    const t = typeof id === "string" ? workflows().template(id) : null;
    if (!t || t.id === DEFAULT_TEMPLATE)
      return { ok: false, message: "no such template" };
    // The window asks here (webConfirm answers yes at once on the desktop); the web asked already.
    if (!isRemote(e)) {
      const choice = await dialog.showMessageBox(win!, {
        type: "warning",
        buttons: ["Cancel", "Delete"],
        defaultId: 0,
        cancelId: 0,
        message: `Delete the workflow "${t.name}"?`,
        detail: t.builtin
          ? "It is a built-in workflow: Restore built-ins brings it back as MasterDeck ships it."
          : "Sessions that already copied it keep their copy.",
      });
      if (choice.response !== 1) return { ok: false, message: "cancelled" };
    }
    if (!workflows().deleteTemplate(t.id))
      return { ok: false, message: "no such template" };
    syncWorkflowHooks();
    return { ok: true, message: "template deleted" };
  });
  // Restore original (an id) or Restore built-ins (null); the window and the web asked first.
  reg.handle(CH.workflowBuiltinRestore, async (e, id: unknown) => {
    if (id !== null && (typeof id !== "string" || !/^md-[a-z0-9-]{1,40}$/.test(id)))
      return { ok: false, message: "no such built-in workflow" };
    // Restore original loses the edits: the window asks here, the web asked with webConfirm.
    // Restore built-ins only adds files, so it does not ask.
    if (id !== null && !isRemote(e)) {
      const choice = await dialog.showMessageBox(win!, {
        type: "warning",
        buttons: ["Cancel", "Restore"],
        defaultId: 0,
        cancelId: 0,
        message: `Restore "${workflows().template(id)?.name ?? id}" as MasterDeck ships it?`,
        detail: "Your edits to it, and its name, are lost.",
      });
      if (choice.response !== 1) return { ok: false, message: "cancelled" };
    }
    if (!workflows().restoreBuiltin(id))
      return {
        ok: false,
        message: id === null ? "no built-in to restore" : "no such built-in workflow",
      };
    const r = syncWorkflowHooks();
    return r.ok
      ? { ok: true, message: id === null ? "built-ins restored" : "original restored" }
      : r;
  });
  // The builder: its folder gets the format, the skills and the open workflow before it starts.
  reg.handle(CH.workflowBuilderPrepare, (_e, templateId: unknown) => {
    const t =
      (typeof templateId === "string" && workflows().template(templateId)) ||
      workflows().template(DEFAULT_TEMPLATE);
    if (!t) return { ok: false, message: "no workflow", canContinue: false };
    const dir = builderDir();
    mkdirSync(dir, { recursive: true });
    const skills = listSkills(paths.skillsDir, dirname(paths.claudeSettings), [
      paths.masterWorkspace,
      ...ops.repos(),
    ]);
    writeFileSync(
      join(dir, "CLAUDE.md"),
      builderContext(
        skills,
        { id: t.id, name: t.name },
        workflows().triggers(),
        workflows().monitors(),
      ),
    );
    writeFileSync(
      join(dir, "current.json"),
      JSON.stringify({ id: t.id, name: t.name, flow: t.flow }, null, 2) + "\n",
    );
    // A chat to continue: Claude keeps this folder's transcripts under ~/.claude/projects.
    const proj = join(paths.projectsDir, dir.replace(/[^A-Za-z0-9]/g, "-"));
    let canContinue = false;
    try {
      canContinue = readdirSync(proj).some((f) => f.endsWith(".jsonl"));
    } catch {
      /* first time */
    }
    return { ok: true, message: "ready", canContinue };
  });
  reg.handle(CH.workflowDraftGet, () => builderDraft);
  // Discard asks first: it throws away the draft and every trigger and skill Claude made for it.
  reg.handle(CH.workflowDraftDiscard, async (e) => {
    const d = builderDraft;
    if (!d) {
      clearDraft();
      return { ok: true, message: "nothing to discard" };
    }
    const lines = [
      `The workflow${d.name ? ` "${d.name}"` : ""} (${d.flow.nodes.length} blocks)`,
      ...(d.triggers.length
        ? [
            `${d.triggers.length} new trigger${d.triggers.length === 1 ? "" : "s"}: ${d.triggers.map((t) => t.name).join(", ")}`,
          ]
        : []),
      ...(d.skills.length
        ? [
            `${d.skills.length} new skill${d.skills.length === 1 ? "" : "s"}: ${d.skills.map((x) => x.name).join(", ")}`,
          ]
        : []),
      ...(d.monitors.length
        ? [
            `${d.monitors.length} new monitor${d.monitors.length === 1 ? "" : "s"}: ${d.monitors.map((x) => x.def.name).join(", ")}`,
          ]
        : []),
    ];
    const choice = isRemote(e) ? { response: 1 } : await dialog.showMessageBox(win!, {
      type: "warning",
      buttons: ["Cancel", "Discard"],
      defaultId: 0,
      cancelId: 0,
      message: "Discard Claude's draft?",
      detail: `This deletes:\n${lines.map((l) => `• ${l}`).join("\n")}\n\nNone of it was installed.`,
    });
    if (choice.response !== 1) return { ok: false, message: "cancelled" };
    clearDraft();
    return { ok: true, message: "discarded" };
  });
  // Apply (to the open workflow) or save as a new template: install the draft's triggers and
  // skills first, then save the workflow, then clear the draft.
  reg.handle(CH.workflowDraftApply, (_e, target: unknown) => {
    readDraft(true);
    const d = builderDraft;
    if (!d) return { ok: false, message: "no draft" };
    const t = (target ?? {}) as { templateId?: unknown; newName?: unknown };
    const clash = d.check.problems.find((p) => /already exists/.test(p));
    if (clash)
      return { ok: false, message: `${clash}. Ask the builder to rename it.` };
    const badMon = d.monitors.find((x) => x.problems.length);
    if (badMon)
      return {
        ok: false,
        message: `monitor ${badMon.def.id} is not ready: ${badMon.problems[0]}`,
      };
    const bad = d.skills.filter((x) => x.problems.length);
    if (bad.length)
      return {
        ok: false,
        message: `skill ${bad[0].name} is not ready: ${bad[0].problems[0]}`,
      };
    for (const tr of d.triggers) workflows().saveTrigger(tr);
    // Monitors: the definition and its script, into the library (their blocks then point there).
    for (const m of d.monitors)
      workflows().saveMonitor(
        m.def,
        readFileSync(join(draftMonitorsDir(), `${m.def.id}.sh`), "utf8"),
      );
    for (const sk of d.skills) {
      mkdirSync(paths.skillsDir, { recursive: true });
      cpSync(join(draftSkillsDir(), sk.name), join(paths.skillsDir, sk.name), {
        recursive: true,
      });
    }
    const hooks = syncWorkflowHooks();
    let id: string | null;
    if (typeof t.newName === "string")
      id = workflows().saveTemplate(
        null,
        t.newName || d.name || "From the builder",
        d.flow,
      );
    else {
      const tid =
        typeof t.templateId === "string" ? t.templateId : DEFAULT_TEMPLATE;
      const cur = workflows().template(tid);
      id = cur ? workflows().saveTemplate(tid, cur.name, d.flow) : null;
    }
    if (!id) return { ok: false, message: "could not save the workflow" };
    syncWorkflowHooks();
    clearDraft();
    const extra = [
      d.triggers.length
        ? `${d.triggers.length} trigger${d.triggers.length === 1 ? "" : "s"}`
        : "",
      d.skills.length
        ? `${d.skills.length} skill${d.skills.length === 1 ? "" : "s"}`
        : "",
      d.monitors.length
        ? `${d.monitors.length} monitor${d.monitors.length === 1 ? "" : "s"}`
        : "",
    ].filter(Boolean);
    return {
      ok: true,
      id,
      message: `saved${extra.length ? `, with ${extra.join(", ")} installed` : ""}${hooks.ok ? "" : ` (hooks: ${hooks.message})`}`,
    };
  });
  reg.handle(CH.workflowTriggerDelete, (_e, id: unknown) => {
    if (typeof id !== "string" || !workflows().deleteTrigger(id))
      return { ok: false, message: "no such trigger" };
    syncWorkflowHooks();
    return { ok: true, message: "trigger deleted" };
  });
  // Workflow loops: ids are checked by the store (session id, loop id shapes); the state shows
  // the change at once.
  reg.handle(CH.workflowLoopHistory, (_e, sid: unknown, id: unknown) =>
    loopStore.history(sid, id),
  );
  reg.handle(CH.workflowLoopStop, async (e, sid: unknown, id: unknown) => {
    // A stopped loop cannot be given more: ask, as Stop session does. From a browser the web UI
    // asked first; no native dialog on the Mac.
    const v = validSessionId(sid) && validLoopId(id)
      ? latest?.loops?.[sid]?.find((x) => x.id === id && x.state === "open")
      : undefined;
    if (v && !isRemote(e) && !(await confirmLoopStop(v.name)))
      return { ok: false, message: "cancelled" };
    const r = loopStore.stop(sid, id);
    if (r.ok) sources.pollLoops();
    return r;
  });
  reg.handle(CH.workflowLoopMore, async (e, sid: unknown, id: unknown) => {
    const r = loopStore.more(sid, id);
    if (!r.ok) return r;
    sources.pollLoops();
    return nudgeLoop(sid as string, r.name ?? "loop", isRemote(e));
  });
  reg.handle(CH.workflowStatus, (_e, sid: unknown) => {
    if (!validSessionId(sid)) return null;
    const s = latest?.sessions.find((x) => x.sessionId === sid);
    const doc = workflows().sessionDoc(sid);
    const flow = doc?.flow ?? workflows().template(DEFAULT_TEMPLATE)?.flow;
    if (!flow) return null;
    // Every sign of a trigger point being reached: the transcript, the PRs, the hook log.
    const events: FlowEvent[] = [];
    const track = s ? sources.flowTrackOf(s.key) : null;
    for (const [t, at] of Object.entries(track?.reached ?? {}))
      events.push({ trigger: t as FlowTrigger, at: at as number });
    if (track) events.push(...commandEvents(flow, track.commands));
    for (const url of latest?.sessionPrs[sid] ?? []) {
      const pr = latest?.prLive[url];
      if (pr?.createdAt)
        events.push({ trigger: "pr-created", at: pr.createdAt });
      if (pr?.mergedAt) events.push({ trigger: "pr-merged", at: pr.mergedAt });
    }
    if (s?.startedAt)
      events.push({ trigger: "session-start", at: s.startedAt });
    const stoppedAt = s ? (latest?.hookInfo[s.key]?.stoppedAt ?? 0) : 0;
    if (stoppedAt) events.push({ trigger: "turn-end", at: stoppedAt });
    const run = workflows().lastRun(sid);
    if (run) events.push({ trigger: run.trigger as FlowTrigger, at: run.at });
    const working = !!s && (s.state === "working" || !!s.busyWith);
    const watching = !!s && !!s.waitingOn;
    return {
      from: doc?.from ?? null,
      ...flowProgress(flow, events, stoppedAt, working, watching),
    };
  });
  reg.handle(CH.sessionWorkflowGet, (_e, sid: unknown) =>
    validSessionId(sid) ? workflows().sessionDoc(sid) : null,
  );
  reg.handle(
    CH.sessionWorkflowSave,
    (_e, sid: unknown, raw: unknown, from: unknown) => {
      if (!validSessionId(sid)) return { ok: false, message: "bad session" };
      workflows().saveSession(sid, {
        flow: parseFlow(raw),
        from: typeof from === "string" ? from.slice(0, 80) : null,
        at: Date.now(),
      });
      const r = syncWorkflowHooks();
      return r.ok ? { ok: true, message: "saved for this session" } : r;
    },
  );
  reg.handle(CH.skillRemove, (_e, name: unknown) => {
    if (typeof name !== "string")
      return { ok: false, message: "bad skill name" };
    const r = removeSkill(paths.bundledSkills, paths.skillsDir, name);
    if (r.ok) {
      writeRemoved(skillsFile(), [...readRemoved(skillsFile()), name]);
    }
    refreshSkills();
    return r;
  });
  reg.handle(CH.teamPrsRefresh, (_e, maxAgeMs: unknown) =>
    typeof maxAgeMs === "number" && maxAgeMs > 0
      ? sources.refreshTeamPrs(maxAgeMs)
      : sources.refreshTeamPrs(0, true),
  );
  reg.handle(
    CH.linkSession,
    (_e, issue: unknown, sessionId: string, cwd: string | null) =>
      linkSession(issue, sessionId, cwd),
  );
  reg.handle(CH.peersSet, (_e, a: unknown, b: unknown, on: unknown) => {
    if (typeof a !== "string" || typeof b !== "string" || a.length > 200 || b.length > 200) return { ok: false, message: "bad session" };
    const live = new Set((latest?.sessions ?? []).filter((s) => s.state !== "done").map((s) => s.key));
    if (on === true && (!live.has(a) || !live.has(b))) return { ok: false, message: "link running sessions only" };
    const r = peerStore.set(a, b, on === true);
    if (!r.ok) return r;
    if (on !== true) peerSync.unlinked(a, b);
    peerSync.refreshAll([a, b]);
    return r;
  });
  // Tools → Mods: a mod on or off in one session; the MasterDeck mod reads it from the session's band file (next state).
  reg.handle(CH.modSet, (_e, key: unknown, mod: unknown, on: unknown) => {
    if (typeof key !== "string" || typeof mod !== "string" || typeof on !== "boolean" || !(latest?.sessions ?? []).some((s) => s.key === key))
      return { ok: false, message: "bad session" };
    if (!modOff.set(key, mod, on)) return { ok: false, message: "Could not save the choice." };
    sources.changed();
    return { ok: true, message: `${mod} is ${on ? "on" : "off"} in this session.` };
  });
  // Settings → Team (#143). The backend decides who may do what; `teamRequest` keeps the calls to a fixed set.
  // Settings → Account → Phones (#223): the window's only (remoteDeck blocks both for the web).
  reg.handle(CH.phonesList, () => phoneClient.list());
  reg.handle(CH.phoneRevoke, (_e, id: unknown) => phoneClient.revoke(id));
  reg.handle(CH.teamsList, () => teamClient.list());
  reg.handle(CH.teamGet, (_e, id: unknown) => teamClient.get(id));
  reg.handle(CH.teamAct, (_e, op: unknown) => teamClient.act(op));
  reg.handle(CH.teamPresence, (_e, tickets: unknown) => teamClient.presence(tickets));
  // Read-only share links (#214). Making a link and reading it again are the Mac window's only (DECK_ACCESS).
  reg.handle(CH.shareCreate, (_e, key: unknown, ttl: unknown) => shareBridge.create(key, ttl));
  reg.handle(CH.shareLink, (_e, id: unknown) => shareBridge.link(id));
  reg.handle(CH.shareRevoke, async (_e, id: unknown) => {
    const ok = await shareBridge.revoke(id);
    return ok ? { ok: true, message: "The link no longer works." } : { ok: false, message: "That link is not open." };
  });
  reg.handle(CH.shareRevokeAll, async () => {
    const n = await shareBridge.revokeAll();
    return { ok: true, message: n ? `${n} ${n === 1 ? "link no longer works" : "links no longer work"}.` : "No links are open." };
  });
  // Hand over a session to a teammate (#215): every one of these is the Mac window's only (DECK_ACCESS).
  reg.handle(CH.handoverTargets, async () => {
    if (!cloudUser) return { ok: false, message: "Sign in to MasterDeck and turn Remote on to hand a session over." };
    const me = cloudUser.id;
    const list = await teamClient.list();
    if (!list.ok) return list;
    const targets: HandoverTarget[] = [];
    for (const t of list.teams.slice(0, 20)) {
      const d = await teamClient.get(t.id);
      if (!d.ok) continue;
      for (const m of d.team.members) if (m.userId !== me) targets.push({ teamId: t.id, team: t.name, userId: m.userId, name: m.name || m.email, email: m.email });
    }
    return { ok: true, targets };
  });
  reg.handle(CH.handoverPreview, (_e, key: unknown) => handovers.preview(key));
  reg.handle(CH.handoverOffer, async (_e, key: unknown, target: unknown) => {
    const r = await handovers.offer(key, target);
    return r.ok ? { ok: true, message: "Offered. The session keeps running here until your teammate accepts." } : r;
  });
  reg.handle(CH.handoverCancel, async (_e, id: unknown) => {
    const r = await handovers.cancel(id);
    return r.ok ? { ok: true, message: "The hand-over was cancelled." } : r;
  });
  reg.handle(CH.handoverFolder, async (_e, id: unknown) => {
    const repo = latest?.handovers?.incoming.find((h) => h.id === id)?.card?.repo;
    if (!repo) return null;
    const r = await cli.checkout(repo);
    return r.ok ? { cwd: r.cwd, found: r.found } : null;
  });
  reg.handle(CH.handoverAccept, async (_e, id: unknown, folder: unknown) => {
    const r = await handovers.accept(id, folder);
    return r.ok ? { ok: true, message: `Started ${r.name}` } : r;
  });
  reg.handle(CH.handoverDecline, async (_e, id: unknown) => {
    const r = await handovers.decline(id);
    return r.ok ? { ok: true, message: "Declined." } : r;
  });
  // Session menu → Hide from team: in effect with the next state, which publishes the set without it.
  reg.handle(CH.teamHide, (_e, key: unknown, hidden: unknown) => {
    if (typeof key !== "string" || typeof hidden !== "boolean" || !(latest?.sessions ?? []).some((s) => s.key === key)) return { ok: false, message: "That session is not listed." };
    if (!teamHidden.hide(key, hidden)) return { ok: false, message: "Could not save the choice." };
    sources.changed();
    return { ok: true, message: hidden ? "Hidden from your teams." : "Your teams can see this session’s ticket again." };
  });
  // Details → GitHub → Shared PR; the op is checked by applySharedOp. A join must name a running session.
  reg.handle(CH.sharedPrAct, (_e, op: unknown) => {
    const live = new Set((latest?.sessions ?? []).filter((s) => s.state !== "done").map((s) => s.key));
    const r = sharedPrs.act(op as SharedPrOp, live);
    if (r.ok) sources.changed();
    return r;
  });
  reg.handle(CH.sharedPrLog, (_e, url: unknown) =>
    typeof url === "string" && url.length < 300 ? sharedPrs.readLog(url) : { ok: false, message: "bad PR" },
  );
  // The session list's tabs (#146); the op is checked by applyGroupOp. Shown with the next state.
  reg.handle(CH.sessionGroupsAct, (_e, op: unknown) => {
    const o = op as { op?: unknown; key?: unknown; group?: unknown } | null;
    if (o?.op === "assign" && o.group !== null && !(latest?.sessions ?? []).some((s) => s.key === o.key))
      return { ok: false, message: "That session is not listed." };
    const r = sessionGroups.act(op);
    if (r.ok) sources.changed();
    return r;
  });
  // Setup / Settings → Mods. Fixed claude commands only (the web asked with webConfirm first).
  const modsChanged = (r: CliResult): CliResult => {
    modsNow(true);
    sources.changed();
    return r;
  };
  reg.handle(CH.modsInstall, async () => modsChanged(await mods.install()));
  reg.handle(CH.modsUninstall, async () => modsChanged(await mods.uninstall()));
  reg.handle(CH.modsReload, () => reloadMods());
  reg.handle(CH.peersSync, (_e, key: unknown) =>
    typeof key === "string" && key.length <= 200
      ? peerSync.syncNow(key)
      : { ok: false, message: "bad session" },
  );
  reg.on(CH.boardOpen, (_e, open: boolean) => sources.setBoardOpen(open));
  // The repository view asks for its repositories (also from the web: a read; the list is checked in RepoIssues.ask).
  reg.on(CH.boardRepos, (_e, repos: unknown) => sources.askRepos(repos));
  // Create a GitHub board: on the Mac only (DECK_ACCESS blocks them; refused here as well).
  reg.handle(CH.boardCreatePlan, (e, account: unknown) =>
    isRemote(e)
      ? { ok: false, message: "Create the board from MasterDeck on your Mac" }
      : boardCreator.plan(account),
  );
  reg.handle(CH.boardCreate, (e, req: unknown) =>
    boardCreator.create(req, isRemote(e)),
  );
  reg.handle(CH.boardCreateRetry, (e, account: unknown) =>
    boardCreator.retry(account, isRemote(e)),
  );
  reg.on(CH.setFocus, (_e, id: string | null) => {
    focused = id;
    sources.setFocus(id);
  });
  reg.on(CH.setVisible, (_e, ids: string[]) => sources.setVisible(ids));
  reg.on(CH.openExternal, (_e, url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
  });
  reg.on(CH.openLink, (_e, url: unknown) => {
    if (isWebLink(url)) void shell.openExternal(url);
  });
  reg.handle(CH.openEditor, (_e, dir: string) => openEditor(dir));
  // Visualize (#189): the session is a listed one, looked up by key; its transcript is read only
  // when a window asks (nothing between asks). A web tab gets smaller answers (the bridge's frame).
  reg.handle(CH.vizRead, (e, key: unknown, since: unknown, epoch: unknown) => {
    const s = typeof key === "string" ? latest?.sessions.find((x) => x.key === key) : undefined;
    if (!s) return { ok: false, message: "That session is not listed." };
    return vizIndex.read(
      s.key,
      s.sessionId,
      typeof since === "number" ? since : 0,
      typeof epoch === "string" ? epoch : "",
      isRemote(e) ? VIZ_REMOTE_MAX : VIZ_LOCAL_MAX,
      isRemote(e) ? VIZ_REMOTE_CHARS : Infinity,
    );
  });
  reg.handle(CH.vizDetail, (_e, key: unknown, id: unknown, around: unknown) => {
    const s = typeof key === "string" ? latest?.sessions.find((x) => x.key === key) : undefined;
    if (!s || typeof id !== "string") return { ok: false, message: "That session is not listed." };
    return vizIndex.detail(s.key, id, around === true);
  });
  // Rewind (#200): Claude Code's own /rewind in the session's terminal, open to a browser as typing there is.
  reg.handle(CH.rewindPreview, async (_e, key: unknown, uuid: unknown) => {
    const p = await rewindPoint(key, uuid);
    if (!p.ok) return p;
    return {
      ok: true,
      files: p.files.map(({ saved: _s, also: _a, ...f }) => f),
      checkpoint: p.cp.files !== null,
      untracked: p.cp.untracked,
    };
  });
  reg.handle(CH.rewindDiff, async (e, key: unknown, uuid: unknown, path: unknown) => {
    const p = await rewindPoint(key, uuid);
    if (!p.ok) return p;
    const f = p.files.find((x) => x.path === path);
    if (!f) return { ok: false, message: "This file is already as it was." };
    // As its file tabs: a browser reads only inside the session's folder.
    if (isRemote(e) && f.rel === null) return { ok: false, message: "This file is outside the session's folder: its diff shows on the Mac only." };
    if (f.missing) return { ok: false, message: "Claude Code's saved copy of this file is gone." };
    if (await tooBigToDiff(f)) return { ok: false, message: "This file is too big to compare here." };
    const d = await restoreDiff(run, f.change === "recreated" ? null : f.path, f.saved);
    if (isRemote(e) && d.patch.length > VIZ_REMOTE_CHARS) return { ok: false, message: "This diff is too big to send to the browser." };
    return { ok: true, patch: d.patch };
  });
  reg.handle(CH.rewind, (_e, key: unknown, uuid: unknown, mode: unknown, interrupt: unknown) =>
    REWIND_MODES.includes(mode as RewindMode)
      ? rewindSession(key, uuid, mode as RewindMode, interrupt === true)
      : { ok: false, message: "bad request" },
  );
  reg.handle(CH.procsList, (_e, key: unknown) => {
    const s = typeof key === "string" ? latest?.sessions.find((x) => x.key === key) : undefined;
    if (!s) return { ok: false, message: "session not found" };
    return sessionProcs.list({
      key: s.key,
      pid: s.state === "done" ? null : s.pid,
      transcript: sources.sessionFacts(s.sessionId, s.key).transcript,
    });
  });
  reg.handle(CH.procsOutput, (_e, key: unknown, pid: unknown) =>
    typeof key === "string" && Number.isInteger(pid)
      ? sessionProcs.output(key, pid as number)
      : { ok: false, message: "bad request" },
  );
  // One read for every caller: concurrent asks share it, and an answer younger than 15 s is reused.
  reg.handle(CH.procsAll, async (e) => {
    const all = await sessionProcs.shared(() =>
      (latest?.sessions ?? []).map((s) => ({
        key: s.key,
        pid: s.state === "done" ? null : s.pid,
        cwd: s.cwd || null,
        worktrees: (latest?.sessionWorktrees[s.key] ?? []).map((w) => w.path),
      })),
    );
    // A stray was started by anyone, not a session: a web tab gets its name and folder's name only.
    return isRemote(e) ? procsAllForRemote(all) : all;
  });
  reg.on(CH.openPort, (e, url: unknown) => {
    if (!isRemote(e) && isPortUrl(url)) void shell.openExternal(url);
  });
  reg.on(CH.copy, (_e, text: string) => clipboard.writeText(text));
  reg.handle(CH.accountSignIn, (_e, p: unknown) => {
    if (p === "google" || p === "github" || p === "apple") void account.signInWith(p);
  });
  reg.handle(CH.accountCancel, () => account.cancel());
  reg.handle(CH.accountReopen, () => account.reopen());
  reg.handle(CH.accountUseCode, () => account.useCode());
  reg.handle(CH.accountProviders, () => account.providers());
  reg.handle(CH.accountEmail, (_e, a: unknown) => {
    const x = (a ?? {}) as Record<string, unknown>;
    if (
      typeof x.email !== "string" || x.email.length > 254 ||
      typeof x.password !== "string" || x.password.length > 200 ||
      typeof x.create !== "boolean" ||
      (x.name !== undefined && (typeof x.name !== "string" || x.name.length > 200))
    )
      return { ok: false, message: "invalid input" };
    return account.signInEmail(x.email, x.password, x.create, x.name as string | undefined);
  });
  reg.handle(CH.accountSignOut, () => account.signOut(readToken(remoteTokenFile(), keychain)));
  reg.handle(CH.accountManage, () => void shell.openExternal(`${REMOTE}/account`));
  reg.handle(CH.browserDecide, (_e, id: unknown, allow: unknown) =>
    typeof id === "string" ? bridge!.decide(id, allow === true) : undefined,
  );
  reg.handle(CH.browserRevoke, async (_e, id: unknown) => {
    if (typeof id !== "string" || !id || id.length > 100) return { ok: false };
    // Backend first, then the local close (e2e H): the browser gets 4003 and asks for approval again.
    return { ok: await bridge!.revoke(id) };
  });
  reg.handle(CH.stopSession, async (e, bgId: string, name: string) => {
    if (!isSafeBgId(bgId)) return { ok: false, message: "bad background id" };
    // From a browser: the web UI asked first; no native dialog on the Mac.
    const choice = isRemote(e) ? { response: 1 } : await dialog.showMessageBox(win!, {
      type: "warning",
      buttons: ["Cancel", "Stop session"],
      defaultId: 0,
      cancelId: 0,
      message: `Stop ${name}?`,
      detail:
        "The background session ends. Its conversation is kept and can be resumed later.",
    });
    if (choice.response !== 1) return { ok: false, message: "cancelled" };
    return stopBg(bgId);
  });
  reg.handle(
    CH.stopOtherSession,
    async (e, pid: unknown, name: string) => {
      if (typeof pid !== "number" || !(await isClaudePid(pid)))
        return {
          ok: false,
          message: "that session is not a running claude process here",
        };
      const choice = isRemote(e) ? { response: 1 } : await dialog.showMessageBox(win!, {
        type: "warning",
        buttons: ["Cancel", "Stop session"],
        defaultId: 0,
        cancelId: 0,
        message: `Stop ${String(name).slice(0, 80)}?`,
        detail:
          "It runs in another terminal; its claude process is stopped there. The conversation is kept and can be resumed later.",
      });
      if (choice.response !== 1) return { ok: false, message: "cancelled" };
      await stopPid(pid);
      await sources.refreshAgents();
      return (await isClaudePid(pid))
        ? { ok: false, message: "it did not stop; close it in its terminal" }
        : { ok: true, message: "stopped" };
    },
  );
  reg.handle(CH.stopSessions, async (e, keys: unknown) => {
    const want = new Set(
      Array.isArray(keys)
        ? keys.filter((k): k is string => typeof k === "string")
        : [],
    );
    const list = (latest?.sessions ?? []).filter(
      (s) => want.has(s.key) && canStop(s),
    );
    if (!list.length) return { ok: false, message: "nothing to stop" };
    const names = list.map((s) => s.name);
    const choice = isRemote(e) ? { response: 1 } : await dialog.showMessageBox(win!, {
      type: "warning",
      buttons: [
        "Cancel",
        `Stop ${list.length} session${list.length === 1 ? "" : "s"}`,
      ],
      defaultId: 0,
      cancelId: 0,
      message: `Stop ${list.length} session${list.length === 1 ? "" : "s"}?`,
      detail: `${names.slice(0, 15).join("\n")}${names.length > 15 ? `\n…and ${names.length - 15} more` : ""}\n\nTheir conversations are kept: resume one later from its ticket on the Board.`,
    });
    if (choice.response !== 1) return { ok: false, message: "cancelled" };
    const results = await Promise.all(
      list.map(async (s) => {
        if (s.kind === "background" && s.bgId && isSafeBgId(s.bgId)) {
          const r = await run(claudeBin, ["stop", s.bgId], {
            timeoutMs: 30_000,
          });
          return r.code === 0 ? s.key : null;
        }
        if (s.pid !== null && (await isClaudePid(s.pid))) {
          await stopPid(s.pid);
          return (await isClaudePid(s.pid)) ? null : s.key;
        }
        return null;
      }),
    );
    await sources.refreshAgents();
    const stopped = results.filter((k): k is string => k !== null);
    const failed = list
      .filter((s) => !stopped.includes(s.key))
      .map((s) => s.name);
    return failed.length
      ? {
          ok: stopped.length > 0,
          stopped,
          message: `stopped ${stopped.length}; could not stop ${failed.join(", ")}`,
        }
      : {
          ok: true,
          stopped,
          message: `stopped ${stopped.length} session${stopped.length === 1 ? "" : "s"}`,
        };
  });
  reg.handle(CH.setManualStatus, (_e, key: unknown, status: unknown) =>
    typeof key === "string" && key.length < 200
      ? sources.setManualStatus(key, status)
      : { ok: false, message: "bad session" },
  );
  reg.handle(CH.statuslineInstall, () => installHook());
  reg.handle(CH.statuslineUninstall, () => {
    const r = uninstallStatusline(statuslineOpts());
    sources.statuslineInstalled = isInstalled(
      paths.claudeSettings,
      paths.installedTee,
    );
    return r;
  });
  reg.handle(CH.masterStart, () => startMaster());
  reg.handle(
    CH.ptyOpen,
    (e, id: string, spec: PaneSpec, cols: number, rows: number) => {
      // gh's browser login is Setup's on the Mac (it opens a browser there).
      if (isRemote(e) && spec?.kind === "gh-login")
        return { ok: false, replay: "", seq: 0, exited: true, message: "log in to GitHub on the Mac" };
      // Claude Code's trust prompt is answered on the Mac.
      if (isRemote(e) && spec?.kind === "claude-here")
        return { ok: false, replay: "", seq: 0, exited: true, message: "open Claude in that folder on the Mac" };
      // Setup's Claude session is the Mac window's (WEB_PANES leaves it out too).
      if (isRemote(e) && spec?.kind === "setup-claude")
        return { ok: false, replay: "", seq: 0, exited: true, message: "set up with Claude on the Mac" };
      // Spec §4: a browser's size never resizes a pane the Mac's window shows.
      if (!isRemote(e)) macPanes.local(id, cols, rows);
      else [cols, rows] = macPanes.remoteSize(id, cols, rows) ?? [0, 0];
      // A shared session's viewers look at its tab while it is open: they move to it now.
      if (id.startsWith("s:")) setImmediate(() => shareBridge.refresh());
      // A browser gets the pane's screen as it stands, not its raw output (#192).
      return ptys.attach(id, spec, cols, rows, isRemote(e));
    },
  );
  reg.on(CH.ptyWrite, (e, id: string, data: string) => {
    // Typing only: xterm's own answers to a program's questions come from hidden panes too.
    if (!isRemote(e) && isTyping(data)) paneTypedAt.set(id, Date.now());
    // The pane takes the size of whoever types into it: a browser's, then the window's again (#192).
    const size = isTyping(data) ? macPanes.typed(id, isRemote(e)) : null;
    if (size) ptys.resize(id, size[0], size[1]);
    ptys.input(id, data);
  });
  reg.on(CH.ptyResize, (e, id: string, cols: number, rows: number) => {
    if (!isRemote(e)) macPanes.local(id, cols, rows);
    else if (!(cols > 0 && rows > 0)) {
      // The browser's view went: a size it held goes back to the window.
      const back = macPanes.remoteGone(id);
      if (back) ptys.resize(id, back[0], back[1]);
      return;
    } else if (!macPanes.remoteSize(id, cols, rows)) return;
    // cols 0: the window hid the pane; nothing to resize.
    if (cols > 0 && rows > 0) ptys.resize(id, cols, rows);
    // The window shows it (again): the output that waited while it was hidden goes now.
    if (!isRemote(e) && cols > 0) winPty.flush(id);
  });
  reg.on(CH.ptyClose, (_e, id: string) => {
    macPanes.closed(id);
    winPty.drop(id);
    paneTypedAt.delete(id);
    ptys.close(id);
    // The tab of a shared session closed: its viewers go on with an attach of the share's own.
    if (id.startsWith("s:")) shareBridge.refresh();
  });
}

/**
 * Settings → Appearance: native menus, dialogs and scrollbars follow it (and so does the renderer's
 * prefers-color-scheme, which resolves System), and the window's own background, seen before the page paints.
 */
function applyNativeTheme(pref: ThemePref): void {
  nativeTheme.themeSource = pref;
  win?.setBackgroundColor(themeBg());
}
const themeBg = (): string =>
  resolveTheme(sources.getSettings().theme, nativeTheme.shouldUseDarkColors)
    .tokens.bg;

// In-app updates (#122; docs/ARCHITECTURE.md "In-app updates"): macOS's own updater (updateMac.ts
// and the helper script) or electron-updater on Windows. Its state is not in AppState: it reaches
// the window through update:* only, and a browser never sees or drives it (DECK_ACCESS: blocked).
let updater: Updater | null = null;
// MasterDeck's own Restart (app.relaunch): the quit must not install a ready update, or the helper
// would swap the bundle under the relaunched app.
let relaunching = false;

// electron.vite.config.ts defines it: true only in a build made with MASTERDECK_UPDATE_TEST_BUILD=1.
declare const __MD_UPDATE_TEST__: boolean;
const UPDATE_TEST_BUILD = typeof __MD_UPDATE_TEST__ !== "undefined" && __MD_UPDATE_TEST__ === true;

function makeUpdater(): Updater {
  const dir = join(app.getPath("userData"), "updates");
  const mac = process.platform === "darwin";
  const bundle = mac ? macBundle(app.getPath("exe")) : null;
  const disabledReason = updatesOffReason({
    env: process.env,
    packaged: app.isPackaged,
    platform: process.platform,
    macReason: mac ? macDisabledReason(bundle) : null,
  });
  // The test overrides (a test key, a local service) only in an update-test build (releaseKey.ts).
  const build = { testBuild: UPDATE_TEST_BUILD, env: process.env };
  const base = updateBase({ ...build, packaged: app.isPackaged });
  const publicKey = releaseKey(build);
  const u = new Updater({
    current: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    dir,
    base,
    disabledReason,
    // Electron's network stack: the system's proxy and certificates.
    fetch: (url, init) => net.fetch(url, init),
    settings: () => sources.getSettings(),
    // After an install on quit, the healthy new version removes the copy the helper kept.
    removeBackup: bundle ? () => void removeMacBackup(bundle, app.getVersion()) : undefined,
    installer: (id) =>
      process.platform === "win32"
        ? new WinInstaller({
            base,
            channel: () => sources.getSettings().updateChannel,
            id,
            current: app.getVersion(),
            arch: process.arch,
            publicKey,
            make: nsisUpdater,
          })
        : new MacInstaller({
            dir,
            bundle: bundle ?? "",
            arch: process.arch,
            current: app.getVersion(),
            publicKey,
            pid: process.pid,
            fetch: (url, init) => net.fetch(url, init),
            run: (cmd, args) => run(cmd, args, { timeoutMs: 600_000 }),
            spawnDetached: (cmd, args) =>
              spawn(cmd, args, { detached: true, stdio: "ignore" }).unref(),
            // quit, not exit: will-quit still closes the terminals and the remote line.
            quit: () => app.quit(),
          }),
  });
  u.on((s) => {
    win?.webContents.send(CH.updateChanged, s);
    setAppMenu(s);
    announceUpdate(s);
    logRelease(s);
  });
  return u;
}

/** Restart now (Settings, the ready prompt, the app menu): a recording asks first, as Restart does. */
async function restartToUpdate(): Promise<{ ok: boolean; message?: string }> {
  if (!updater) return { ok: false, message: "Updates are not running" };
  if (meetings.recording && !quitConfirmed && !(await confirmStopRecording(win, "restart")))
    return { ok: false, message: "Kept recording" };
  return updater.restart();
}

/** The version an Update available notification went out for (once per offer). */
let announcedUpdate: string | null = null;

/** Settings → Notifications → Update available: the first time an offer is available or ready. */
function announceUpdate(s: UpdateState): void {
  if ((s.phase !== "available" && s.phase !== "ready") || !s.offer) return;
  if (announcedUpdate === s.offer.version) return;
  announcedUpdate = s.offer.version;
  notifier.dispatch("update", {
    title: `MasterDeck ${s.offer.version} is available`,
    body: s.phase === "ready" ? "Restart to update (Settings → Updates)." : "Download it in Settings → Updates.",
    target: {},
    click: () => {
      if (showWindow()) win?.webContents.send(CH.updateOpen);
    },
  });
}

/** The app menu's Check for Updates…: show Settings → Updates and check. */
function checkFromMenu(): void {
  if (!win) createWindow();
  else {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  win?.webContents.send(CH.updateOpen);
  void updater?.check();
}

let menuLabel = "";
/** macOS: Electron's default menu plus the update item (appMenu.ts); rebuilt when the item's label changes. */
function setAppMenu(s: UpdateState | null): void {
  if (process.platform !== "darwin") return;
  const label = updateMenuLabel(s?.phase ?? "idle");
  if (label === menuLabel) return;
  menuLabel = label;
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      macMenuTemplate(app.name, {
        updateLabel: label,
        onUpdate: () => {
          if (updater?.state().phase === "ready") void restartToUpdate();
          else checkFromMenu();
        },
        openUrl: (url) => void shell.openExternal(url),
      }),
    ),
  );
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1560,
    height: 940,
    minWidth: 1000,
    minHeight: 600,
    show: false,
    title: "MasterDeck",
    backgroundColor: themeBg(),
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  for (const ev of ["show", "hide", "minimize", "restore", "focus", "blur"] as const)
    win.on(ev as "show", applyQuiet);
  // Back on screen: what waited for its terminals goes now.
  for (const ev of ["show", "restore"] as const) win.on(ev as "show", () => winPty.flushAll());
  win.on("ready-to-show", () => {
    if (!SMOKE) win?.show();
  });
  // An update's first launch says it is healthy 10 s after this (the helper waits for it).
  win.webContents.once("did-finish-load", () => updater?.windowLoaded());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  // The window never leaves the app: a link dropped on it (or any other navigation) opens in the
  // browser instead. A reload of the same page still goes through.
  win.webContents.on("will-navigate", (e, url) => {
    if (url === win?.webContents.getURL()) return;
    e.preventDefault();
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
  });
  if (process.env.ELECTRON_RENDERER_URL)
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(__dirname, "../renderer/index.html"));
  // Closing the window while recording: ask first (the hidden capture window would keep the app,
  // and the recording, running with no window to stop it).
  win.on("close", (e) => {
    if (quitConfirmed || !meetings.recording || !win) return;
    e.preventDefault();
    void confirmStopRecording(win).then((stop) => {
      if (stop) win?.close();
    });
  });
  win.on("closed", () => {
    win = null;
    // The hidden direct-connection window must not keep the app open (window-all-closed quits).
    if (directWin && !directWin.isDestroyed()) directWin.destroy();
  });
}

/** Set once the user said to stop the recording and quit (or close): nothing asks again. */
let quitConfirmed = false;
/**
 * "A meeting is being recorded": stop it (the last chunks are written) and go on, or keep
 * recording. One question at a time: closing the window, quitting and Restart while it is open
 * get the same answer instead of a second dialog.
 */
const confirmStopRecording = oneAtATime(async (parent: BrowserWindow | null, then: "quit" | "restart" = "quit"): Promise<boolean> => {
  const opts = {
    type: "question" as const,
    buttons: ["Keep recording", then === "restart" ? "Stop recording and restart" : "Stop recording and quit"],
    defaultId: 0,
    cancelId: 0,
    message: "A meeting is being recorded.",
    detail:
      then === "restart"
        ? "Stopping keeps what was recorded; the transcript is made the next time MasterDeck starts. Terminals in MasterDeck close; Claude sessions keep running in the background."
        : "Stopping keeps what was recorded; the transcript is made the next time MasterDeck starts.",
  };
  const choice = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
  if (choice.response !== 1) return false;
  quitConfirmed = true;
  await meetings.stopForQuit().catch((e) => console.error(`meetings: stop on quit: ${String(e)}`));
  return true;
});

// Settings → Meetings (issue #102). Its handlers load main/meetings/ on their first call only:
// nothing at startup asks macOS for the microphone or the screen (spec §1, meetingsStartup.test.ts).
const meetings = new MeetingsIpc({
  platform: process.platform,
  onMeetingEnded: (m) => logActivity("meeting", () => meetingEvent(m, Date.now())),
  meetings: () => sources.getSettings().meetings,
  setMeetings: (m) => {
    sources.setSettings({ ...sources.getSettings(), meetings: m });
  },
  macosVersion: () => process.getSystemVersion(),
  arch: process.arch,
  modelsDir: join(paths.home, "meetings", "models"),
  // Model downloads go through Electron's network stack (the system's proxy and certificates).
  fetch: (url, init) => net.fetch(url, init),
  whisper: () => ({
    env: process.env,
    resourcesPath: process.resourcesPath,
    appRoot: app.getAppPath(),
    packaged: app.isPackaged,
    arch: process.arch,
    pathEnv,
  }),
  // The window only: a model download is not the browser's business.
  progress: (p) => win?.webContents.send(CH.meetingsModelProgress, p),
  meetingsDir: join(paths.home, "meetings"),
  // The hidden capture window (main/meetings/recorder.ts): its page and its own preload.
  capturePage: () =>
    process.env.ELECTRON_RENDERER_URL
      ? { url: `${process.env.ELECTRON_RENDERER_URL}/capture.html` }
      : { file: join(__dirname, "../renderer/capture.html") },
  capturePreload: join(__dirname, "../preload/capture.js"),
  // AppState.meetingLive is read in the state callback: send the state again now.
  onLive: () => sources.changed(),
  // Matching (spec §4): the session list as last built (once `claude agents` was read), the notes,
  // and one claude -p from an empty temp folder. The transcript reaches only that prompt.
  matching: {
    state: () => (latest && latest.sources.agents === "ok" ? latest : null),
    notes,
    claude: (o) =>
      claudeOnce({ run, claude: claudeBin, ...o, projectsDir: paths.projectsDir, prefix: "masterdeck-meeting-" }),
    // A quit may end MasterDeck before claudeOnce removes its folder: folders older than a run can
    // last (MATCH_TIMEOUT_MS is 5 minutes; main/meetings/ is not imported here) go at the next load.
    tidy: () => tidyScratch("masterdeck-meeting-", paths.projectsDir, 15 * 60_000),
  },
  notices: meetingNotices,
  // The Meetings page: changes to the window only; its questions and save dialogs on the Mac.
  changed: (id) => win?.webContents.send(CH.meetingsChanged, { id }),
  confirm: async (o) => {
    if (!win) return false;
    const choice = await dialog.showMessageBox(win, {
      type: "warning",
      buttons: ["Cancel", o.button],
      defaultId: 0,
      cancelId: 0,
      message: o.message,
      detail: o.detail,
    });
    return choice.response === 1;
  },
  saveFile: async (o) => {
    if (!win) return null;
    const r = await dialog.showSaveDialog(win, {
      defaultPath: join(app.getPath("downloads"), o.defaultName),
      filters: o.kind === "md" ? [{ name: "Markdown", extensions: ["md"] }] : [{ name: "WebM audio", extensions: ["webm"] }],
    });
    return r.canceled || !r.filePath ? null : r.filePath;
  },
  notice: (text) => {
    notifier.dispatch("meeting", { title: "MasterDeck · Meetings", body: text, target: {}, click: showWindow });
  },
  // The offer: a notification only; its click shows the window's Record popout. Nothing records
  // until the user presses Record there or on the rail's chip.
  offer: (app) => {
    notifier.dispatch("meeting", {
      title: "MasterDeck · Meetings",
      body: offerText(app),
      target: {},
      click: () => {
        if (showWindow()) win?.webContents.send(CH.meetingsShowRecord);
      },
    });
  },
  restart: async () => {
    if (!win) return false;
    // While recording, the recording's question is the only one (it stops the recording and says
    // Restart); else the plain one.
    if (!meetings.recording) {
      const choice = await dialog.showMessageBox(win, {
        type: "question",
        buttons: ["Cancel", "Restart"],
        defaultId: 1,
        cancelId: 0,
        message: "Restart MasterDeck?",
        detail: "Terminals in MasterDeck close. Claude sessions keep running in the background.",
      });
      if (choice.response !== 1) return false;
    }
    // A recording (one may have started while the plain question was open) asks first; relaunch
    // only once the quit can no longer be refused, so a "Keep recording" leaves no relaunch behind.
    if (meetings.recording && !quitConfirmed && !(await confirmStopRecording(win, "restart"))) return false;
    // quit, not exit: will-quit still closes the terminals and the remote line.
    relaunching = true;
    app.relaunch();
    app.quit();
    return true;
  },
});

/** What Setup needs to know: which tools are on PATH and who gh is logged in as. */
/** One tool of Setup's first step. */
async function setupTool(
  tool: SetupTool,
): Promise<{ ok: boolean; detail: string }> {
  const cmd: Record<SetupTool, [string, string[]]> = {
    claude: [claudeBin, ["--version"]],
    gh: ["gh", ["--version"]],
    python: [paths.python, ["--version"]],
    git: ["git", ["--version"]],
    jq: ["jq", ["--version"]],
  };
  if (!Object.hasOwn(cmd, tool)) return { ok: false, detail: "unknown tool" };
  const c = cmd[tool];
  // Tests of the install flow: these tools read as missing.
  if ((process.env.MASTERDECK_SETUP_MISSING ?? "").split(",").includes(tool))
    return { ok: false, detail: "not found (MASTERDECK_SETUP_MISSING)" };
  const r = await run(c[0], c[1], { timeoutMs: 15_000 });
  return {
    ok: r.code === 0,
    detail: (r.stdout || r.stderr).trim().split("\n")[0].slice(0, 80),
  };
}

async function ghAccounts(): Promise<{
  accounts: GhAccount[];
  error?: string;
}> {
  const r = await run("gh", ["auth", "status", "--hostname", "github.com"], {
    timeoutMs: 20_000,
  });
  const accounts = parseGhAccounts(r.stdout + "\n" + r.stderr);
  return accounts.length
    ? { accounts }
    : {
        accounts,
        error:
          (r.stderr || r.stdout).trim().slice(0, 300) || "gh is not logged in",
      };
}

const GH_LOGIN = /^[A-Za-z0-9-]{1,39}$/;

/** GH_TOKEN for one gh login (Setup's reads about an account, connected or not yet); null when gh has none. Never logged. */
async function tokenEnv(login: string): Promise<Record<string, string> | null> {
  const t = await run(
    "gh",
    ["auth", "token", "--hostname", "github.com", "--user", login],
    { timeoutMs: 15_000 },
  );
  const token = t.stdout.trim();
  return t.code === 0 && token ? { GH_TOKEN: token } : null;
}

// Set from the default config at load, so a state emitted before the first refreshAccounts (at
// launch, after loadConfig) does not start a second one.
let accountsKey = accountsKeyOf(getConfig());

/**
 * Tokens and settings files of the connected accounts (launch, config change, hourly). Resolves once
 * the local token reads are done; GitHub's health answers update ghAccounts in the background.
 */
async function refreshAccounts(): Promise<void> {
  const cfg = getConfig();
  accountsKey = accountsKeyOf(cfg);
  // A disconnected account's file stays while a live session still runs as it (until the agents
  // poll has answered, every session recorded in session-accounts.json counts as live).
  const inUse = accountsInUse(
    join(paths.home, "session-accounts.json"),
    latest && sources.isHealthy("agents") ? latest.sessions : null,
  );
  await accountEnv.refresh(cfg.accounts, inUse);
  sources.setGhAccounts(accountEnv.status());
  void refreshGhActive();
  void accountEnv
    .check()
    .then(() => sources.setGhAccounts(accountEnv.status()))
    .catch((e) => console.error(`accounts check: ${String(e)}`));
}

/**
 * gh's active login, for the Needs-you notice when it is not MasterDeck's primary (one account runs
 * as it). `gh config get user` reads gh's own config file: no network, so it can run every minute.
 */
async function refreshGhActive(): Promise<void> {
  const r = await run("gh", ["config", "get", "user", "-h", "github.com"], {
    timeoutMs: 5_000,
  });
  const login = r.stdout.trim();
  sources.setGhActive(r.code === 0 && GH_LOGIN.test(login) ? login : null);
}

/**
 * First launch of the multi-account version (see migrateLegacyConfig): in the background, since gh
 * auth status and gh api user go to the network; one account behaves as before meanwhile. The
 * config is re-read from the file after the waits (getConfig() lags the 2 s file watch).
 */
async function migrateAccounts(): Promise<void> {
  const r = await migrateLegacyConfig({
    read: () => sources.loadConfig(),
    activeLogin: async () => {
      const { accounts } = await ghAccounts();
      return (accounts.find((a) => a.active) ?? accounts[0])?.login ?? null;
    },
    run,
    backup: () =>
      copyFileSync(
        paths.config,
        join(dirname(paths.config), `config.backup.${Date.now()}.json`),
      ),
    save: (patch) => cli.configSave(patch),
  });
  if (r === "migrated") sources.loadConfig();
}

async function setupCheck(): Promise<SetupCheck> {
  const ok = async (cmd: string, args: string[]) =>
    (await run(cmd, args, { timeoutMs: 15_000 })).code === 0;
  const [ghOk, py, jq, git, user, status] = await Promise.all([
    ok("gh", ["--version"]),
    ok(paths.python, ["--version"]),
    ok("jq", ["--version"]),
    ok("git", ["--version"]),
    run("gh", ["api", "user", "--jq", ".login"], { timeoutMs: 20_000 }),
    run("gh", ["auth", "status"], { timeoutMs: 20_000 }),
  ]);
  const login = user.code === 0 ? user.stdout.trim() : "";
  // Several accounts print a block each, with that token's scopes. One account: the active
  // account's; two or more: only scopes every connected account has (see setupScopes).
  const accounts = parseGhAccounts(status.stdout + "\n" + status.stderr);
  const cfg = getConfig();
  const scopes = setupScopes(
    accounts,
    isMulti(cfg) ? cfg.accounts.map((a) => a.login) : null,
  ).join(",");
  const claudeOk = await ok(claudeBin, ["--version"]);
  return {
    claude: claudeOk ? claudeBin : null,
    gh: ghOk,
    ghUser: /^[A-Za-z0-9-]{1,39}$/.test(login) ? login : null,
    ghScopes: scopes
      .split(",")
      .map((s) => s.trim().replace(/^'|'$/g, ""))
      .filter(Boolean),
    python: py,
    jq,
    git,
  };
}

// The Meetings page's audio (spec §6): a scheme the player can stream and seek in. Registered
// before ready, as Electron requires; served on the window's session only (below).
protocol.registerSchemesAsPrivileged([
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

// Windows shows notifications only for an app with this id (the one the installer registers).
if (process.platform === "win32")
  app.setAppUserModelId("io.github.amntoppo.masterdeck");

app.whenReady().then(async () => {
  app.setName("MasterDeck");
  // A packaged app takes its icon from the bundle (build/icon.icns); `npm run dev` would show
  // Electron's, so the Dock gets the same icon from the source tree.
  if (!app.isPackaged && process.platform === "darwin") {
    const devIcon = join(__dirname, "../../build/icon.png");
    if (existsSync(devIcon)) app.dock?.setIcon(devIcon);
  }
  // Token and identity must agree. Judged by the token FILE (not by decrypting it), so a transient
  // Keychain error never signs the user out: a legacy pasted token (no identity) is removed, and an
  // identity whose token file is gone is cleared.
  {
    const hasTok = existsSync(remoteTokenFile());
    const st = account.state();
    if (hasTok && st.kind !== "signedIn") writeToken(remoteTokenFile(), null);
    else if (!hasTok && st.kind === "signedIn") account.signedOutRemotely("Signed out; sign in again");
  }
  pathEnv = await loginPath();
  claudeBin = await resolveClaude(env());
  updater = makeUpdater();
  setAppMenu(updater.state());
  logRelease(updater.state());
  registerIpc();
  // masterdeck-media://meeting/<id>/audio → that meeting's audio.webm, nothing else. The window's
  // session only: the capture window's partition has no such scheme, and the web bridge never relays it.
  session.defaultSession.protocol.handle(MEDIA_SCHEME, (req) => serveMeetingAudio(req, (id) => meetings.audioFile(id)));
  // Links made by babysit-ticket before MasterDeck kept its own: copied once.
  try {
    if (linkStore.importOnce()) sources.reloadLinks();
  } catch (e) {
    console.error(`ticket links import: ${String(e)}`);
  }
  try {
    macKey = await loadMacKey(join(paths.home, "browser-key"), keychain);
  } catch (e) {
    console.error(`browser key unreadable; browsers cannot connect: ${String(e)}`);
  }
  sources.setLinker(linkSession);
  const parked = new ParkedStore(join(paths.home, "parked-sessions.json"));
  sources.setParked((s) => parked.get(s));
  sources.statuslineInstalled = isInstalled(
    paths.claudeSettings,
    paths.installedTee,
  );
  if (sources.statuslineInstalled) {
    // settings.json points at the installed copy: keep it present and current with this app version.
    const r = refreshTee(paths.bundledTee, paths.installedTee);
    if (r) console.error(r);
  } else if (!SMOKE && process.env.MASTERDECK_NO_HOOK !== "1") {
    const r = installHook();
    if (!r.ok) console.error(r.message);
  }
  // Bundled skills: install the missing ones, update our own unmodified copies.
  if (process.env.MASTERDECK_NO_SKILLS !== "1") {
    const r = syncSkills(
      paths.bundledSkills,
      paths.skillsDir,
      app.getVersion(),
      readRemoved(skillsFile()),
    );
    for (const e of r.errors) console.error(e);
    sources.setSkills(r.skills);
  }
  // MasterDeck's mods: its folder is the marketplace Claude Code reads in place, so this version's
  // mods reach every session at its next reload (Needs you offers one for idle sessions).
  if (!SMOKE) {
    const r = mods.syncFolder();
    if (r.error) console.error(r.error);
  }
  sources.setModsReload(modsOffer);
  void mods.refresh().then(() => {
    modsNow(true);
    sources.changed();
  });
  // Once: older versions installed hooks for babysit-ticket, babysit-pr and queue. MasterDeck does
  // that work itself now; the skills stay for use by hand.
  if (
    process.platform !== "win32" &&
    !SMOKE &&
    process.env.MASTERDECK_NO_HOOK !== "1"
  ) {
    const marker = join(paths.home, "native-hooks.json");
    if (!existsSync(marker))
      try {
        // Nothing is switched off: self-review and board moves are Default-workflow steps now.
        const m = migrateLegacyHooks(paths.claudeSettings, paths.home);
        // Sessions running now keep the queue skill's hooks (read at their start): the deck hook
        // leaves /queue to those until they end (pruneLegacy below).
        if (m.removed.some((r) => r.startsWith("queue"))) deckHooks.markLegacy();
        writeFileSync(
          marker,
          JSON.stringify({ at: Date.now(), ...m }, null, 2) + "\n",
        );
      } catch (e) {
        console.error(`hook migration: ${String(e)}`);
      }
  }
  // Always in place; guardedBuiltin skips sessions whose workflow leaves pr-review out.
  if (
    process.platform !== "win32" &&
    !SMOKE &&
    process.env.MASTERDECK_NO_HOOK !== "1"
  ) {
    const g = installReviewGate(paths.claudeSettings, paths.home, paths.home, true);
    if (!g.ok) console.error(g.message);
  }
  refreshHooks();
  // MasterDeck's own hook: permissions answered from Needs you, exact statuses, API errors,
  // compactions, and the ticket's context after a compaction. New sessions pick it up.
  sources.onSettings = (st) => applyNativeTheme(st.theme);
  if (process.platform !== "win32") {
    try {
      deckHooks.setup();
      deckHooks.setMonitorsBy(sources.getSettings().monitorsBy);
      deckHooks.setAllowWorktree(sources.getSettings().alwaysAllowWorktree);
      sources.onSettings = (st) => {
        deckHooks.setMonitorsBy(st.monitorsBy);
        deckHooks.setAllowWorktree(st.alwaysAllowWorktree);
        applyNativeTheme(st.theme);
      };
      watches.load();
      setInterval(pumpWatches, 1000);
      // Held MasterDeck messages go once their session's prompt is empty (#123); not before the
      // session list is in (a message of a session not listed yet would be dropped).
      setInterval(() => {
        if (!sessionsLoaded || !latest) return;
        void sender
          .pumpHeld(latest.sessions, sendMasterUp(false, latest.master.kind))
          .catch((e) => console.error(`held messages: ${String(e)}`));
      }, 2_000);
      sources.setDeckHooks(deckHooks, (sid) => {
        const s = summaries.get(sid);
        return s ? { text: s.text, at: s.at } : null;
      });
      if (
        !SMOKE &&
        process.env.MASTERDECK_NO_HOOK !== "1" &&
        !deckHooksInstalled(paths.claudeSettings)
      ) {
        const r = installDeckHooks(
          paths.claudeSettings,
          paths.home,
          deckHooks.script,
        );
        if (!r.ok) console.error(r.message);
      }
      // Status and queue-off with the deck hook in place (refreshHooks ran before it was).
      refreshHooks();
    } catch (e) {
      console.error(`MasterDeck hooks: ${String(e)}`);
    }
  }
  // Workflows: older installs had one hook per step; now one per trigger, reading each session's copy.
  if (
    process.platform !== "win32" &&
    !SMOKE &&
    process.env.MASTERDECK_NO_HOOK !== "1"
  ) {
    try {
      workflows().migrate();
      seedWorkflows();
      const r = syncWorkflowHooks();
      if (!r.ok) console.error(r.message);
    } catch (e) {
      console.error(`workflow hooks: ${String(e)}`);
    }
  } else if (!SMOKE) {
    // Without the hooks (Windows, MASTERDECK_NO_HOOK) the templates are still there to pick and edit.
    seedWorkflows();
  }
  // PR watch (all platforms): rows join the monitors in Details; review offers for its PRs step aside.
  sources.setWatchInfo(() => [
    ...watches.info(),
    ...prWatch.info(latest?.sessions ?? []),
    ...autoReview.info(),
  ]);
  sources.setPrWatches((sessions) => prWatch.rows(sessions));
  prWatch.load();
  autoReview.load();
  sources.setAutoReview(() => autoReview.view());
  reviewBatch.load();
  sources.setReviewBatch(() => reviewBatch.view());
  // Only PRs whose session can take a message now: a parked session's offer stays in Needs you.
  sources.setWatchedPrs(() =>
    prWatch.watched(
      latest?.sessions ?? [],
      (s) =>
        canSend(
          s,
          ptys.isAlive(`s:${s.key}`),
          latest?.master.kind === "attached" ||
            latest?.master.kind === "elsewhere",
        ).ok,
    ),
  );
  // Threads a session replied to and left open wait on the user (#177).
  sources.setPrThreads(() => prWatch.openThreads());
  setInterval(() => void prWatch.poll(), 60_000);
  // Automate Review: a read every 2 minutes per tab that has it on (at once when switched on), and
  // the next PR typed into a review session as soon as its turn is over.
  if (!SMOKE)
    setInterval(() => {
      try {
        if (autoReview.due()) void autoReview.poll().catch((e) => console.error(`auto review: ${String(e)}`));
        autoReview.deliver();
      } catch (e) {
        console.error(`auto review: ${String(e)}`);
      }
      // Review selected: what the review sessions' post scripts logged.
      try {
        reviewBatch.tick();
      } catch (e) {
        console.error(`review batch: ${String(e)}`);
      }
    }, 2_000);
  // Schedules: every 30 s, and at once when the Mac wakes (missed runs, as each schedule says).
  if (!SMOKE) {
    setInterval(() => void scheduler.tick(), SCHED_TICK_MS);
    // A fresh session list first: the one from before the sleep would end runs as never seen.
    powerMonitor.on("resume", () =>
      void sources.refreshAgents().finally(() => void scheduler.tick()),
    );
  }
  // `/btw` typed in a terminal: a stat of history.jsonl every 2 s, a read only when it grew.
  if (!SMOKE) setInterval(pollBtw, 2_000);
  // The builder's drafts, and tickets the Board's session created: cheap checks each second.
  setInterval(() => {
    try {
      prWatch.deliver(latest?.sessions ?? []);
    } catch (e) {
      console.error(`PR watch: ${String(e)}`);
    }
    try {
      readCreatedTickets();
      void pumpTicketRequests();
    } catch (e) {
      console.error(`tickets: ${String(e)}`);
    }
    try {
      readDraft();
    } catch (e) {
      console.error(`workflow draft: ${String(e)}`);
    }
  }, 1000);
  // The microphone and screen capture: never for the window, only for the meetings capture
  // partition and only while the user agrees. Sets handlers only; asks macOS nothing.
  guardSessions(app, session, () => meetingsAgreed(sources.getSettings()));
  // Packaged builds own masterdeck:// (electron-builder's `protocols` declares it in the bundle and
  // the installer too); a dev or isolated run never takes it from the installed app.
  if (app.isPackaged && process.env.MASTERDECK_ISOLATED !== "1" && !SMOKE)
    app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
  createWindow();
  // Started by a link (Windows/Linux pass it as an argument; so can a test run on any platform).
  {
    const link = deepLinkArg(process.argv.slice(1));
    if (link) openDeepLink(link);
  }
  // Meetings' Delete audio after timer: timers only now; the first look is minutes later.
  meetings.background();
  // The OS switching light/dark while the setting is System.
  nativeTheme.on("updated", () => win?.setBackgroundColor(themeBg()));
  sources.setResumer((e) =>
    resumeBg(e.sessionId, e.name, e.cwd, null, e.bgId),
  );
  // Accounts before the first GitHub reads: with two or more, each read needs its account's token.
  // Only the local token reads are awaited; nothing here waits on the network.
  try {
    sources.loadConfig();
    await refreshAccounts();
  } catch (e) {
    console.error(`accounts: ${String(e)}`);
  }
  if (!SMOKE)
    void migrateAccounts().catch((e) =>
      console.error(`accounts migration: ${String(e)}`),
    );
  setInterval(() => void refreshAccounts(), 3_600_000);
  setInterval(() => void refreshGhActive().catch(() => {}), 60_000);
  // A mod's first heartbeat (Tools → Mods, the reload offer) is read by the state callback only.
  sources.idleSig = () => JSON.stringify(Object.entries(deckHooks.modBeats()).map(([id, b]) => [id, b.version, b.mods]));
  sources.start();
  // Nobody looking: the polls that only keep the screen fresh slow down (Sources.setQuiet). The
  // window says when it changes; a browser coming or going and the power source are seen by the tick.
  powerMonitor.on("on-battery", applyQuiet);
  powerMonitor.on("on-ac", applyQuiet);
  setInterval(applyQuiet, 5_000);
  // The window was made before start() read settings.json: put it on the saved theme now (still hidden).
  applyNativeTheme(sources.getSettings().theme);
  // Updates: what the last install left, then a check in 30 s and every 6 h (settings are read now).
  if (!SMOKE) updater?.start();
  syncRemote();
  if (SMOKE) {
    setTimeout(() => {
      console.log(
        "SMOKE FAIL: no healthy state within 30 s",
        JSON.stringify(latest?.errors ?? []),
      );
      app.exit(1);
    }, 30_000);
  }
  // Dev aid: MASTERDECK_CAPTURE=<png> saves a screenshot of the window (after running
  // MASTERDECK_CAPTURE_JS in the page, if set) and quits.
  const capture = process.env.MASTERDECK_CAPTURE;
  if (capture) {
    // Test runs only: the capture script can ask for named screenshots along the way.
    reg.handle("test:shot", async (_e, name: string) => {
      const img = await win?.webContents.capturePage();
      const file = join(
        dirname(capture),
        `${String(name).replace(/[^\w.-]/g, "_")}.png`,
      );
      if (img) writeFileSync(file, img.toPNG());
      return file;
    });
    setTimeout(async () => {
      const js = process.env.MASTERDECK_CAPTURE_JS;
      if (js)
        console.log(
          "capture js:",
          await win?.webContents
            .executeJavaScript(js)
            .catch((e) => `error ${e}`),
        );
      setTimeout(
        async () => {
          const img = await win?.webContents.capturePage();
          if (img) writeFileSync(capture, img.toPNG());
          console.log(`captured ${capture}`);
          app.exit(0);
        },
        Number(process.env.MASTERDECK_CAPTURE_WAIT ?? 4000),
      );
    }, 8000);
  }
  app.on("activate", () => {
    // Not getAllWindows(): the hidden meetings capture window is one.
    if (!win) createWindow();
  });
});

app.on("window-all-closed", () => app.quit());

// Quitting while a meeting is recorded asks first, in the window (spec §2).
app.on("before-quit", (e) => {
  if (quitConfirmed || !meetings.recording) return;
  e.preventDefault();
  void confirmStopRecording(win).then((stop) => {
    if (stop) app.quit();
  });
});

// Cmd+Q skips window-all-closed; clean up here so no `claude attach` outlives the app.
app.on("will-quit", () => {
  // macOS: a ready update is swapped in after this quit (no relaunch); a Restart now is already under
  // way; MasterDeck's own Restart (a relaunch) leaves it for the next quit.
  updater?.onQuit(relaunching);
  updater?.stop();
  cloud?.stop();
  peerStore.flush();
  sender.killAll();
  btwAsker.stopAll();
  watches.killAll();
  ptys.closeAll();
  sources.stop();
  // Kills a whisper-cli still running (its chunk is transcribed at the next start); loads nothing.
  meetings.quit();
});
