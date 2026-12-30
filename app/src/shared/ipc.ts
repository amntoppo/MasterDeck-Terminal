import type { Ticket } from "./ticket";
import type { LinkOffer } from "./deepLink";
import type {
  BoardCreateResult,
  BoardPlanResult,
  BoardProgress,
} from "./boardCreate";
import type { MenuAnswer } from "./ask";
import type { PrSummary } from "./prSummary";
import type { SubIssue } from "./subIssues";
import type { WatchEvent } from "./watches";
import type { PrDetail } from "./prDetail";
import type { PrReviewRequest } from "./prReview";
import type { Settings } from "./settings";
import type { UpdateState } from "./updates";
import type { MeetingsAnswer, MeetingsGrant, RecordAnswer } from "./meetings";
import type { ModelOp, ModelProgress, ModelsAnswer } from "./meetingModels";
import type { MuteCheckAnswer } from "./meetingMute";
import type { ExportKind, MeetingGetAnswer, MeetingsListAnswer } from "./meetingsPage";
import type { CleanRequest, MeetingsCleanAnswer, MeetingsJanitorAnswer } from "./meetingJanitor";
import type { HistoryHit, TranscriptWindow } from "./history";
import type { StandupCommit } from "./standup";
import type { WorktreeClass, WorktreeInfo } from "./janitor";
import type { TokensByDay } from "./tokens";
import type { SessionActivity } from "./hours";
import type { GhAccount } from "./ghAuth";
import type { SetupWindowRequest } from "./setupClaude";
import type { Note, NoteChange, NoteInput, NoteMeta, SaveResult } from "./notes";
import type { BtwAskResult, BtwEntry, BtwEvent } from "./btw";
import type { SchedInput, SchedList } from "./sched";
import type { ActivityEvent } from "./activityLog";
import type { ChangeList, DiffRead, FileList, FileRead } from "./sessionFiles";
import type { DiffBase } from "./sessionTabs";
import type { HookEntry } from "./workflow";
import type {
  CustomTrigger,
  Flow,
  WorkflowDoc,
  WorkflowTemplate,
  MonitorDef,
} from "./flow";
import type { FlowProgress } from "./flowTrack";
import type { DraftCheck, DraftMonitor, DraftSkill } from "./flowBuilder";

/** A workflow the builder session wrote, as MasterDeck read and checked it. */
/** A ticket to create from the Board. */
/** Clone (#136): what the dialog sends. Main finds the session by key and takes its ids and folder from its own list. */
export interface CloneRequest {
  key: string;
  name: string;
  /** What the clone should do next; empty: none. */
  prompt?: string;
  /** Link the clone to the original's ticket (off: board flow and PR watch stay with the original). */
  keepTicket?: boolean;
}

export interface NewTicket {
  repo: string;
  title: string;
  body: string;
  /** The board (owner/number) and the status (column) it goes in. */
  project: string;
  status: string;
  assignees: string[];
  labels: string[];
  milestone: string;
  /** A sprint title, "@current", or "" for none; `sprintField` is the board's iteration field. */
  sprint: string;
  sprintField: string;
  /** The GitHub account it is created as (two or more accounts). */
  account?: string;
}

export interface WorkflowDraft {
  name: string | null;
  flow: Flow;
  /** New triggers and skills the builder made for it (installed only when it is applied). */
  triggers: CustomTrigger[];
  skills: DraftSkill[];
  monitors: DraftMonitor[];
  check: DraftCheck;
  at: number;
}

export interface WorkflowStatus extends FlowProgress {
  /** The template its copy came from; null: it follows the Default. */
  from: string | null;
}
import type { SessionSummary } from "./summary";
import type { RewindDiff, RewindMode, RewindPreview, RewindResult } from "./rewind";
import type { VizAnswer, VizDetail } from "./visualize";
import type { ProcsAll, ProcsAnswer } from "./sessionProcs";

export type SetupTool = "claude" | "gh" | "python" | "git" | "jq";

/** A change to a session's queue; remove and move name the item by index and text. */
export type QueueEdit =
  | { op: "add"; text: string }
  | { op: "remove"; index: number; text: string }
  | { op: "move"; index: number; text: string; to: number }
  | { op: "clear" };

export interface JanitorRow extends WorktreeInfo {
  cls: WorktreeClass;
  reason: string;
}

export interface Template {
  name: string;
  text: string;
  builtin?: boolean;
}
import type {
  AppState,
  CliResult,
  ResumeResult,
  DraftAssign,
  PaneSpec,
  SetupCheck,
} from "./types";

import type { StatePart } from "./statePart";

export const CH = {
  state: "state:update",
  /** To the Mac's window only: the parts of the state that changed (`StatePart`). */
  statePart: "state:part",
  focusSession: "app:focusSession",
  showNeedsYou: "app:showNeedsYou",
  showInboxItem: "app:showInboxItem",
  getState: "state:get",
  watchStop: "watch:stop",
  watchEvents: "watch:events",
  accountSignIn: "account:signIn",
  accountCancel: "account:cancel",
  accountReopen: "account:reopen",
  accountUseCode: "account:useCode",
  accountProviders: "account:providers",
  accountEmail: "account:email",
  accountSignOut: "account:signOut",
  accountManage: "account:manage",
  browserDecide: "browser:decide",
  browserRevoke: "browser:revoke",
  approve: "cli:approve",
  reject: "cli:reject",
  draftAssign: "cli:draftAssign",
  assign: "cli:assign",
  refresh: "cli:refresh",
  setFocus: "app:setFocus",
  setVisible: "app:setVisible",
  openExternal: "app:openExternal",
  openLink: "app:openLink",
  openEditor: "app:openEditor",
  procsList: "procs:list",
  procsOutput: "procs:output",
  procsAll: "procs:all",
  openPort: "procs:openPort",
  copy: "app:copy",
  stopSession: "session:stop",
  stopOtherSession: "session:stopOther",
  stopSessions: "session:stopMany",
  setManualStatus: "session:setManualStatus",
  statuslineInstall: "statusline:install",
  statuslineUninstall: "statusline:uninstall",
  masterStart: "master:start",
  ptyOpen: "pty:open",
  ptyWrite: "pty:write",
  ptyResize: "pty:resize",
  ptyClose: "pty:close",
  ptyData: "pty:data",
  ptyExit: "pty:exit",
  confirm: "app:confirm",
  boardRefresh: "board:refresh",
  teamPrsRefresh: "prs:refresh",
  setupCheck: "setup:check",
  setupTool: "setup:tool",
  ghAccounts: "setup:ghAccounts",
  setupClaudePrepare: "setup:claudePrepare",
  setupClaudePoll: "setup:claudePoll",
  setupClaudeAnswer: "setup:claudeAnswer",
  ghUser: "setup:ghUser",
  ghOwners: "setup:ghOwners",
  configDetect: "config:detect",
  configDetectAll: "config:detectAll",
  configSave: "config:save",
  pickFolder: "app:pickFolder",
  worktreeInfo: "start:worktreeInfo",
  worktreeCreate: "start:worktreeCreate",
  skillReinstall: "skills:reinstall",
  skillRemove: "skills:remove",
  workflowGet: "workflow:get",
  summaryGet: "summary:get",
  summaryMake: "summary:make",
  summaryPost: "summary:post",
  workflowSave: "workflow:save",
  workflowTemplateSave: "workflow:templateSave",
  workflowTemplateDelete: "workflow:templateDelete",
  workflowBuiltinRestore: "workflow:builtinRestore",
  sessionWorkflowGet: "workflow:sessionGet",
  workflowStatus: "workflow:status",
  workflowLoopHistory: "workflow:loopHistory",
  workflowLoopStop: "workflow:loopStop",
  workflowLoopMore: "workflow:loopMore",
  workflowBuilderPrepare: "workflow:builderPrepare",
  workflowDraft: "workflow:draft",
  workflowDraftGet: "workflow:draftGet",
  workflowDraftDiscard: "workflow:draftDiscard",
  workflowDraftApply: "workflow:draftApply",
  workflowTriggerDelete: "workflow:triggerDelete",
  sessionWorkflowSave: "workflow:sessionSave",
  linkSession: "session:link",
  peersSet: "peers:set",
  peersSync: "peers:sync",
  modSet: "mod:set",
  phonesList: "phones:list",
  phoneRevoke: "phones:revoke",
  teamsList: "teams:list",
  teamGet: "teams:get",
  teamAct: "teams:act",
  teamPresence: "teams:presence",
  teamHide: "teams:hide",
  shareCreate: "share:create",
  shareLink: "share:link",
  shareRevoke: "share:revoke",
  shareRevokeAll: "share:revokeAll",
  // Hand over a session to a teammate (#215): the Mac's window only.
  handoverTargets: "handover:targets",
  handoverPreview: "handover:preview",
  handoverOffer: "handover:offer",
  handoverCancel: "handover:cancel",
  handoverFolder: "handover:folder",
  handoverAccept: "handover:accept",
  handoverDecline: "handover:decline",
  sessionGroupsAct: "sessionGroups:act",
  sharedPrAct: "sharedPr:act",
  sharedPrLog: "sharedPr:log",
  modsInstall: "mods:install",
  modsUninstall: "mods:uninstall",
  modsReload: "mods:reload",
  setSprint: "board:sprint",
  prSummary: "pr:summary",
  prDetail: "pr:detail",
  issueBody: "issue:body",
  issueSubIssues: "issue:subIssues",
  shellPrepare: "shell:prepare",
  ticketMemory: "ticket:memory",
  assignIssue: "issue:assign",
  assignableUsers: "issue:assignable",
  defaultModel: "models:default",
  startHere: "session:startHere",
  sendText: "session:sendText",
  heldSend: "held:send",
  heldDrop: "held:drop",
  answerMenu: "session:answerMenu",
  inboxAct: "inbox:act",
  queueList: "queue:list",
  queueEdit: "queue:edit",
  queueSendNext: "queue:sendNext",
  getSettings: "settings:get",
  setSettings: "settings:set",
  notifyTest: "notify:test",
  ghLogin: "accounts:login",
  trust: "claude:trust",
  openClaudeIn: "claude:openIn",
  openClaude: "claude:open",
  autoOpen: "app:autoOpen",
  setStatus: "board:setStatus",
  standupCommits: "standup:commits",
  janitor: "janitor:list",
  removeWorktree: "janitor:removeWorktree",
  removeSession: "janitor:removeSession",
  searchHistory: "history:search",
  historyTranscript: "history:transcript",
  templates: "templates:list",
  saveTemplate: "templates:save",
  deleteTemplate: "templates:delete",
  notesList: "notes:list",
  notesGet: "notes:get",
  notesSearch: "notes:search",
  notesSave: "notes:save",
  notesDelete: "notes:delete",
  schedList: "sched:list",
  schedSave: "sched:save",
  schedDelete: "sched:delete",
  schedEnable: "sched:enable",
  schedRunNow: "sched:runNow",
  schedChanged: "sched:changed",
  activityList: "activity:list",
  activityChanged: "activity:changed",
  showSchedules: "app:showSchedules",
  /** A masterdeck:// link matched no session (the window only). */
  linkMissed: "app:linkMissed",
  /** A masterdeck:// link's session is not listed: offer Resume / New session (the window only). */
  linkOffer: "app:linkOffer",
  meetingsSetup: "meetings:setup",
  meetingsConsent: "meetings:consent",
  meetingsPermission: "meetings:permission",
  meetingsModel: "meetings:model",
  meetingsModelProgress: "meetings:modelProgress",
  meetingsRestart: "meetings:restart",
  meetingsStart: "meetings:start",
  meetingsStop: "meetings:stop",
  meetingsPause: "meetings:pause",
  meetingsMicOff: "meetings:micOff",
  meetingsMuteCheck: "meetings:muteCheck",
  meetingsRetry: "meetings:retry",
  meetingsRematch: "meetings:rematch",
  meetingsList: "meetings:list",
  meetingsGet: "meetings:get",
  meetingsRename: "meetings:rename",
  meetingsDelete: "meetings:delete",
  meetingsDeleteAudio: "meetings:deleteAudio",
  meetingsExport: "meetings:export",
  meetingsChanged: "meetings:changed",
  meetingsJanitor: "meetings:janitor",
  meetingsClean: "meetings:clean",
  meetingsNotNow: "meetings:notNow",
  meetingsShowRecord: "meetings:showRecord",
  notesChanged: "notes:changed",
  filesList: "files:list",
  filesRead: "files:read",
  diffList: "diff:list",
  diffFile: "diff:file",
  vizRead: "viz:read",
  vizDetail: "viz:detail",
  rewindPreview: "viz:rewindPreview",
  rewindDiff: "viz:rewindDiff",
  rewind: "viz:rewind",
  btwList: "btw:list",
  btwAsk: "btw:ask",
  btwStop: "btw:stop",
  btwRemove: "btw:remove",
  btwEvent: "btw:event",
  resumeSession: "session:resume",
  workspaceRepos: "app:workspaceRepos",
  ticketCreate: "ticket:create",
  ticketBuilderPrepare: "ticket:builderPrepare",
  prReviewPrepare: "pr:reviewPrepare",
  autoReviewSet: "pr:autoReviewSet",
  reviewBatchAdd: "pr:reviewBatchAdd",
  reviewBatchCancel: "pr:reviewBatchCancel",
  reviewBatchRetry: "pr:reviewBatchRetry",
  prWatchSet: "prWatch:set",
  ticketsCreated: "ticket:created",
  ticketRepoMeta: "ticket:repoMeta",
  startClaude: "session:startClaude",
  cloneSession: "session:clone",
  accountFor: "accounts:for",
  folderExists: "fs:folderExists",
  resumeStopped: "session:resumeStopped",
  tokensByDay: "costs:tokensByDay",
  updateState: "update:state",
  updateCheck: "update:check",
  updateDownload: "update:download",
  updateRestart: "update:restart",
  updateLater: "update:later",
  updateChanged: "update:changed",
  updateOpen: "update:open",
  hoursActivity: "costs:hoursActivity",
  hoursExport: "costs:hoursExport",
  dismissStopped: "session:dismissStopped",
  boardOpen: "board:open",
  boardRepos: "board:repos",
  boardCreatePlan: "board:createPlan",
  boardCreate: "board:create",
  boardCreateRetry: "board:createRetry",
  boardCreateProgress: "board:createProgress",
} as const;

export interface AssignRequest {
  issue: number;
  /** The issue's repo (owner/name); null or missing: the primary issue repo. */
  repo?: string | null;
  name: string;
  cwd: string;
  prompt: string;
  /** The existing proposal the draft came from, if any. */
  proposalId: number | null;
  /** True when the user changed the name or text of an existing proposal. */
  edited: boolean;
  /** The existing proposal is already approved (waiting for a spawn); just spawn it. */
  approved: boolean;
  /** ASSIGN (default) or PRREVIEW. */
  kind?: "ASSIGN" | "PRREVIEW";
  /** `claude --model` for the new session; absent: the default model. */
  model?: string;
  /** `claude --permission-mode` for the new session (plan, acceptEdits, auto); absent: Claude Code's default. */
  permissionMode?: string;
  /** The workflow template the session starts with; absent: the default. */
  workflow?: string;
  /** Another GitHub account than the issue's default (the Start dialog's Account field). */
  account?: string;
  /** The board (owner/number) the issue's card is on, when known: the default account is then
   * the one its card's calls use (`accountForCard`). Main keeps it only when Setup selects it. */
  project?: string | null;
  /** owner/name: main picks the folder (this repository's checkout, else its account's workspace)
   * and `cwd` is only the fallback. A PR review names its PR's repository. */
  cwdRepo?: string;
  /** Try again: `proposalId` is the proposal a failed start left held. It is spawned again as it
   * is (its own name, folder, model and account), never replaced by a new one. */
  retry?: boolean;
  /** Session keys to link the new session to (two-way). */
  peers?: string[];
  /** The session list's tab (#171) the new session goes into once listed; "all" or absent: none. */
  group?: string;
}

export interface PtyOpenResult {
  ok: boolean;
  /** Output produced before this view mounted (replayed into xterm). */
  replay: string;
  /** Sequence number at the end of `replay`. */
  seq: number;
  exited: boolean;
  message?: string;
}

/** The API the preload script exposes as `window.deck`. */
export interface DeckApi {
  platform: string;
  home: string;
  getState(): Promise<AppState | null>;
  /** Stop a monitor MasterDeck runs (its session is told). */
  watchStop(id: string): Promise<boolean>;
  /** A monitor's or PR watch's last events, newest first (Session details → GitHub). A read. */
  watchEvents(id: string): Promise<WatchEvent[]>;
  /** Start the browser sign-in with this provider (progress arrives as AppState.account). */
  accountSignIn(provider: "google" | "github" | "apple"): Promise<void>;
  accountCancel(): Promise<void>;
  /** Reopen the pending sign-in page (the URL stays in main). */
  accountReopen(): Promise<void>;
  accountUseCode(): Promise<void>;
  accountProviders(): Promise<string[]>;
  accountEmail(a: { email: string; password: string; create: boolean; name?: string }): Promise<{ ok: boolean; message: string }>;
  accountSignOut(): Promise<void>;
  accountManage(): Promise<void>;
  /** Answer a browser's approval prompt (AppState.browserRequests). */
  browserDecide(id: string, allow: boolean): Promise<void>;
  /** Revoke an approved browser here and on the backend. */
  browserRevoke(id: string): Promise<{ ok: boolean }>;
  onState(cb: (s: AppState) => void): () => void;
  /**
   * The Mac's window only: the state's changed parts, instead of `onState`'s whole state each
   * time. A deck that has it sends nothing on `onState`; the first state comes from `getState`.
   */
  onStatePart?(cb: (part: StatePart) => void): () => void;
  onFocusSession(cb: (sessionKey: string) => void): () => void;
  onShowNeedsYou(cb: () => void): () => void;
  /** A notification for a Needs-you item was clicked: show that item. */
  onShowInboxItem(cb: (id: string) => void): () => void;
  approve(id: number): Promise<CliResult>;
  reject(id: number): Promise<CliResult>;
  /** `cwd`: a folder the user chose (the desktop's folder picker; ignored from the web app).
   * `account`: another connected account than the ticket's: its workspace is looked in. */
  draftAssign(
    issue: Ticket,
    title?: string,
    url?: string,
    cwd?: string,
    account?: string,
  ): Promise<{ ok: true; draft: DraftAssign } | { ok: false; message: string }>;
  setSprint(sprint: string): void;
  /** What earlier sessions on a ticket did (their saved summaries), newest first. */
  ticketMemory(
    ticket: Ticket,
  ): Promise<{ name: string; at: number; text: string }[]>;
  /** Before + Shell opens in a git checkout: put it on its default branch (stashing changes). */
  shellPrepare(dir: string): Promise<{ ok: boolean; message: string | null }>;
  /** The GitHub description of an issue, for the Start session dialog. */
  issueBody(
    ticket: Ticket,
  ): Promise<{ ok: true; body: string } | { ok: false; message: string }>;
  /** An issue's sub-issues, for the Board's popups (Assign and Start session). A read. */
  issueSubIssues(
    ticket: Ticket,
  ): Promise<{ ok: true; subIssues: SubIssue[] } | { ok: false; message: string }>;
  /** A PR's checks, reviews, unresolved threads and comments (Session details → GitHub). A read. */
  prDetail(
    url: string,
    /** Past the one-minute cache (Visualize's GitHub bar, which says when it checked). */
    fresh?: boolean,
  ): Promise<{ ok: true; detail: PrDetail } | { ok: false; message: string }>;
  prSummary(
    url: string,
    /** The board of the card it was opened from: a PR of a repository no account lists is read as that board's account. */
    project?: string | null,
  ): Promise<{ ok: true; pr: PrSummary } | { ok: false; message: string }>;
  /** Resume a session that runs in another terminal as a background session here. */
  startHere(o: {
    sessionId: string;
    name: string;
    cwd: string;
    pid: number | null;
    stopOther: boolean;
  }): Promise<CliResult>;
  /** Type text into a session as if the user typed it (open tab, hidden attach, or via master). */
  sendText(sessionKey: string, text: string): Promise<CliResult>;
  /** A held MasterDeck message (#123): Send now (never over text in the prompt). */
  heldSend(id: string): Promise<CliResult>;
  /** A held MasterDeck message: Discard. */
  heldDrop(id: string): Promise<CliResult>;
  /** Answer the question on a session's AskUserQuestion menu (`question` as shown), or 'submit' its review. */
  answerMenu(
    sessionKey: string,
    question: string | null,
    answer: MenuAnswer | "submit",
  ): Promise<CliResult>;
  /** Act on a Needs-you item (shared/inbox.ts): its actions, or dismiss / snooze {minutes} / wake. */
  inboxAct(
    id: string,
    type: string,
    payload?: Record<string, unknown>,
  ): Promise<CliResult>;
  /** A session's /queue (~/.claude/queue/<sessionId>.jsonl, run by MasterDeck's hook), first to run first. */
  queueList(sessionId: string): Promise<string[]>;
  queueEdit(
    sessionId: string,
    edit: QueueEdit,
  ): Promise<CliResult & { items: string[] }>;
  /** Take the first queued prompt and type it into the session now (for an idle session). */
  queueSendNext(sessionKey: string): Promise<CliResult>;
  getSettings(): Promise<Settings>;
  setSettings(s: Settings): Promise<Settings>;
  /** Settings → Notifications: one test notification through every available channel. */
  notifyTest(): Promise<CliResult>;
  onAutoOpen(cb: (sessionKey: string) => void): () => void;
  /** Needs you → Log in: open a terminal tab running gh auth login for this account. */
  onGhLogin(cb: (login: string) => void): () => void;
  /**
   * Has Claude Code been allowed to work in this folder (its trust prompt was accepted there)?
   * `waitSeconds`: keep looking until it is, that long at most. null: not known. Read only.
   */
  trust(cwd: string, waitSeconds?: number): Promise<boolean | null>;
  /** Open Claude there…: a terminal tab running `claude` in the folder, for the user to answer its trust prompt. */
  openClaudeIn(cwd: string): Promise<CliResult>;
  onOpenClaude(cb: (cwd: string) => void): () => void;
  /** Move a ticket to a board column (BoardOps). */
  setStatus(issue: Ticket, status: string): Promise<CliResult>;
  standupCommits(
    sinceMs: number,
    dirs: string[],
    untilMs?: number,
  ): Promise<StandupCommit[]>;
  /** `force` skips the shared gh cache for PR status (the Refresh button). */
  janitor(liveDirs: string[], force?: boolean): Promise<JanitorRow[]>;
  removeWorktree(
    repo: string,
    path: string,
    force: boolean,
  ): Promise<CliResult>;
  removeSession(bgId: string): Promise<CliResult>;
  searchHistory(query: string): Promise<HistoryHit[]>;
  /** A found session's conversation, for the History reader (only transcripts under ~/.claude/projects). */
  historyTranscript(
    path: string,
    query: string,
    focus: string | null,
  ): Promise<TranscriptWindow | null>;
  templates(): Promise<Template[]>;
  saveTemplate(t: Template): Promise<Template[]>;
  deleteTemplate(name: string): Promise<Template[]>;
  /** The user's notes (MASTERDECK_HOME/notes): titles and previews. A body is read with notesGet. */
  notesList(): Promise<NoteMeta[]>;
  notesGet(id: string): Promise<Note | null>;
  /** Ids of the notes whose title, text or ticket has every word of the query. */
  notesSearch(query: string): Promise<string[]>;
  /** Refused as a conflict when the stored note is not the version `base` names, unless `force` (the user's Keep mine). */
  notesSave(input: NoteInput): Promise<SaveResult>;
  /** `base`: only if the note is still that version (else `conflict`). */
  notesDelete(id: string, base?: number): Promise<{ ok: boolean; message?: string; conflict?: true }>;
  /** Schedules (#140): every schedule with its next run, and their last runs. */
  schedList(): Promise<SchedList>;
  /** Add (no id) or change a schedule; checked in main (`normalizeSchedule`). */
  schedSave(input: SchedInput & { id?: string }): Promise<{ ok: true; id: string } | { ok: false; message: string }>;
  /** The schedule and its history go; sessions it started go on. Callers ask first. */
  schedDelete(id: string): Promise<{ ok: boolean; message: string }>;
  /** Pause (false) or resume (true); resumed, it counts from now. */
  schedEnable(id: string, on: boolean): Promise<{ ok: boolean; message: string }>;
  /** Start a run now (refused while one runs when the schedule skips overlaps). */
  schedRunNow(id: string): Promise<{ ok: boolean; message: string }>;
  /** A schedule or run changed: list again. */
  onSchedChanged(cb: () => void): () => void;
  /** The Dashboard's activity log (#183): events with since ≤ at ≤ until, newest first; [] for a bad or over-31-day range. */
  activityList(since: number, until: number): Promise<ActivityEvent[]>;
  /** The activity log changed (at most every 2 s): list again. */
  onActivityChanged(cb: () => void): () => void;
  /** A schedule's notification without a session was clicked: show Schedules. */
  onShowSchedules(cb: () => void): () => void;
  /** A masterdeck:// link (shared/deepLink.ts) opened no session: what to tell the user. */
  onLinkMissed(cb: (message: string) => void): () => void;
  /** A masterdeck:// link's session is not listed: the window asks to resume it or start a new one. */
  onLinkOffer(cb: (offer: LinkOffer) => void): () => void;
  /**
   * Settings → Meetings' state (macOS, the window only). Reads macOS's grants without asking
   * anything (getMediaAccessStatus).
   */
  meetingsSetup(): Promise<MeetingsAnswer>;
  /** I agree (true) or Turn off meetings (false): stores or clears the consent. Asks macOS nothing. */
  meetingsConsent(agree: boolean): Promise<MeetingsAnswer>;
  /**
   * Allow the microphone, the Mac's sound or Accessibility, only after consent: asks macOS (the
   * microphone's or Accessibility's prompt), checks the sound, or opens System Settings at its
   * pane when the grant was refused.
   */
  meetingsPermission(kind: MeetingsGrant): Promise<MeetingsAnswer>;
  /**
   * The speech model (Settings → Meetings): its state, pick one (stored as settings.meetings.model),
   * download it (also picks it; progress through onMeetingsModelProgress), cancel, remove.
   */
  meetingsModel(op: ModelOp, id?: string): Promise<ModelsAnswer>;
  onMeetingsModelProgress(cb: (p: ModelProgress) => void): () => void;
  /** Restart MasterDeck after a confirmation on the Mac (macOS may want it after a permission). */
  meetingsRestart(): Promise<{ ok: boolean; message?: string }>;
  /**
   * Record a meeting (the rail, ⌘K; macOS, the window only, after consent and the microphone's
   * grant). The title is optional. Without a speech model it records anyway and says the
   * transcript waits. AppState.meetingLive follows.
   */
  meetingsStart(title?: string): Promise<RecordAnswer>;
  /** Stop: the last chunks are written, then transcription takes over. */
  meetingsStop(): Promise<RecordAnswer>;
  /** Pause (true) or resume (false): the paused time is left out of the audio and the transcript. */
  meetingsPause(paused: boolean): Promise<RecordAnswer>;
  /**
   * The Record popout's Mic off in the recording (true) or back to following the meeting app
   * (false); only while recording, reset at the next recording. AppState.meetingLive.mic follows.
   */
  meetingsMicOff(on: boolean): Promise<RecordAnswer>;
  /**
   * Settings → Meetings' Check mute reading (macOS, the window only, after consent): md-mute reads
   * every meeting app for about 3 s and says per app what it reads and why. Asks macOS nothing.
   */
  meetingsMuteCheck(): Promise<MuteCheckAnswer>;
  /** Try again on a meeting whose transcription failed: its chunks still on disk are queued again. */
  meetingsRetry(id: string): Promise<{ ok: boolean; message?: string }>;
  /** Match again: the meeting's notes the user never edited are removed, then it is matched to sessions again (one claude -p). */
  meetingsRematch(id: string): Promise<{ ok: boolean; message?: string }>;
  /**
   * The Meetings page (macOS, the window only): the meetings that started in [from, to), newest
   * first, without transcripts. Works after Turn off meetings too (nothing is recorded then).
   */
  meetingsList(from: number, to: number): Promise<MeetingsListAnswer>;
  /** One meeting with its transcript; marks its "notes added" Needs-you item seen. */
  meetingsGet(id: string): Promise<MeetingGetAnswer>;
  meetingsRename(id: string, title: string): Promise<{ ok: boolean; message?: string }>;
  /** Delete a meeting after a native question on the Mac (its notes stay). */
  meetingsDelete(id: string): Promise<{ ok: boolean; message?: string }>;
  /** Delete a meeting's audio after a native question (the transcript stays). */
  meetingsDeleteAudio(id: string): Promise<{ ok: boolean; message?: string }>;
  /** Save the transcript (Markdown) or the audio (.webm) through a save dialog. */
  meetingsExport(id: string, kind: ExportKind): Promise<{ ok: boolean; message?: string }>;
  /** A meeting changed (its state, title, transcript) or, null, the list did. The window only. */
  onMeetingsChanged(cb: (c: { id: string | null }) => void): () => void;
  /** Janitor → Meetings (macOS, the window only): every meeting with its audio's and transcript's size. */
  meetingsJanitor(): Promise<MeetingsJanitorAnswer>;
  /**
   * Janitor's Delete audio / Delete meetings on the picked meetings (the window asked first). The
   * meeting being recorded is skipped; notes stay.
   */
  meetingsClean(req: CleanRequest): Promise<MeetingsCleanAnswer>;
  /** Not now on the offer to record a call (AppState.meetingLive.offer): it goes, and that call is not offered again. */
  meetingsNotNow(): Promise<{ ok: boolean; message?: string }>;
  /** The offer's notification was clicked: show the rail's Record popout. The window only. */
  onMeetingsShowRecord(cb: () => void): () => void;
  onNotesChanged(cb: (c: NoteChange) => void): () => void;
  /** The files in a session's folder (its own `cwd`), for Details → Files and ⌘P. Read only. */
  filesList(key: string): Promise<FileList>;
  /** One file of a session's folder for a file tab, or why it is not shown (binary, too large …). */
  filesRead(key: string, path: string): Promise<FileRead>;
  /** The changed files of a session's folder against HEAD or the merge base (Details → Diff). */
  diffList(key: string, base: DiffBase): Promise<ChangeList>;
  /** One changed file's diff for a diff tab. */
  diffFile(key: string, path: string, base: DiffBase): Promise<DiffRead>;
  /** A session's side questions (Tools → BTW), oldest first: asked there and `/btw` typed in its terminal. */
  btwList(key: string): Promise<BtwEntry[]>;
  /** Ask a side question about a session, as `/btw` does; the answer comes as btw events. */
  btwAsk(key: string, question: string): Promise<BtwAskResult>;
  btwStop(key: string, id: string): Promise<boolean>;
  btwRemove(key: string, id: string): Promise<boolean>;
  onBtwEvent(cb: (e: BtwEvent) => void): () => void;
  /** Create an issue on a board (tt.sh create); `dryRun` checks it without creating anything. */
  ticketCreate(
    req: NewTicket & { dryRun?: boolean },
  ): Promise<CliResult & { url?: string; number?: number }>;
  /** Set up the Board's ticket session: its briefing and where the + was clicked. */
  ticketBuilderPrepare(
    ctx: unknown,
  ): Promise<CliResult & { canContinue: boolean }>;
  /**
   * Set up a PR tab's review session (Pull requests → Review with Claude): its briefing, and its
   * context (the tab's filters, the selected PR, looked up in MasterDeck's own list). Called again
   * when the selection or the filters change; `canContinue`: the folder has a conversation to continue.
   */
  prReviewPrepare(
    req: PrReviewRequest,
  ): Promise<CliResult & { canContinue: boolean }>;
  /**
   * A PR tab's Automate Review and Merge automatically switches (#157), with what main needs to act
   * for the tab (its name, account, filters); `forget`: the tab was closed. A browser may not turn
   * Merge automatically on.
   */
  autoReviewSet(
    tabId: string,
    sw: { review: boolean; merge: boolean; name: string; account?: string; filters: PrReviewRequest["filters"]; forget?: boolean; follow?: boolean },
  ): Promise<CliResult>;
  /**
   * Review selected (#176): the ticked PRs join the tab's batch (looked up in MasterDeck's own list,
   * written beside the guard for the post script). `prompt`: the line to type into the tab's session.
   */
  reviewBatchAdd(req: {
    tabId: string;
    urls: string[];
    /** The tab's account (two or more accounts). */
    account?: string;
  }): Promise<CliResult & { prompt?: string }>;
  /** Cancel batch: no more posts for what is not posted yet; `forget`: the tab was closed (the window only). */
  reviewBatchCancel(tabId: string, forget?: boolean): Promise<CliResult>;
  /** Retry one PR of the batch (failed, skipped, cancelled or stuck), as the tab's account (two or more accounts); `prompt`: the line to type. */
  reviewBatchRetry(tabId: string, url: string, account?: string): Promise<CliResult & { prompt?: string }>;
  /**
   * Watch a PR, or stop watching it (#182), for a PR tab, as its account. `pr`: a link,
   * `owner/repo#123`, or `#123` / `123` in the tab's primary repository (its Repo filter `repo`,
   * else the account's issue repository). Starting validates the PR on GitHub; a PR already
   * watched keeps its watch (`reused`). Stopping a watch a session's own PR started asks first.
   */
  prWatchSet(req: { pr: string; on: boolean; tabId: string; tabName: string; account?: string; repo?: string }): Promise<CliResult & { reused?: boolean }>;
  /** Tickets the Board's session created. */
  onTicketsCreated(
    cb: (t: { url: string; number: number }[]) => void,
  ): () => void;
  /** Labels, open milestones and assignable people of a repo. */
  ticketRepoMeta(
    repo: string,
  ): Promise<{ labels: string[]; milestones: string[]; assignees: string[] }>;
  /** The workspace and its repos (the + menu). */
  workspaceRepos(): Promise<{ name: string; path: string }[]>;
  /** Start a Claude session without a ticket, in a folder (the + menu). */
  startClaude(req: {
    name: string;
    cwd: string;
    prompt?: string;
    model?: string;
    workflow?: string;
    mode?: string;
    /** The GitHub account it works as (two or more connected); omitted: the folder's account. */
    account?: string;
    /** Session keys to link the new session to (two-way). */
    peers?: string[];
  }): Promise<CliResult>;
  /** Clone (#136): a new background session from a copy of this session's conversation. */
  cloneSession(req: CloneRequest): Promise<CliResult>;
  /** Resume an ended session's conversation in the background (History, the Board, the Start dialog). */
  resumeSession(
    sessionId: string,
    name: string,
    cwd: string | null,
    account?: string,
  ): Promise<ResumeResult>;
  /** A new session's default GitHub account for this folder; null with one account. */
  accountFor(cwd: string): Promise<string | null>;
  /** Whether this absolute path is a folder that exists (the New Claude session dialog's remembered folder). */
  folderExists(path: string): Promise<boolean>;
  /** Resume every background session the last restart stopped (AppState.stoppedByRestart). */
  resumeStopped(): Promise<CliResult>;
  /** Tokens per day for these sessions, from their transcripts (the Costs view). */
  tokensByDay(sessionIds: string[]): Promise<Record<string, TokensByDay>>;
  /**
   * In-app updates (Settings → Updates; the Mac's window only, never a browser). The state is not in
   * AppState: read it here and follow onUpdateChanged.
   */
  updateState(): Promise<UpdateState>;
  /** Check for updates now (with automatic downloads on, an offer downloads at once). */
  updateCheck(): Promise<UpdateState>;
  /** Download the offered update (automatic downloads off), or try a failed download again. */
  updateDownload(): Promise<UpdateState>;
  /** Restart now: install the ready update and relaunch (asks first while a meeting is recorded). */
  updateRestart(): Promise<{ ok: boolean; message?: string }>;
  /** Remind me later: no ready prompt for four hours (this run only). */
  updateLater(): Promise<UpdateState>;
  /** The update state changed (phase, progress, offer …). */
  onUpdateChanged(cb: (s: UpdateState) => void): () => void;
  /** The app menu's Check for Updates… was chosen: show Settings → Updates. */
  onUpdateOpen(cb: () => void): () => void;
  /** When each of these sessions was active since `since` (epoch ms; sessions with nothing since left out), and the account its time goes to (the Costs view's Hours; the window only). */
  hoursActivity(sessionIds: string[], since: number): Promise<Record<string, SessionActivity>>;
  /** Save this CSV where the user picks (a save dialog, `name` its suggested file name); the path, or null when cancelled. */
  hoursExport(csv: string, name: string): Promise<string | null>;
  dismissStopped(): Promise<void>;
  /**
   * Who can be assigned an issue of this repository (none: the primary issue repo), read as the
   * repository's account when the Assign popup opens; kept an hour in main. A read.
   */
  assignableUsers(
    repo: string | null,
  ): Promise<{ ok: true; users: string[] } | { ok: false; message: string }>;
  /** Make `login` the only assignee (GitHub REST). */
  assignIssue(
    issue: Ticket,
    login: string,
    current: string[],
  ): Promise<CliResult>;
  assign(req: AssignRequest): Promise<CliResult & { proposalId?: number }>;
  /** The model set in ~/.claude/settings.json (what "Default" starts), or null. */
  defaultModel(): Promise<string | null>;
  refresh(): Promise<CliResult>;
  refreshBoard(): Promise<CliResult>;
  /** Fetch every PR in the org; with `maxAgeMs`, only when the list is older than that. */
  refreshTeamPrs(maxAgeMs?: number): Promise<CliResult>;
  /** Setup: which tools are installed and whether gh is logged in. */
  setupCheck(): Promise<SetupCheck>;
  /** One tool of Setup's first step: installed (and runs)? */
  setupTool(tool: SetupTool): Promise<{ ok: boolean; detail: string }>;
  /** The github.com accounts gh is logged in to. */
  ghAccounts(): Promise<{ accounts: GhAccount[]; error?: string }>;
  /** Setup's "Let Claude do it": a fresh folder (briefing, helper) for a new conversation. */
  setupClaudePrepare(): Promise<CliResult>;
  /**
   * Setup's Claude session: claims its helper's requests (answering MasterDeck's own), and returns
   * the ones the window answers plus discover's data for logins not in `known`.
   */
  setupClaudePoll(known: string[]): Promise<{ requests: SetupWindowRequest[]; found: Record<string, unknown> }>;
  /** The window's answer to one of those requests. */
  setupClaudeAnswer(id: string, answer: unknown): Promise<boolean>;
  /** Setup: the commit name and email a newly connected account starts with (its GitHub name, its noreply email). */
  ghUser(login: string): Promise<{ name: string; email: string }>;
  /** The active account's login and the organizations it belongs to. */
  ghOwners(): Promise<{ user: string | null; orgs: string[]; error?: string }>;
  /** Setup: repos, projects and (for a project) statuses GitHub has for an owner. */
  configDetect(
    owner: string,
    project?: number,
  ): Promise<{ ok: true; data: unknown } | { ok: false; message: string }>;
  /** `master config detect --all`: every owner gh can reach, with repos and boards (statuses guessed); as this account (omitted: gh's active one). */
  configDetectAll(login?: string): Promise<
    { ok: true; data: unknown } | { ok: false; message: string }
  >;
  /** Setup: save settings (merged into the config file), then reload everything. */
  configSave(patch: unknown): Promise<CliResult>;
  pickFolder(start?: string): Promise<string | null>;
  /** The Start dialog's "Create worktree": is this folder a git checkout, and which branches has it (a read). */
  worktreeInfo(
    cwd: string,
  ): Promise<{ ok: true; root: string; base: string; branches: string[] } | { ok: false; message: string }>;
  /** Make the ticket's worktree (a new branch from `base`) under the checkout's `.claude/worktrees/`; the session then starts in `cwd`. */
  worktreeCreate(
    cwd: string,
    branch: string,
    base: string,
  ): Promise<{ ok: true; cwd: string; branch: string; base: string } | { ok: false; message: string }>;
  /** Install a bundled skill (or replace the copy there); a skill removed before is added back. */
  skillReinstall(name: string): Promise<CliResult>;
  /** Take a bundled skill out of ~/.claude/skills (kept in its backup folder) and keep it out. */
  skillRemove(name: string): Promise<CliResult>;
  /** Every hook Claude Code runs, the skills a stage can use, and the custom steps. */
  workflowGet(): Promise<{
    hooks: HookEntry[];
    skills: { name: string; description: string }[];
    /** The default workflow. */
    flow: Flow | null;
    templates: WorkflowTemplate[];
    /** The custom trigger library. */
    triggers: CustomTrigger[];
    /** The monitor library. */
    monitors: MonitorDef[];
    /** Built-ins the user deleted that can be written back (Restore built-ins). */
    builtinsRemoved: string[];
  }>;
  /** Save the default workflow (what new sessions copy). */
  workflowSave(flow: Flow): Promise<CliResult>;
  /** Save a template (a new one when `id` is null; 'default' is the default workflow). */
  workflowTemplateSave(
    id: string | null,
    name: string,
    flow: Flow,
  ): Promise<
    CliResult & {
      id?: string;
      /** On a saved built-in: the store's state of it (edited, renamed …) after the save. */
      builtin?: WorkflowTemplate["builtin"];
    }
  >;
  workflowTemplateDelete(id: string): Promise<CliResult>;
  /** Write a built-in back as shipped (Restore original), or with null every deleted one. */
  workflowBuiltinRestore(id: string | null): Promise<CliResult>;
  /** Set up the workflow builder's folder for the workflow open on the canvas. */
  workflowBuilderPrepare(
    templateId: string,
  ): Promise<CliResult & { canContinue: boolean }>;
  /** The builder's latest draft (checked), and each new one as it is written. */
  workflowDraftGet(): Promise<WorkflowDraft | null>;
  onWorkflowDraft(cb: (d: WorkflowDraft | null) => void): () => void;
  /** Discard the draft (after asking): the workflow, its new triggers and skills. */
  workflowDraftDiscard(): Promise<CliResult>;
  /** Install the draft's triggers and skills, then save it to a template (or a new one). */
  workflowDraftApply(
    target: { templateId: string } | { newName: string },
  ): Promise<CliResult & { id?: string }>;
  /** Remove a custom trigger from the library. */
  workflowTriggerDelete(id: string): Promise<CliResult>;
  /** What a session's workflow last did (the Workflow line in Details). */
  workflowStatus(sessionId: string): Promise<WorkflowStatus | null>;
  /** A workflow loop's every round and the end of its progress file. */
  workflowLoopHistory(
    sessionId: string,
    loopId: string,
  ): Promise<import("./loops").LoopHistory>;
  /** Stop a running workflow loop (the session's next turn end lets it finish). */
  workflowLoopStop(sessionId: string, loopId: string): Promise<CliResult>;
  /** Give a loop stopped at a limit 5 more iterations, and nudge the session if it is idle. */
  workflowLoopMore(sessionId: string, loopId: string): Promise<CliResult>;
  /** A session's own workflow; null while it follows the default. */
  sessionWorkflowGet(sessionId: string): Promise<WorkflowDoc | null>;
  /** Change a session's workflow (`from`: the template it now comes from, if one was applied). */
  sessionWorkflowSave(
    sessionId: string,
    flow: Flow,
    from?: string | null,
  ): Promise<CliResult>;
  /** The saved summary of a session, and whether its transcript grew since. */
  summaryGet(
    sessionKey: string,
  ): Promise<{ summary: SessionSummary | null; stale: boolean }>;
  /** Summarize a session now (a one-off `claude -p`, about 20 s). */
  summaryMake(
    sessionKey: string,
  ): Promise<
    { ok: true; summary: SessionSummary } | { ok: false; message: string }
  >;
  /** Post the saved summary as a comment on the session's issue. */
  summaryPost(sessionKey: string): Promise<CliResult>;
  /** Link a session to an issue (MasterDeck's LinkStore). */
  linkSession(
    issue: Ticket,
    sessionId: string,
    cwd: string | null,
  ): Promise<CliResult>;
  /** Link (on) or unlink (off) two sessions to each other (Session.key); two-way. */
  peersSet(a: string, b: string, on: boolean): Promise<CliResult>;
  /** Linked sessions → Sync now: summarize this session and refresh what its peers see. */
  peersSync(sessionKey: string): Promise<CliResult>;
  /** Tools → Mods: switch one mod (plugin name) on or off in this session (Session.key). */
  modSet(sessionKey: string, mod: string, on: boolean): Promise<CliResult>;
  /** Settings → Team (#143): the account's teams, one team's members and invites, and one change. */
  /** Settings → Account → Phones (#223): the phones signed in to the account, and signing one out. */
  phonesList(): Promise<import("./mobilePush").PhoneAnswer<{ phones: import("./mobilePush").PhoneRow[] }>>;
  phoneRevoke(id: string): Promise<import("./mobilePush").PhoneAnswer>;
  teamsList(): Promise<import("./teams").TeamAnswer<{ teams: import("./teams").TeamRow[] }>>;
  teamGet(id: string): Promise<import("./teams").TeamAnswer<{ team: import("./teams").TeamDetail }>>;
  teamAct(op: import("./teams").TeamOp): Promise<import("./teams").TeamAnswer<{ id?: string; teamDeleted?: boolean }>>;
  /** The Board: teammates working on these tickets. Asked while the Board is on screen, never kept in the state. */
  teamPresence(tickets: import("./teams").TicketRef[]): Promise<import("./teams").TeamAnswer<{ entries: import("./remote").TeamPresence[] }>>;
  /** Session menu → Hide from team: the session is left out of what this Mac tells its teams. */
  teamHide(sessionKey: string, hidden: boolean): Promise<CliResult>;
  /** Session menu → Share read-only… (#214): a link that shows this session's terminal and details, for `ttl` seconds. The Mac's window only. */
  shareCreate(sessionKey: string, ttl: number): Promise<{ ok: true; id: string; link: string } | { ok: false; message: string }>;
  /** An open link again, for copying; null when it is not open. The Mac's window only. */
  shareLink(id: string): Promise<string | null>;
  shareRevoke(id: string): Promise<CliResult>;
  shareRevokeAll(): Promise<CliResult>;
  /** Hand over a session to a teammate (#215). Teammates a session can be offered to. */
  handoverTargets(): Promise<{ ok: true; targets: import("./handoverWire").HandoverTarget[] } | { ok: false; message: string }>;
  /** Where the session's work stands in git and how large its conversation is: what the dialog warns about. */
  handoverPreview(sessionKey: string): Promise<
    | { ok: true; branch: string | null; pushed: boolean | null; dirty: number; bytes: number; ticket: { repo: string; number: number } | null }
    | { ok: false; message: string }
  >;
  /** Seal the conversation for the teammate's Macs and offer it. The session goes on untouched until they accept. */
  handoverOffer(sessionKey: string, target: { teamId: string; userId: string; name: string }): Promise<CliResult>;
  handoverCancel(id: string): Promise<CliResult>;
  /** The folder MasterDeck would start an offered session in (the repository's checkout), if it finds one. */
  handoverFolder(id: string): Promise<{ cwd: string; found: boolean } | null>;
  /** Start a session here from an offered conversation, in the folder the user picked. */
  handoverAccept(id: string, folder: string): Promise<CliResult>;
  handoverDecline(id: string): Promise<CliResult>;
  /** Details → GitHub → Shared PR: make this session a PR's main session or a contributor to it, leave it, or tell it its role again. */
  sharedPrAct(op: import("./sharedPr").SharedPrOp): Promise<CliResult>;
  /** The newest lines of a shared PR's work log (what contributor sessions pushed). */
  sharedPrLog(url: string): Promise<import("./sharedPr").SharedLogAnswer>;
  /** The session list's tabs: add, rename, move or remove one, or put a session in one (shared/sessionGroups GroupOp). */
  sessionGroupsAct(op: import("./sessionGroups").GroupOp): Promise<CliResult & { id?: string }>;
  /** Settings / Setup → Mods: install MasterDeck's mods in Claude Code (marketplace, every mod, prependPlugins). */
  modsInstall(): Promise<CliResult>;
  /** Take them out again (every mod, the marketplace, prependPlugins). */
  modsUninstall(): Promise<CliResult>;
  /** Type /reload-plugins into every idle session that runs older mods (or none). */
  modsReload(): Promise<CliResult>;
  setBoardOpen(open: boolean): void;
  /** Repository view: the repositories the Board tab on screen shows. MasterDeck reads the issues of the ones it does not hold yet (or holds for over an hour); it writes nothing. */
  boardRepos(repos: string[]): void;
  /** Create a GitHub board (on the Mac only): what would be created for this account (omitted: the only one). Reads GitHub, writes nothing. */
  boardCreatePlan(account?: string): Promise<BoardPlanResult>;
  /** Create it, after a confirmation on the Mac; progress arrives through onBoardCreateProgress. */
  boardCreate(req: { account?: string; title: string }): Promise<BoardCreateResult>;
  /** Add the issues the last run could not add. */
  boardCreateRetry(account?: string): Promise<BoardCreateResult>;
  onBoardCreateProgress(cb: (p: BoardProgress) => void): () => void;
  setFocus(sessionId: string | null): void;
  setVisible(sessionIds: string[]): void;
  openExternal(url: string): void;
  /** A link clicked in a terminal: http or https only (`isWebLink`), anything else is ignored. */
  openLink(url: string): void;
  /** The session's running processes: its Claude Code shells, what runs below them, their ports (Details). */
  /**
   * Visualize (#189): what a session did, from its transcript. Answers what changed after `since`
   * for the model of `epoch` ("" and 0: everything); `more` means ask again at once. Read only.
   */
  vizRead(key: string, since: number, epoch: string): Promise<VizAnswer>;
  /** One step's whole input and output; `around` adds the conversation around it. */
  vizDetail(key: string, id: string, around?: boolean): Promise<VizDetail>;
  /** Rewind (#200): the files that going back to before prompt `uuid` would restore, from Claude Code's saved copies. Read only. */
  rewindPreview(key: string, uuid: string): Promise<RewindPreview>;
  /** What it would do to one of those files, as a patch. */
  rewindDiff(key: string, uuid: string, path: string): Promise<RewindDiff>;
  /** Rewind the session with Claude Code's own /rewind, typed into its terminal. `interrupt`: stop its turn first. */
  rewind(key: string, uuid: string, mode: RewindMode, interrupt: boolean): Promise<RewindResult>;
  procsList(key: string): Promise<ProcsAnswer>;
  /** The last few KB one of them wrote, when its output goes to a file (a background command). */
  procsOutput(key: string, pid: number): Promise<{ ok: true; text: string } | { ok: false; message: string }>;
  /** Every session's running processes, and the strays listening in their folders (the Dashboard). */
  procsAll(): Promise<ProcsAll>;
  /** Open a local server in the browser: `http://localhost:<port>` (or an IP literal); anything else is refused. */
  openPort(url: string): void;
  openEditor(dir: string): Promise<CliResult>;
  copy(text: string): void;
  stopSession(bgId: string, name: string): Promise<CliResult>;
  /** Stop a session running in another terminal (its claude process), after a confirmation. */
  stopOtherSession(pid: number, name: string): Promise<CliResult>;
  /** Cleanup: stop these sessions (by key) after one confirmation; `stopped` lists the keys that stopped. */
  stopSessions(keys: string[]): Promise<CliResult & { stopped?: string[] }>;
  /** Set a session's status by hand (a StatusKey); null goes back to automatic. */
  setManualStatus(key: string, status: string | null): Promise<CliResult>;
  statuslineInstall(): Promise<CliResult>;
  statuslineUninstall(): Promise<CliResult>;
  masterStart(): Promise<CliResult>;
  ptyOpen(
    id: string,
    spec: PaneSpec,
    cols: number,
    rows: number,
  ): Promise<PtyOpenResult>;
  ptyWrite(id: string, data: string): void;
  ptyResize(id: string, cols: number, rows: number): void;
  ptyClose(id: string): void;
  onPtyData(id: string, cb: (data: string, seq: number) => void): () => void;
  onPtyExit(id: string, cb: (code: number) => void): () => void;
}
