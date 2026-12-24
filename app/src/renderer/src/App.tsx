import {
  sameTicket,
  ticketKey,
  ticketLabel,
  ticketOf,
  ticketUrl,
  type Ticket,
} from "@shared/ticket";
import { sameDataProps, steady } from "./stableProps";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sessionForIssue, sessionTicket } from "@shared/derive";
import { mergePresence } from "@shared/remotePresence";
import { meetingsAgreed } from "@shared/meetings";
import type { AppState, Issue, Session, BoardCard } from "@shared/types";
import type { AssignRequest, CloneRequest } from "@shared/ipc";
import { CloneDialog } from "./components/CloneDialog";
import { AssignDialog } from "./components/AssignDialog";
import { TrustNote, useTrust } from "./components/TrustFix";
import { isNotTrusted, pendingPane, retryRequest } from "@shared/trust";
import { AssignPopup } from "./components/AssignPopup";
import { BroadcastDialog } from "./components/BroadcastDialog";
import {
  CommandPalette,
  type PaletteAction,
} from "./components/CommandPalette";
import { CostsView } from "./components/CostsView";
import { JanitorView } from "./components/HygieneViews";
import { DashboardView } from "./components/DashboardView";
import { MeetingsView, type MeetingTarget } from "./components/MeetingsView";
import { meetingsHere, setMeetingOpener } from "./meetingLinks";
import { PrsView } from "./components/PrsView";
import { BrowserApproval } from "./components/BrowserApproval";
import { WebConfirm } from "./components/WebConfirm";
import { confirmPending } from "./webConfirm";
import { SetupDialog } from "./components/SetupDialog";
import {
  SprintSummaryDialog,
  StandupDialog,
} from "./components/SummaryDialogs";
import { BoardView } from "./components/BoardView";
import { PrPopup } from "./components/PrPopup";
import type { WatchTabRef } from "./components/WatchEye";
import { NotesPanel, type NotesTarget } from "./components/NotesPanel";
import { useNotes } from "./notes";
import { StartHereDialog } from "./components/StartHereDialog";
import { LinkDialog } from "./components/LinkDialog";
import { MasterPane, masterPaneId } from "./components/MasterPane";
import { ConnectGithub } from "./components/ConnectGithub";
import { RestoreBanner } from "./components/RestoreBanner";
import { UpdateBanner, UpdatePrompt } from "./components/Updates";
import { useUpdate } from "./updates";
import { badge } from "@shared/updates";
import { SkillsDialog } from "./components/SkillsDialog";
import { WorkflowView } from "./components/WorkflowView";
import { SchedulesView } from "./components/SchedulesView";
import { Sidebar, type View } from "./components/Sidebar";
import { can, isWeb, keyPlatform, screenOk, shortcutOk, usePhone, webStartView } from "./web";
import { accountLabel, isMulti } from "@shared/accounts";
import { SessionAccount } from "./components/AccountBits";
import { QUICK_KEYS } from "./quickKeys";
import { TasksView } from "./components/TasksView";
import { PhoneBar, Rail, type PhoneScreen } from "./components/Rail";
import {
  NewSessionDialog,
  type NewAction,
  type NewSessionReq,
} from "./components/NewMenu";
import { Inspector, type InspectorTab } from "./components/Inspector";
import { SettingsView, type SettingsSection } from "./components/SettingsView";
import { WorktreesDialog } from "./components/WorktreesDialog";
import { HistoryDialog } from "./components/HistoryDialog";
import { FindBar, type FindTarget } from "./components/FindBar";
import { cycle, matchShortcut } from "@shared/shortcuts";
import { TerminalView, terminalKey, typeInto } from "./components/TerminalView";
import { SessionTabBody, SessionTabRow } from "./components/SessionTabs";
import { HeldBar } from "./components/HeldBar";
import { QuickOpen } from "./components/QuickOpen";
import { sessionTabs, useSessionTabs } from "./sessionTabsStore";
import { TERMINAL_ID, VISUALIZE_ID, tabId } from "@shared/sessionTabs";
import { VisualizeTab } from "./components/visualize/VisualizeTab";
import { resumedSession, type ResumeTarget } from "@shared/resumeOpen";
import type { LinkOffer } from "@shared/deepLink";
import { LinkOfferDialog } from "./components/LinkOfferDialog";
import { relativeTo } from "@shared/filePath";
import { deck, load, save, ShownContext, useAppState } from "./deck";
import { pickGroup } from "./sessionGroupPick";
import { savedPref, useTheme, useWebThemePref } from "./theme";

type Tab =
  | { id: string; kind: "session"; key: string }
  | {
      id: string;
      kind: "shell";
      cwd: string;
      title: string;
      /** A gh auth login tab (Needs you → Log in): never restored. */
      login?: string;
      /** Plain `claude` in `cwd`, for the user to answer its trust prompt (Open Claude there…): never restored. */
      claude?: true;
      /** When Open Claude there… was pressed again for it: an exited one starts again. */
      asked?: number;
    }
  /** A session being started from the Start dialog; becomes a session tab when it appears. */
  | {
      id: string;
      kind: "pending";
      name: string;
      issue: number;
      startedAt: number;
      /** A new session from the Start dialog or a review. */
      req?: AssignRequest;
      /** Or: a session from another terminal, resumed here. */
      here?: HereOpts;
      /** Or: a new Claude session without a ticket (the + menu). */
      claude?: NewSessionReq;
      /** Or: a clone of a session (#136). */
      clone?: CloneRequest;
      /** Or: a stopped session resumed (History, the Board, the Start dialog), until it runs. */
      resumed?: ResumeTarget;
      error?: string;
      proposalId?: number;
    };

const MIN_MASTER = 300;
const MIN_PANEL = 340;
const SIDE_W = 272;
const MIN_SIDE = 200;
const MAX_SIDE = 560;

type HereOpts = {
  sessionId: string;
  name: string;
  cwd: string;
  pid: number | null;
  stopOther: boolean;
  linkIssue: Ticket | null;
};

function paneIdFor(tab: Tab): string {
  return tab.kind === "session" ? `s:${tab.key}` : tab.id;
}

export function App() {
  const state = useAppState();
  // The window follows the Mac's setting; a browser its own choice (theme.ts).
  const webTheme = useWebThemePref();
  useTheme(isWeb() ? webTheme : (state?.settings.theme ?? savedPref()));
  // Phone layout (web, narrow window): one screen at a time and a bottom tab bar. Never true in Electron.
  const phone = usePhone();
  const remote = useMemo(
    () => mergePresence(state?.browsers, state?.remoteClients),
    [state?.browsers, state?.remoteClients],
  );
  const [tabs, setTabs] = useState<Tab[]>(() =>
    load<Tab[]>("tabs", []).filter((t) =>
      t.kind === "session"
        ? typeof t.key === "string"
        : t.kind === "shell" && !t.login && !t.claude,
    ),
  );
  const [active, setActive] = useState<string | null>(() =>
    load<string | null>("active", null),
  );
  const [split, setSplit] = useState<string | null>(null);
  // Tabs restored from the last run start their terminal only after a click: attaching resumes a
  // parked background session, which should never happen just because the app launched.
  const [armed, setArmed] = useState<Set<string>>(() => new Set());
  const arm = useCallback(
    (id: string) =>
      setArmed((cur) => (cur.has(id) ? cur : new Set(cur).add(id))),
    [],
  );
  const activate = useCallback(
    (id: string) => {
      setActive(id);
      arm(id);
      setPhoneScreen("main");
    },
    [arm],
  );
  const [assigning, setAssigning] = useState<Issue | null>(null);
  const [linking, setLinking] = useState<Issue | null>(null);
  const [prCard, setPrCardRaw] = useState<BoardCard | null>(null);
  // The PR popup's Review with Claude: the Pull requests view's panel, when it was opened from there.
  const [prReview, setPrReview] = useState<{ run: () => void; watch?: WatchTabRef } | null>(null);
  const setPrCard = (c: BoardCard | null) => {
    setPrReview(null);
    setPrCardRaw(c);
  };
  // The card and "me" of the Board tab it was clicked in (the tab's account with two or more).
  const [assignCard, setAssignCard] = useState<{
    card: BoardCard;
    me: string | null;
  } | null>(null);
  const issueOf = useCallback(
    (card: BoardCard): Issue =>
      state?.issues.find((i) => sameTicket(i, card)) ?? {
        number: card.number,
        repo: card.repo ?? null,
        project: card.project ?? null,
        title: card.title,
        url: card.url,
        status: card.status,
        currentSprint: true,
        assignedToMe: true,
      },
    [state?.issues],
  );
  // Master's column width (% of the window), on every screen; the Terminals panel's width.
  const [masterPct, setMasterPct] = useState<number>(() =>
    load("masterPct", isWeb() ? 26 : 34),
  );
  const [inspPct, setInspPct] = useState<number>(() => load("inspPct", isWeb() ? 22 : 28));
  // The Master button (top right, every screen) shows or hides master; hidden, it stays attached.
  const [masterOpen, setMasterOpen] = useState(() =>
    load<boolean>("masterOpen", true),
  );
  const [view, setView] = useState<View>(() => {
    // Open on (#183): the web's choice is this browser's; the Mac's comes with the first state (below).
    if (isWeb() && webStartView() === "dashboard") return "dashboard";
    const v = load<string>("view", isWeb() ? "tasks" : "terminals");
    return (
      [
        "dashboard",
        "terminals",
        "board",
        "prs",
        "tasks",
        "costs",
        "janitor",
        "workflow",
        "schedules",
        "settings",
        ...(meetingsHere() ? (["meetings"] as View[]) : []),
      ] as View[]
    ).includes(v as View)
      ? (v as View)
      : "terminals";
  });
  // The view this launch opened on, and whether the Mac's Open on was applied (once; the web's is above).
  const [bootView] = useState(view);
  const [startApplied, setStartApplied] = useState(isWeb);
  // Phone only: the session list, the open screen (a terminal or a view), or master; and the panel sheet.
  const [phoneScreen, setPhoneScreen] = useState<PhoneScreen>(() =>
    view === "terminals" ? "list" : "main",
  );
  const [phonePanel, setPhonePanel] = useState(false);
  useEffect(() => {
    if (view !== "terminals") setPhoneScreen("main");
  }, [view]);
  // The panel sheet belongs to the terminal screen: leaving it (Sessions, Master, a view) closes it.
  useEffect(() => {
    if (phoneScreen !== "main" || view !== "terminals") setPhonePanel(false);
  }, [phoneScreen, view]);
  const [palette, setPalette] = useState(false);
  // ⌘P: the session whose files it picks from.
  const [quickOpen, setQuickOpen] = useState<Session | null>(null);
  // History (⌘⇧F): a popup over any screen.
  const [historyOpen, setHistoryOpen] = useState(false);
  // ⌘F: find on the Terminals, Board or PRs screen; `at` reopens it (and refocuses) on each press.
  const [findAt, setFindAt] = useState<number | null>(null);
  useEffect(() => setFindAt(null), [view]);
  const [worktreesFor, setWorktreesFor] = useState<Session | null>(null);
  const [settingsAt, setSettingsAt] = useState<{
    section: SettingsSection;
    at: number;
  } | null>(null);
  /** The rail's Record popout (also ⌘K "Record meeting"). */
  const [recordOpen, setRecordOpen] = useState(false);
  const [dialog, setDialog] = useState<
    | "broadcast"
    | "standup"
    | "sprint-summary"
    | "settings"
    | "shortcuts"
    | "setup"
    | "skills"
    | "skills-first"
    | null
  >(null);
  // First launch without a config: Setup opens once (Skip remembers it; Settings → Set up MasterDeck reopens it).
  const [showFirstRun, setShowFirstRun] = useState(
    () => !load<boolean>("setupSkipped", false),
  );
  // Setup with Claude saved and shows its success view: the first-run dialog stays up past `configured`.
  const [firstRunHeld, setFirstRunHeld] = useState(false);
  const [startWith, setStartWith] = useState<string | undefined>(undefined);
  // Which column edge is being dragged: the Terminals panel's, or master's.
  const [dragging, setDragging] = useState<false | "panel" | "master">(false);
  // The left sidebar's width, dragged at its right edge (double-click resets it).
  const [sideW, setSideW] = useState<number>(() => load("sideW", SIDE_W));
  const [sideDragging, setSideDragging] = useState(false);
  // The Notes panel: null closed, {} the list, or the note to open.
  const [notesAt, setNotesAt] = useState<NotesTarget | null>(null);
  /** The Meetings page's meeting to open (a note's link, Needs you's Open). */
  const [meetingAt, setMeetingAt] = useState<MeetingTarget | null>(null);
  // A note's masterdeck://meetings/<id>?t= link (MarkdownView) and Needs you's Open land here; the
  // Notes panel closes so the meeting shows.
  const openMeeting = (id: string, t: number | null) => {
    setMeetingAt({ id, t, at: Date.now() });
    setView("meetings");
    setNotesAt(null);
  };
  useEffect(() => {
    setMeetingOpener(openMeeting);
    return () => setMeetingOpener(null);
  }, []);
  // The offer's notification was clicked (the window only): show the Record popout.
  useEffect(() => {
    if (isWeb() || !can("onMeetingsShowRecord")) return;
    return deck().onMeetingsShowRecord(() => setRecordOpen(true));
  }, []);
  const notes = useNotes(!!state);
  // In-app updates (#122): the window only (null on the web).
  const update = useUpdate();
  const openUpdates = () => {
    setNotesAt(null);
    setSettingsAt({ section: "updates", at: Date.now() });
    setView("settings");
  };
  // The app menu's Check for Updates… / Restart to Update…: show Settings → Updates.
  useEffect(() => {
    if (isWeb() || !can("onUpdateOpen")) return;
    return deck().onUpdateOpen(openUpdates);
  }, []);
  // The Terminals screen's right panel: its tab (Details, Tools, Summary) and whether it shows.
  const [inspTab, setInspTab] = useState<InspectorTab>(() =>
    load<InspectorTab>("inspTab", "details"),
  );
  const [inspOpen, setInspOpen] = useState(() =>
    load<boolean>("inspOpen", true),
  );
  const showPanel = useCallback(
    (t: InspectorTab) => {
      setView("terminals");
      setInspTab(t);
      if (phone) setPhonePanel(true);
      else setInspOpen(true);
    },
    [setInspOpen, phone],
  );
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(
    null,
  );
  const needsYouRef = useRef<HTMLDivElement>(null);
  /** A masterdeck:// link to a session not listed: Resume / New session. */
  const [linkOffer, setLinkOffer] = useState<LinkOffer | null>(null);
  /** The New Claude session dialog's folder when a link's offer opened it. */
  const [newSessionCwd, setNewSessionCwd] = useState<string | null>(null);
  /** A session onFocusSession asked for before this render's list had it. */
  const pendingFocus = useRef<{ key: string; at: number } | null>(null);
  // A clicked notification's Needs-you item, for the Sidebar to open.
  const [showItem, setShowItem] = useState<{ id: string; at: number } | null>(
    null,
  );
  const appRef = useRef<HTMLDivElement>(null);

  useEffect(() => save("tabs", tabs), [tabs]);
  useEffect(() => save("active", active), [active]);
  useEffect(() => save("masterPct", masterPct), [masterPct]);
  useEffect(() => save("sideW", sideW), [sideW]);
  useEffect(() => save("inspTab", inspTab), [inspTab]);
  useEffect(() => save("inspPct", inspPct), [inspPct]);
  useEffect(() => save("masterOpen", masterOpen), [masterOpen]);
  useEffect(() => save("inspOpen", inspOpen), [inspOpen]);
  // The web app shows only the views in WEB_VIEWS (web.ts).
  useEffect(() => {
    if (!screenOk(view)) setView("tasks");
  }, [view]);
  useEffect(() => save("view", view), [view]);
  // Only once the start view is applied: on the Mac, Open on = Dashboard replaces a saved Board
  // with the first state, and telling main the Board is open before that starts a wasted read.
  useEffect(() => {
    if (startApplied) deck().setBoardOpen(view === "board");
  }, [view, startApplied]);
  // Phone: the Notes sheet covers the screen, so a screen chosen from anywhere (the palette, a result, a tab) must close
  // it. Closing unmounts the panel, which sends what is typed. The desktop panel stays open across views.
  const screenKey = `${view}/${phoneScreen}`;
  const lastScreen = useRef(screenKey);
  useEffect(() => {
    if (lastScreen.current === screenKey) return;
    lastScreen.current = screenKey;
    if (phone) setNotesAt(null);
  }, [screenKey, phone]);
  useEffect(() => {
    document.body.classList.toggle("win", deck().platform === "win32");
  }, []);
  // Phone: `html.phone` too, for dialogs and menus portaled to <body> (outside .app).
  useEffect(() => {
    if (!phone) return;
    document.documentElement.classList.add("phone");
    return () => document.documentElement.classList.remove("phone");
  }, [phone]);
  // Phone: follow the visual viewport, so the terminal and its quick keys sit above the soft keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!phone || !vv) return;
    const root = document.documentElement;
    const fit = () => {
      root.style.setProperty("--vvh", `${vv.height}px`);
      root.style.setProperty("--vvt", `${vv.offsetTop}px`);
    };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
      root.style.removeProperty("--vvh");
      root.style.removeProperty("--vvt");
    };
  }, [phone]);

  const flash = useCallback((text: string, bad = false) => {
    setToast({ text, bad });
    setTimeout(() => setToast(null), 2600);
  }, []);

  const openSession = useCallback(
    (s: Session) => {
      setView("terminals");
      const id = `tab:${s.key}`;
      setTabs((cur) =>
        cur.some((t) => t.id === id)
          ? cur
          : [...cur, { id, kind: "session", key: s.key }],
      );
      activate(id);
    },
    [activate],
  );

  // A resumed session's tab was just asked for: its pane reattaches if it had exited and focuses its terminal.
  const [wake, setWake] = useState<{ id: string; at: number } | null>(null);
  const wakeTab = useCallback((key: string, id: string) => {
    sessionTabs.activate(key, TERMINAL_ID);
    setWake({ id, at: Date.now() });
  }, []);

  /** A resume succeeded: show its terminal, at once when it is listed, else after a "Resuming…" tab (#133). */
  const openResumed = useCallback(
    (t: ResumeTarget) => {
      const s = state ? resumedSession(state.sessions, t) : null;
      if (s) {
        openSession(s);
        wakeTab(s.key, `tab:${s.key}`);
        return;
      }
      // ponytail: like the other "Starting…" tabs it waits for ever if the session never shows up; a timeout with a Retry is the upgrade.
      const id = `pending:${t.name}:${Date.now()}`;
      setView("terminals");
      setTabs((cur) => [
        ...cur,
        { id, kind: "pending", name: t.name, issue: 0, startedAt: t.at, resumed: t },
      ]);
      activate(id);
    },
    [state, openSession, activate, wakeTab],
  );

  // A new shell starts in the workspace chosen in Setup (home until there is one).
  const workspace = state?.config.workspace || "";
  // In the workspace, + Shell first puts the checkout on its default branch (main or dev),
  // stashing what was on the old one, so a session started there starts from it.
  const openShell = useCallback(
    async (cwd?: string) => {
      const id = `sh:${Date.now()}`;
      const dir = cwd ?? (workspace || deck().home);
      if (!cwd && workspace && can("shellPrepare")) {
        const r = await deck().shellPrepare(dir);
        if (r.message) flash(r.message, !r.ok);
      }
      setTabs((cur) => [
        ...cur,
        {
          id,
          kind: "shell",
          cwd: dir,
          title: dir.split(/[\\/]/).pop() || "shell",
        },
      ]);
      activate(id);
    },
    [activate, workspace, flash],
  );

  const closeTab = useCallback(
    (id: string) => {
      setTabs((cur) => {
        const tab = cur.find((t) => t.id === id);
        if (tab) deck().ptyClose(paneIdFor(tab));
        const rest = cur.filter((t) => t.id !== id);
        if (active === id)
          setActive(
            rest.length
              ? rest[Math.max(0, cur.findIndex((t) => t.id === id) - 1)].id
              : null,
          );
        return rest;
      });
      if (split === id) setSplit(null);
    },
    [active, split],
  );

  const onIssue = useCallback(
    (issue: Issue) => {
      if (!state) return;
      const owner = sessionForIssue(state.sessions, ticketOf(issue));
      if (owner) openSession(owner);
      else setAssigning(issue);
    },
    [state, openSession],
  );

  /** Start: switch to the terminal at once with a "Starting…" tab, and spawn in the background. */
  const startSession = useCallback(
    (req: AssignRequest) => {
      const id = `pending:${req.name}:${Date.now()}`;
      // The list shows the tab the session goes into (#171), so it is the selected row there.
      if (req.group) pickGroup(req.group);
      setView("terminals");
      setTabs((cur) => [
        ...cur,
        {
          id,
          kind: "pending",
          name: req.name,
          issue: req.issue,
          startedAt: Date.now(),
          req,
        },
      ]);
      activate(id);
      void deck()
        .assign(req)
        .then((r) => {
          if (!r.ok)
            setTabs((cur) =>
              cur.map((t) =>
                t.id === id && t.kind === "pending"
                  ? { ...t, error: r.message, proposalId: r.proposalId }
                  : t,
              ),
            );
        });
    },
    [activate],
  );

  /** Start here: turn the tab into a "Starting…" tab and resume the session as a background one. */
  const startHere = useCallback(
    (tabId: string, s: Session, stopOther: boolean) => {
      const id = `pending:${s.name}:${Date.now()}`;
      const here: HereOpts = {
        sessionId: s.sessionId,
        name: s.name,
        cwd: s.cwd,
        pid: s.pid,
        stopOther,
        linkIssue: sessionTicket(s),
      };
      setView("terminals");
      setTabs((cur) => {
        const t: Tab = {
          id,
          kind: "pending",
          name: s.name,
          issue: s.issue ?? 0,
          startedAt: Date.now(),
          here,
        };
        return cur.some((x) => x.id === tabId)
          ? cur.map((x) => (x.id === tabId ? t : x))
          : [...cur, t];
      });
      activate(id);
      void deck()
        .startHere(here)
        .then((r) => {
          if (!r.ok)
            setTabs((cur) =>
              cur.map((x) =>
                x.id === id && x.kind === "pending"
                  ? { ...x, error: r.message }
                  : x,
              ),
            );
        });
    },
    [activate],
  );

  // The + menu's New Claude session: a "Starting…" tab until the session shows up by name.
  const startClaude = useCallback(
    (req: NewSessionReq) => {
      const id = `pending:${req.name}:${Date.now()}`;
      if (req.group) pickGroup(req.group);
      setView("terminals");
      setTabs((cur) => [
        ...cur,
        {
          id,
          kind: "pending",
          name: req.name,
          issue: 0,
          startedAt: Date.now(),
          claude: req,
        },
      ]);
      activate(id);
      void deck()
        .startClaude(req)
        .then((r) => {
          if (!r.ok)
            setTabs((cur) =>
              cur.map((t) =>
                t.id === id && t.kind === "pending"
                  ? { ...t, error: r.message }
                  : t,
              ),
            );
        });
    },
    [activate],
  );
  // Clone… (#136): a "Starting…" tab, as for New Claude session, until the clone is listed by name.
  const cloneSession = useCallback(
    (req: CloneRequest) => {
      const id = `pending:${req.name}:${Date.now()}`;
      setView("terminals");
      setTabs((cur) => [
        ...cur,
        {
          id,
          kind: "pending",
          name: req.name,
          issue: 0,
          startedAt: Date.now(),
          clone: req,
        },
      ]);
      activate(id);
      void deck()
        .cloneSession(req)
        .then((r) => {
          if (!r.ok)
            setTabs((cur) =>
              cur.map((t) =>
                t.id === id && t.kind === "pending"
                  ? { ...t, error: r.message }
                  : t,
              ),
            );
        });
    },
    [activate],
  );
  const [cloning, setCloning] = useState<Session | null>(null);
  const [newSession, setNewSession] = useState(false);
  const onNew = (a: NewAction) => {
    if (a.kind === "terminal") void openShell(a.cwd);
    else if (a.kind === "claude") setNewSession(true);
    else if (a.kind === "issue") setPalette(true);
    else setHistoryOpen(true);
  };

  const retryStart = useCallback(
    (id: string) => {
      setTabs((cur) =>
        cur.map((t) =>
          t.id === id && t.kind === "pending"
            ? { ...t, error: undefined, startedAt: Date.now() }
            : t,
        ),
      );
      const t = tabs.find((x) => x.id === id);
      if (t?.kind !== "pending") return;
      if (t.clone) {
        void deck()
          .cloneSession(t.clone)
          .then((r) => {
            if (!r.ok)
              setTabs((cur) =>
                cur.map((x) =>
                  x.id === id && x.kind === "pending"
                    ? { ...x, error: r.message }
                    : x,
                ),
              );
          });
        return;
      }
      if (t.claude) {
        void deck()
          .startClaude(t.claude)
          .then((r) => {
            if (!r.ok)
              setTabs((cur) =>
                cur.map((x) =>
                  x.id === id && x.kind === "pending"
                    ? { ...x, error: r.message }
                    : x,
                ),
              );
          });
        return;
      }
      if (t.here) {
        // The other copy was already stopped (or left running on purpose): don't stop anything again.
        void deck()
          .startHere({ ...t.here, stopOther: false })
          .then((r) => {
            if (!r.ok)
              setTabs((cur) =>
                cur.map((x) =>
                  x.id === id && x.kind === "pending"
                    ? { ...x, error: r.message }
                    : x,
                ),
              );
          });
        return;
      }
      if (!t.req) return;
      // The failed spawn left its proposal held; spawn that one again. A start Claude Code refused
      // for its folder goes as a retry (the same proposal, never a second one); with no proposal
      // yet, start over.
      const again = retryRequest(t.req, t.proposalId, t.error);
      void deck()
        .assign(again)
        .then((r) => {
          if (!r.ok)
            setTabs((cur) =>
              cur.map((x) =>
                x.id === id && x.kind === "pending"
                  ? { ...x, error: r.message }
                  : x,
              ),
            );
        });
    },
    [tabs],
  );

  // A "Starting…" tab becomes the real session tab as soon as `claude agents` lists it.
  useEffect(() => {
    if (!state) return;
    const found = tabs.flatMap((t) => {
      if (t.kind !== "pending") return [];
      // A resumed session must resolve to the new background copy, not the terminal one of the same name.
      const s = t.resumed
        ? resumedSession(state.sessions, t.resumed)
        : state.sessions.find(
            (x) =>
              x.name === t.name &&
              x.state !== "done" &&
              x.startedAt >= t.startedAt - 10_000 &&
              (!t.here || x.kind === "background"),
          );
      return s
        ? [
            {
              pendingId: t.id,
              s,
              linkIssue: t.here?.linkIssue ?? null,
              resumed: !!t.resumed,
            },
          ]
        : [];
    });
    if (found.length === 0) return;
    let next = tabs;
    for (const { pendingId, s, linkIssue, resumed } of found) {
      // The resumed conversation has a new session id: keep its ticket link.
      if (linkIssue && !sameTicket(sessionTicket(s), linkIssue))
        void deck().linkSession(linkIssue, s.sessionId, s.cwd);
      const tabId = `tab:${s.key}`;
      next = next.some((t) => t.id === tabId)
        ? next.filter((t) => t.id !== pendingId)
        : next.map((t): Tab =>
            t.id === pendingId ? { id: tabId, kind: "session", key: s.key } : t,
          );
      arm(tabId);
      if (active === pendingId) setActive(tabId);
      if (resumed) wakeTab(s.key, tabId);
    }
    setTabs(next);
  }, [state, tabs, active, arm, wakeTab]);

  // The listeners below are added once and read what is newest here: with `state` as a dependency
  // all nine were removed and added again at every state.
  const live = useRef({ state, openSession, arm, flash, activate });
  live.current = { state, openSession, arm, flash, activate };
  useEffect(() => {
    // A session that just blocked on a prompt: add its tab (attached, so the prompt shows) without
    // taking focus from what the user is doing.
    const offAuto = deck().onAutoOpen((key) => {
      const s = live.current.state?.sessions.find((x) => x.key === key);
      if (!s || s.kind !== "background") return;
      const id = `tab:${key}`;
      setTabs((cur) =>
        cur.some((t) => t.id === id)
          ? cur
          : [...cur, { id, kind: "session", key }],
      );
      live.current.arm(id);
    });
    const offLogin = deck().onGhLogin((login) => {
      const id = `gh-login:${Date.now()}`;
      setView("terminals");
      setTabs((cur) => [
        ...cur,
        { id, kind: "shell", cwd: deck().home, title: `gh login ${login}`, login },
      ]);
      live.current.activate(id);
      live.current.arm(id);
    });
    // Open Claude there…: plain claude in a folder it was never allowed to work in. One tab per folder.
    const offClaude = deck().onOpenClaude((cwd) => {
      const id = `claude:${cwd}`;
      setView("terminals");
      setTabs((cur) =>
        cur.some((t) => t.id === id)
          ? // Asked for again: if its Claude has exited, the pane starts it again (ShellPane).
            cur.map((t) =>
              t.id === id && t.kind === "shell" ? { ...t, asked: Date.now() } : t,
            )
          : [
              ...cur,
              {
                id,
                kind: "shell",
                cwd,
                title: `claude · ${cwd.split(/[\\/]/).filter(Boolean).pop() || cwd}`,
                claude: true,
              },
            ],
      );
      live.current.activate(id);
    });
    const offFocus = deck().onFocusSession((key) => {
      const s = live.current.state?.sessions.find((x) => x.key === key);
      if (s) live.current.openSession(s);
      // Not in this render's list yet (a masterdeck:// link that started the app): opened when it is.
      else pendingFocus.current = { key, at: Date.now() };
    });
    const offLink = !isWeb()
      ? deck().onLinkMissed((message) => live.current.flash(message, true))
      : () => {};
    const offOffer = !isWeb() ? deck().onLinkOffer(setLinkOffer) : () => {};
    const offNeeds = deck().onShowNeedsYou(() =>
      needsYouRef.current?.scrollIntoView({ behavior: "smooth" }),
    );
    const offItem = deck().onShowInboxItem((id) =>
      setShowItem({ id, at: Date.now() }),
    );
    // A schedule's notification without a session (a run that never started).
    const offSched = !isWeb()
      ? deck().onShowSchedules(() => setView("schedules"))
      : () => {};
    return () => {
      offAuto();
      offLogin();
      offClaude();
      offFocus();
      offLink();
      offOffer();
      offNeeds();
      offItem();
      offSched();
    };
  }, []);

  // A session asked for before the list had it: opened once it shows up (given up after 30 s).
  useEffect(() => {
    const p = pendingFocus.current;
    if (!p || !state) return;
    // The age is checked before opening: this runs only when the state changes, which can be minutes apart.
    const late = Date.now() - p.at > 30_000;
    const s = late ? undefined : state.sessions.find((x) => x.key === p.key);
    if (s || late) pendingFocus.current = null;
    if (s) openSession(s);
  }, [state, openSession]);

  const activeTab = tabs.find((t) => t.id === active) ?? null;
  const activeKey = activeTab?.kind === "session" ? activeTab.key : null;
  // The open session's own tab (its terminal, or a file or diff): the phone's terminal keys only fit the terminal.
  const activeOwnTab = useSessionTabs(activeKey ?? "").active;
  const activeSessionId = activeKey
    ? (state?.sessions.find((x) => x.key === activeKey)?.sessionId ?? null)
    : null;

  useEffect(() => {
    deck().setFocus(activeSessionId);
  }, [activeSessionId]);

  const visibleIds = useMemo(() => {
    const keys = new Set(
      tabs.flatMap((t) => (t.kind === "session" ? [t.key] : [])),
    );
    const ids = (state?.sessions ?? [])
      .filter((x) => keys.has(x.key))
      .map((x) => x.sessionId);
    if (state?.master.kind === "attached")
      ids.push(state.master.session.sessionId);
    return ids;
  }, [tabs, state?.sessions, state?.master]);
  const visibleKey = visibleIds.join(",");
  // Forget the file and diff tabs of sessions no longer listed (never on an empty list: a start-up
  // or a failing `claude agents` is not every session gone).
  // A phone shows one sheet at a time: a file or diff opened from the panel shows at once.
  useEffect(() => sessionTabs.onOpen(() => setPhonePanel(false)), []);
  const listedKeys = (state?.sessions ?? []).map((x) => x.key).join(",");
  useEffect(() => {
    if (listedKeys) sessionTabs.prune(new Set(listedKeys.split(",")));
  }, [listedKeys]);
  useEffect(() => {
    deck().setVisible(visibleIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKey]);

  // Keyboard: Cmd/Ctrl+1..9 switch tabs, Cmd/Ctrl+Shift+W closes the tab.
  const toggleSplit = () => {
    if (split) setSplit(null);
    else {
      const other = tabs.find((t) => t.id !== active);
      if (other) {
        setSplit(other.id);
        arm(other.id);
      }
    }
  };

  // Keyboard shortcuts (shared/shortcuts.ts; listed in Settings). Caught before a terminal sees
  // them, so Shift+Up/Down move between tabs instead of reaching the shell.
  const onShortcut = useRef<(e: KeyboardEvent) => void>(() => {});
  onShortcut.current = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    const inTextField =
      !!el &&
      !el.classList.contains("xterm-helper-textarea") &&
      (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    const dialogOpen = !!document.querySelector(".backdrop");
    const hit = matchShortcut(e, {
      platform: keyPlatform(),
      inTextField,
      dialogOpen,
    });
    if (!hit || !state) return;
    // A web confirm is waiting: it gets the keys, not the app behind it.
    if (confirmPending()) return;
    if (!shortcutOk(hit.id)) return;
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const goTab = (id: string | null) => {
      if (!id) return;
      setView("terminals");
      activate(id);
    };
    switch (hit.id) {
      case "tab-prev":
      case "tab-next":
        goTab(
          cycle(
            tabs.map((t) => t.id),
            active,
            hit.id === "tab-next" ? 1 : -1,
          ),
        );
        return done();
      case "tab-n":
        goTab(tabs[(hit.n ?? 1) - 1]?.id ?? null);
        return done();
      case "close-tab":
        if (active) closeTab(active);
        return done();
      case "new-shell":
        void openShell();
        return done();
      case "quick-open": {
        const s = activeKey
          ? state.sessions.find((x) => x.key === activeKey)
          : null;
        if (s) {
          setView("terminals");
          setQuickOpen((cur) => (cur ? null : s));
        } else flash("Open a session tab first");
        return done();
      }
      case "palette":
        setPalette((p) => !p);
        return done();
      case "needs-you": {
        const first = state.inbox.open[0];
        if (first) setShowItem({ id: first.item.id, at: Date.now() });
        else flash("Nothing needs you");
        return done();
      }
      case "worktree": {
        const s = activeKey
          ? state.sessions.find((x) => x.key === activeKey)
          : null;
        if (s) setWorktreesFor(s);
        else flash("Open a session tab first");
        return done();
      }
      case "split":
        toggleSplit();
        return done();
      case "master":
        if (state.config.masterEnabled) setMasterOpen((o) => !o);
        return done();
      case "refresh":
        void deck().refresh();
        flash("Refreshing from GitHub…");
        return done();
      case "settings":
        setSettingsAt({ section: "general", at: Date.now() });
        setView("settings");
        return done();
      case "history":
        setHistoryOpen((o) => !o);
        return done();
      case "find":
        if (view === "terminals" || view === "board" || view === "prs") {
          setFindAt(Date.now());
          return done();
        }
        return;
      case "shortcuts":
        setSettingsAt({ section: "keys", at: Date.now() });
        setView("settings");
        return done();
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onShortcut.current(e);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Sidebar edge drag
  useEffect(() => {
    if (!sideDragging) return;
    const move = (e: MouseEvent) => {
      const left = appRef.current?.getBoundingClientRect().left ?? 0;
      const w = appRef.current?.clientWidth ?? window.innerWidth;
      setSideW(
        Math.round(
          Math.min(Math.max(e.clientX - left, MIN_SIDE), MAX_SIDE, w * 0.45),
        ),
      );
    };
    const up = () => setSideDragging(false);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    document.body.style.cursor = "col-resize";
    document.body.classList.add("resizing");
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.style.cursor = "";
      document.body.classList.remove("resizing");
    };
  }, [sideDragging]);

  // Divider drag
  useEffect(() => {
    if (!dragging) return;
    const move = (e: MouseEvent) => {
      const w = appRef.current?.clientWidth ?? window.innerWidth;
      if (dragging === "master") {
        const px = Math.min(Math.max(w - e.clientX, MIN_MASTER), w * 0.6);
        setMasterPct((px / w) * 100);
      } else {
        // The panel's right edge is master's left edge when master shows.
        const right =
          masterOpen && state?.config.masterEnabled
            ? w - Math.max(MIN_MASTER, (masterPct / 100) * w) - 6
            : w;
        const px = Math.min(Math.max(right - e.clientX, MIN_PANEL), w * 0.45);
        setInspPct((px / w) * 100);
      }
    };
    const up = () => setDragging(false);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    document.body.style.cursor = "col-resize";
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.style.cursor = "";
    };
  }, [dragging, masterOpen, masterPct, state?.config.masterEnabled]);

  // Open on (#183), the Mac: its setting comes with the first state, and nothing but "Loading
  // sessions…" is drawn before it. Set during this render, before any view mounts, so another view
  // never flashes (or attaches its terminals) first; skipped when the view already changed (a
  // notification, a shortcut).
  if (state && !startApplied) {
    setStartApplied(true);
    if (state.settings.startView === "dashboard" && view === bootView) setView("dashboard");
  }

  if (!state) {
    return (
      <div className="welcome">
        <h2>MasterDeck</h2>
        <div>Loading sessions…</div>
      </div>
    );
  }

  /** Settings → Meetings (Record before consent goes there). */
  const openMeetingsSetup = () => {
    setRecordOpen(false);
    setSettingsAt({ section: "meetings", at: Date.now() });
    setView("settings");
  };
  const runAction = (a: PaletteAction | "palette") => {
    if (a === "palette") setPalette(true);
    else if (a === "record-meeting") {
      if (meetingsAgreed(state.settings) || state.meetingLive?.recording) setRecordOpen(true);
      else openMeetingsSetup();
    }
    else if (a === "refresh") void deck().refresh();
    else if (a === "view:history") setHistoryOpen(true);
    else if (a.startsWith("view:")) setView(a.slice(5) as View);
    else if (a === "new-shell") openShell();
    else if (a === "start-master") void deck().masterStart();
    else if (a === "settings") setView("settings");
    else if (a === "notes") setNotesAt((n) => n ?? {});
    else setDialog(a as "broadcast" | "standup" | "sprint-summary" | "skills");
  };
  /** The PR popup for any PR URL (palette, PRs view): a card built from what we know. */
  const openPr = (
    url: string,
    issue: Ticket | null,
    title: string,
    review?: () => void,
    watch?: WatchTabRef,
  ) => {
    // The PR popup needs GitHub on the Mac; the web opens the PR itself.
    if (isWeb()) return deck().openExternal(url);
    // Its Review with Claude (opened from the Pull requests view only).
    setPrReview(review ? { run: review, ...(watch ? { watch } : {}) } : null);
    const m = /github\.com\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(url);
    if (!m) return;
    const known = issue
      ? state.board?.cards.find((c) => sameTicket(c, issue))
      : undefined;
    const snap = state.prs.find((p) => p.url === url);
    setPrCardRaw({
      number: issue?.number ?? 0,
      repo: issue?.repo ?? null,
      project: known?.project ?? null,
      title:
        known?.title ??
        (issue
          ? state.issues.find((i) => sameTicket(i, issue))?.title
          : undefined) ??
        title,
      url: issue ? ticketUrl(issue.repo, issue.number) : url,
      status: known?.status ?? null,
      prs: [
        {
          url,
          repo: m[1],
          number: Number(m[2]),
          state: "OPEN",
          ci:
            snap?.ci === "success"
              ? "success"
              : snap?.ci === "failure"
                ? "failure"
                : null,
          unresolved: snap?.unresolvedThreads ?? 0,
        },
      ],
      assignees: known?.assignees ?? [],
      labels: known?.labels ?? [],
      milestone: known?.milestone ?? null,
      type: known?.type ?? null,
    });
  };
  const startWithInstructions = (issue: Issue, instructions: string) => {
    setStartWith(instructions);
    setAssigning(issue);
  };

  // Terminal tabs count as shown only in the Terminals view: another view (Tasks) may show the same
  // session's terminal at its own size, and the tab takes its size back when it shows again.
  // A phone shows one terminal (no split), only on its terminal screen.
  const shown = new Set(
    phone
      ? view === "terminals" && phoneScreen === "main" && active
        ? [active]
        : []
      : view === "terminals"
        ? ([active, split].filter(Boolean) as string[])
        : [],
  );
  // Setup can turn master-agent off: then no master pane or button, only the Queue on the right.
  const useMaster = state.config.masterEnabled;
  // A phone shows the panel as a sheet over the terminal, and master as its own screen.
  const panelShown = phone
    ? view === "terminals" && phoneScreen === "main" && phonePanel
    : view === "terminals" && inspOpen;
  const masterShown = phone
    ? useMaster && phoneScreen === "master"
    : useMaster && masterOpen;
  // What ⌘F searches: the open terminal, or the Board / PRs screen's text.
  const findKey =
    view === "terminals" ? (activeTab ? paneIdFor(activeTab) : "") : view;
  const findTarget: FindTarget | null =
    view === "terminals"
      ? activeTab && activeTab.kind !== "pending"
        ? { kind: "terminal", paneId: paneIdFor(activeTab) }
        : null
      : view === "board" || view === "prs"
        ? {
            kind: "dom",
            root: () => document.querySelector<HTMLElement>(".board-view"),
          }
        : null;
  // On the web (any window size, often a wide one) the side columns stop growing so the terminal gets the room.
  const cap = (css: string, px: number) => (isWeb() ? `min(${css}, ${px}px)` : css);
  const panelW = cap(`max(${MIN_PANEL}px, ${inspPct}%)`, 440);
  const masterW = cap(`max(${MIN_MASTER}px, ${masterPct}%)`, 560);
  // rail · sessions · terminal · [panel] · [master]: the other screens cover all but the rail and master.
  const columns = [
    "var(--rail-w)",
    `${sideW}px`,
    "minmax(0, 1fr)",
    ...(panelShown ? ["6px", panelW] : []),
    ...(masterShown ? ["6px", masterW] : []),
  ].join(" ");
  const masterAttached = useMaster && state.master.kind === "attached";
  const askMaster = (s: Session) => {
    if (state.master.kind !== "attached") return;
    // Typed keystrokes would answer whatever prompt master is showing, so only ask an idle master.
    if (state.master.session.state !== "idle") {
      flash(
        `master-agent is ${state.master.session.state}; ask again when it is idle`,
        true,
      );
      return;
    }
    typeInto(
      masterPaneId(state.master.session.bgId!),
      `what is ${s.name} doing right now?`,
    );
  };

  return (
    <div
      className={`app view-${view} ${panelShown ? "" : "no-panel"} ${masterShown ? "" : "master-off"}${phone ? ` phone ps-${phoneScreen}` : ""}`}
      ref={appRef}
      style={{
        gridTemplateColumns: columns,
        ["--side-w" as string]: `${sideW}px`,
        ["--right-w" as string]: masterShown
          ? `calc(${masterW} + 6px)`
          : "0px",
      }}
    >
      {phone ? (
        <PhoneBar
          view={view}
          screen={phoneScreen}
          onView={(v) => {
            setNotesAt(null);
            setView(v);
            setPhoneScreen("main");
          }}
          onSessions={() => {
            setNotesAt(null);
            setView("terminals");
            setPhoneScreen("list");
          }}
          onMaster={
            useMaster
              ? () => {
                  setNotesAt(null);
                  setPhoneScreen("master");
                }
              : undefined
          }
          notesOpen={!!notesAt}
          onNotes={() => setNotesAt((n) => (n ? null : {}))}
          onAction={(a) => {
            // A dialog or the palette opens over the sheet; one that picks the view already showing would leave it there.
            setNotesAt(null);
            if (a === "palette") setPalette(true);
            else setDialog(a);
          }}
          needs={state.inbox.open.filter((e) => e.item.kind !== "held").length}
          prAttention={
            state.inbox.open.filter((e) => e.item.detail.type === "offer")
              .length + state.prs.filter((p) => p.reviewRequested).length
          }
        />
      ) : (
      <Rail
        view={view}
        onView={setView}
        meeting={{
          live: state.meetingLive,
          agreed: meetingsAgreed(state.settings),
          open: recordOpen,
          setOpen: setRecordOpen,
          onSetup: openMeetingsSetup,
        }}
        notesOpen={!!notesAt}
        onNotes={() => setNotesAt((n) => (n ? null : {}))}
        remote={remote}
        onRemote={() => {
          setSettingsAt({ section: "remote", at: Date.now() });
          setView("settings");
        }}
        onAction={(a) => (a === "palette" ? setPalette(true) : setDialog(a))}
        update={update ? badge(update) : null}
        order={state.settings.railOrder}
        onOrder={(railOrder) => void deck().getSettings().then((cur) => deck().setSettings({ ...cur, railOrder }))}
        needs={state.inbox.open.filter((e) => e.item.kind !== "held").length}
        prAttention={
          state.inbox.open.filter((e) => e.item.detail.type === "offer")
            .length + state.prs.filter((p) => p.reviewRequested).length
        }
      />
      )}
      <Sidebar
        state={state}
        activeKey={activeKey}
        onOpenSession={openSession}
        onIssue={onIssue}
        onNewShell={() => openShell()}
        onNew={onNew}
        needsYouRef={needsYouRef}
        showItem={showItem}
        view={view}
        onView={setView}
        onTool={(a) => runAction(a)}
        onStartWith={startWithInstructions}
        onOpenMeeting={(id) => openMeeting(id, null)}
        onSessionAction={(sess, a) => {
          if (a === "close-tab") closeTab(`tab:${sess.key}`);
          else if (a === "clone") setCloning(sess);
          else {
            openSession(sess);
            showPanel("summary");
          }
        }}
        split={!!split}
        onToggleSplit={!phone && tabs.length > 1 ? toggleSplit : undefined}
        others={tabs
          .filter(
            (t): t is Exclude<Tab, { kind: "session" }> => t.kind !== "session",
          )
          .map((t) => ({
            id: t.id,
            kind: t.kind,
            label: t.kind === "shell" ? t.title : t.name,
            sub:
              t.kind === "shell"
                ? t.cwd
                : t.error
                  ? `Did not start: ${t.error}`
                  : "Starting…",
            active: t.id === active,
            error: t.kind === "pending" && !!t.error,
            onOpen: () => {
              setView("terminals");
              activate(t.id);
            },
            onClose: () => closeTab(t.id),
          }))}
      />
      <div
        className={`side-resizer ${sideDragging ? "dragging" : ""}`}
        onMouseDown={(e) => {
          e.preventDefault();
          setSideDragging(true);
        }}
        onDoubleClick={() => setSideW(SIDE_W)}
        title="Drag to resize the sidebar · double-click to reset"
      />
      {view === "board" && !state.config.configured && (
        <ConnectGithub
          title="Board View"
          what="The board, sprints and issues"
          onConnect={() => setDialog("setup")}
        />
      )}
      {view === "board" && state.config.configured && (
        <BoardView
          state={state}
          onOpenSession={openSession}
          onResumed={openResumed}
          onStart={(card) => setAssigning(issueOf(card))}
          onPr={setPrCard}
          onAssign={(card, me) => setAssignCard({ card, me })}
          onSummary={() => setDialog("sprint-summary")}
          onSetup={() => setDialog("setup")}
          notes={notes.metas}
          onNote={(t) => setNotesAt({ ticket: t })}
        />
      )}
      {view === "prs" &&
        (state.config.configured ? (
          <PrsView
            state={state}
            onOpenSession={openSession}
            onPr={openPr}
            onStartWith={startWithInstructions}
          />
        ) : (
          <ConnectGithub
            title="PRs"
            what="Your organization's pull requests"
            onConnect={() => setDialog("setup")}
          />
        ))}
      {view === "tasks" && (
        <TasksView
          state={state}
          onOpenSession={openSession}
          onPr={(url) => {
            const s = state.sessions.find((x) =>
              (state.sessionPrs[x.sessionId] ?? []).includes(url),
            );
            openPr(
              url,
              s ? sessionTicket(s) : null,
              state.prLive[url]?.title ?? "",
            );
          }}
        />
      )}
      {view === "dashboard" && (
        <DashboardView
          state={state}
          update={update}
          onOpenSession={openSession}
          onIssue={onIssue}
          onTicket={(t) => {
            const issue =
              state.issues.find((i) => sameTicket(i, t)) ??
              (() => {
                const card = state.board?.cards.find((c) => sameTicket(c, t));
                return card ? issueOf(card) : null;
              })();
            if (issue) onIssue(issue);
            else setView("board");
          }}
          onStartWith={startWithInstructions}
          onOpenMeeting={(id) => openMeeting(id, null)}
          onPr={(url, title) => {
            const s = state.sessions.find((x) =>
              (state.sessionPrs[x.sessionId] ?? []).includes(url),
            );
            openPr(url, s ? sessionTicket(s) : null, title || (state.prLive[url]?.title ?? ""));
          }}
          onView={(v) => setView(v as View)}
          onSettings={(section) => {
            setSettingsAt({ section: section as SettingsSection, at: Date.now() });
            setView("settings");
          }}
          onNeedsYou={() => {
            setView("terminals");
            if (phone) setPhoneScreen("list");
            // After the Terminals screen is drawn, where the Needs-you list lives.
            setTimeout(() => needsYouRef.current?.scrollIntoView({ behavior: "smooth" }), 0);
          }}
          onNote={(id) => setNotesAt({ id })}
        />
      )}
      {view === "costs" && (
        <CostsView state={state} onOpenSession={openSession} />
      )}
      {view === "janitor" && <JanitorView state={state} />}
      {view === "workflow" && <WorkflowView state={state} />}
      {view === "schedules" && (
        <SchedulesView state={state} onOpenSession={openSession} />
      )}
      {view === "meetings" && meetingsHere() && (
        <MeetingsView
          agreed={meetingsAgreed(state.settings)}
          target={meetingAt}
          onSetup={openMeetingsSetup}
          onNote={setNotesAt}
          notes={notes.metas}
        />
      )}
      {view === "settings" && (
        <SettingsView
          settings={state.settings}
          state={state}
          onSetup={() => setDialog("setup")}
          onSkills={() => setDialog("skills")}
          initial={settingsAt}
          update={update}
        />
      )}

      <main className="workspace">
        {state.missingBinaries.includes("claude") && (
          <div className="banner">`claude` was not found on PATH.</div>
        )}
        <UpdateBanner u={update} onOpen={openUpdates} />
        <RestoreBanner state={state} />
        {phone && (
          <div className="phone-head">
            <button
              className="btn"
              onClick={() => setPhoneScreen("list")}
              aria-label="Back to sessions"
            >
              ‹ Sessions
            </button>
            <span className="phone-title">
              {activeTab?.kind === "session"
                ? (state.sessions.find((x) => x.key === activeTab.key)?.name ??
                  "Session")
                : activeTab?.kind === "shell"
                  ? activeTab.title
                  : (activeTab?.name ?? "")}
            </span>
            {activeTab?.kind === "session" && (
              <SessionAccount
                login={(() => {
                  const x = state.sessions.find((y) => y.key === activeTab.key);
                  return x ? accountLabel(x, state.config) : null;
                })()}
                ghActive={
                  isMulti(state.config) &&
                  !!state.sessions.find((y) => y.key === activeTab.key)?.ghActive
                }
              />
            )}
            {activeTab && (
              <button className="btn" onClick={() => setPhonePanel(true)}>
                Panel
              </button>
            )}
          </div>
        )}
        <div className="panes">
          {tabs.length === 0 && (
            <div className="welcome">
              <h2>No session open</h2>
              <div>
                Pick a session or an issue on the left, or open a shell.
              </div>
              <button className="btn" onClick={() => openShell()}>
                New terminal
              </button>
            </div>
          )}
          {tabs.map((t) => (
            <div
              key={t.id}
              className={`pane ${shown.has(t.id) ? "" : "hidden"}`}
              onMouseDown={() => t.id !== active && activate(t.id)}
            >
              {t.kind === "pending" ? (
                <div className="welcome">
                  {pendingPane(t.error).kind === "running" ? (
                    <AlreadyRunning
                      ticket={ticketLabel(t.req?.repo ?? null, t.issue)}
                      session={state?.sessions.find(
                        (x) =>
                          x.state !== "done" &&
                          x.name === (pendingPane(t.error) as { name: string }).name,
                      )}
                      name={(pendingPane(t.error) as { name: string }).name}
                      onOpen={(x) => {
                        closeTab(t.id);
                        openSession(x);
                      }}
                      onClose={() => closeTab(t.id)}
                    />
                  ) : t.error && isNotTrusted(t.error) ? (
                    <StartRefused
                      name={t.name}
                      error={t.error}
                      // The proposal's own folder, once the ledger shows it; until then the one asked for.
                      folder={
                        state?.proposals.find((p) => p.id === t.proposalId)
                          ?.target.spawn?.cwd ??
                        t.req?.cwd ??
                        t.claude?.cwd ??
                        t.here?.cwd ??
                        null
                      }
                      onClose={() => closeTab(t.id)}
                      onRetry={() => retryStart(t.id)}
                    />
                  ) : t.error ? (
                    <>
                      <h2>{t.name} did not start</h2>
                      <div
                        className="error"
                        style={{ maxWidth: 560, userSelect: "text" }}
                      >
                        {t.error}
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="btn" onClick={() => closeTab(t.id)}>
                          Close
                        </button>
                        <button
                          className="btn primary"
                          onClick={() => retryStart(t.id)}
                        >
                          Retry
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="spinner" />
                      <h2>Starting {t.name}…</h2>
                      <div>
                        {t.here
                          ? `Resuming the conversation from the other terminal${t.here.stopOther ? " (stopping it first)" : ""}. The terminal attaches as soon as it is up.`
                          : t.resumed
                            ? "Resuming the conversation. The terminal attaches as soon as the session is up."
                            : `#${t.issue} · the terminal attaches as soon as Claude has started the session.`}
                      </div>
                    </>
                  )}
                </div>
              ) : t.kind === "shell" ? (
                <ShellPane
                  tab={t}
                  visible={shown.has(t.id)}
                  focus={t.id === active}
                  armed={armed.has(t.id)}
                  onArm={() => arm(t.id)}
                />
              ) : (
                <SessionPane
                  tab={t}
                  state={state}
                  visible={shown.has(t.id)}
                  focus={t.id === active}
                  wakeAt={wake?.id === t.id ? wake.at : 0}
                  onClose={() => closeTab(t.id)}
                  onAskMaster={askMaster}
                  masterAttached={masterAttached}
                  armed={armed.has(t.id)}
                  onArm={() => arm(t.id)}
                  onStartHere={(s, stop) => startHere(t.id, s, stop)}
                />
              )}
            </div>
          ))}
        </div>
        {phone && activeTab && activeTab.kind !== "pending" &&
          (activeTab.kind !== "session" || activeOwnTab === TERMINAL_ID) && (
          <QuickKeys paneId={paneIdFor(activeTab)} />
        )}
      </main>

      {panelShown && (
        <div
          className={`divider ${dragging === "panel" ? "dragging" : ""}`}
          onMouseDown={() => setDragging("panel")}
          title="Drag to resize the panel · double-click to hide it"
          onDoubleClick={() => setInspOpen(false)}
        >
          ⋮
        </div>
      )}
      <div
        className="insp-slot"
        style={panelShown ? undefined : { display: "none" }}
      >
        <ShownContext value={panelShown}>
        <Inspector
          state={state}
          notes={notes.metas}
          onNote={setNotesAt}
          session={
            activeKey
              ? (state.sessions.find((x) => x.key === activeKey) ?? null)
              : null
          }
          activeKey={activeKey}
          tab={inspTab}
          onTab={setInspTab}
          onHide={() => (phone ? setPhonePanel(false) : setInspOpen(false))}
          onDetach={() => active && closeTab(active)}
          onAskMaster={askMaster}
          masterAttached={masterAttached}
        />
        </ShownContext>
      </div>
      {masterShown && (
        <div
          className={`divider ${dragging === "master" ? "dragging" : ""}`}
          onMouseDown={() => setDragging("master")}
          title="Drag to resize master"
        >
          ⋮
        </div>
      )}
      {/* Always mounted: master stays attached while hidden. */}
      <div
        className="master-slot"
        style={masterShown ? undefined : { display: "none" }}
      >
        {useMaster && <MasterPane state={state} shown={masterShown} />}
        {phone && masterAttached && state.master.kind === "attached" && (
          <QuickKeys paneId={masterPaneId(state.master.session.bgId!)} />
        )}
      </div>
      {view === "terminals" && !inspOpen && (
        <button
          className="panel-show"
          onClick={() => setInspOpen(true)}
          title="Show the panel: Details, Tools, Summary"
        >
          ‹ Panel
        </button>
      )}

      {assigning && (
        <AssignDialog
          issue={assigning}
          state={state}
          onClose={() => {
            setAssigning(null);
            setStartWith(undefined);
          }}
          onStart={startSession}
          onResumed={openResumed}
          initialInstructions={startWith}
          onLink={() => {
            setLinking(assigning);
            setAssigning(null);
          }}
        />
      )}
      {prCard && (
        <PrPopup
          card={prCard}
          state={state}
          onClose={() => setPrCard(null)}
          onStartReview={startSession}
          onStart={(card) => setAssigning(issueOf(card))}
          onReviewWithClaude={prReview?.run}
          watchTab={prReview?.watch}
        />
      )}
      {notesAt && (
        <NotesPanel
          notes={notes}
          state={state}
          target={notesAt}
          onTarget={setNotesAt}
          onClose={() => setNotesAt(null)}
          phone={phone}
        />
      )}
      {quickOpen && (
        <QuickOpen session={quickOpen} onClose={() => setQuickOpen(null)} />
      )}
      {palette && (
        <CommandPalette
          state={state}
          onClose={() => setPalette(false)}
          onAction={runAction}
          onOpenSession={openSession}
          onIssue={(i) => {
            const s = sessionForIssue(state.sessions, ticketOf(i));
            if (s) openSession(s);
            else setAssigning(i);
          }}
          onPr={openPr}
        />
      )}
      {dialog === "broadcast" && (
        <BroadcastDialog
          state={state}
          onClose={() => setDialog(null)}
          livePanes={
            new Set(
              tabs.flatMap((t) =>
                t.kind === "session" && armed.has(t.id) ? [t.key] : [],
              ),
            )
          }
        />
      )}
      {dialog === "standup" && (
        <StandupDialog state={state} onClose={() => setDialog(null)} />
      )}
      {dialog === "sprint-summary" && (
        <SprintSummaryDialog state={state} onClose={() => setDialog(null)} />
      )}
      {findAt !== null && findTarget && (
        <div
          className="find-slot"
          style={{
            right: `calc(var(--right-w, 0px) + ${panelShown ? `${panelW} + 6px` : "0px"} + 14px)`,
          }}
        >
          <FindBar
            key={`${view}:${findKey}:${findAt}`}
            target={findTarget}
            onClose={() => setFindAt(null)}
          />
        </div>
      )}
      {cloning && (
        <CloneDialog
          session={cloning}
          state={state}
          onClone={cloneSession}
          onClose={() => setCloning(null)}
        />
      )}
      {newSession && (
        <NewSessionDialog
          // A link's folder arriving while it is open starts it again on that folder.
          key={newSessionCwd ?? "new"}
          state={state}
          taken={state.sessions
            .filter((x) => x.state !== "done")
            .map((x) => x.name)}
          initialCwd={newSessionCwd}
          onStart={startClaude}
          onClose={() => {
            setNewSession(false);
            setNewSessionCwd(null);
          }}
        />
      )}
      {linkOffer && (
        <LinkOfferDialog
          offer={linkOffer}
          onResumed={openResumed}
          onNew={(cwd) => {
            setNewSessionCwd(cwd);
            setNewSession(true);
          }}
          onClose={() => setLinkOffer(null)}
        />
      )}
      {historyOpen && (
        <HistoryDialog
          state={state}
          onOpenSession={openSession}
          onResumed={openResumed}
          onClose={() => setHistoryOpen(false)}
        />
      )}
      {worktreesFor && (
        <WorktreesDialog
          session={worktreesFor}
          worktrees={state.sessionWorktrees[worktreesFor.key] ?? []}
          dir={
            state.stats[worktreesFor.sessionId]?.currentDir ??
            state.tails[worktreesFor.sessionId]?.cwd ??
            worktreesFor.cwd
          }
          onClose={() => setWorktreesFor(null)}
        />
      )}
      {(dialog === "setup" || (showFirstRun && (!state.config.configured || firstRunHeld) && !isWeb())) && (
        <SetupDialog
          state={state}
          firstRun={dialog !== "setup"}
          onHold={setFirstRunHeld}
          onClose={() => {
            // After the first-run setup (finished or skipped), the skills come next, once.
            const first =
              dialog !== "setup" && !load<boolean>("skillsShown", false);
            setDialog(first ? "skills-first" : null);
            setShowFirstRun(false);
            setFirstRunHeld(false);
            save("setupSkipped", true);
          }}
        />
      )}
      {(dialog === "skills" || dialog === "skills-first") && (
        <SkillsDialog
          state={state}
          firstRun={dialog === "skills-first"}
          onClose={() => {
            setDialog(null);
            save("skillsShown", true);
          }}
        />
      )}
      {assignCard && (
        <AssignPopup
          key={ticketKey(assignCard.card.repo, assignCard.card.number)}
          card={assignCard.card}
          me={assignCard.me}
          state={state}
          onClose={() => setAssignCard(null)}
          onStart={(card) => setAssigning(issueOf(card))}
          onAssigned={(card, login) => {
            if (login === assignCard.me)
              setAssigning(issueOf({ ...card, assignees: [login] }));
            else
              flash(
                `${ticketLabel(card.repo, card.number)} assigned to ${login}`,
              );
          }}
        />
      )}
      {linking && (
        <LinkDialog
          issue={linking}
          state={state}
          onClose={() => setLinking(null)}
          onLinked={(s) => {
            flash(
              s
                ? `${s.name} linked to ${ticketLabel(linking.repo, linking.number)}`
                : `Linked to ${ticketLabel(linking.repo, linking.number)}`,
            );
            if (s) openSession(s);
          }}
        />
      )}
      {toast && (
        <div className={`toast ${toast.bad ? "bad" : ""}`}>{toast.text}</div>
      )}
      {dragging && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 40,
            cursor: "col-resize",
          }}
        />
      )}
      {can("browserDecide") && <BrowserApproval state={state} />}
      <WebConfirm />
      <UpdatePrompt u={update} />
      {/* Last on purpose: Electron applies drag and no-drag regions in DOM order, so a button placed
          before the headers under it (drag regions for moving the window) could not be clicked. */}
      {useMaster && (
        <button
          className={`master-toggle ${masterOpen ? "on" : ""}`}
          onClick={() => setMasterOpen((o) => !o)}
          title={`${masterOpen ? "Hide master (it keeps running)" : "Show master"}  ⌘⇧M`}
        >
          <span className="star">★</span> Master
        </button>
      )}
    </div>
  );
}

function ShellPane(p: {
  tab: Extract<Tab, { kind: "shell" }>;
  visible: boolean;
  focus: boolean;
  armed: boolean;
  onArm: () => void;
}) {
  const { tab, visible, focus } = p;
  const [exited, setExited] = useState(false);
  const [gen, setGen] = useState(0);
  // Open Claude there… pressed again: a Claude that exited starts again; a running one is left alone.
  const exitedNow = useRef(false);
  exitedNow.current = exited;
  useEffect(() => {
    if (!tab.asked || !exitedNow.current) return;
    deck().ptyClose(tab.id);
    setExited(false);
    setGen((g) => g + 1);
  }, [tab.asked, tab.id]);
  if (!p.armed)
    return (
      <NotStarted
        label={tab.login ? `gh auth login for ${tab.login}` : tab.claude ? `claude in ${tab.cwd}` : `Shell in ${tab.cwd}`}
        action={tab.claude ? "Open Claude" : "Open shell"}
        onStart={p.onArm}
      />
    );
  return (
    <>
      <TerminalView
        paneId={tab.id}
        spec={tab.login ? { kind: "gh-login" } : tab.claude ? { kind: "claude-here", cwd: tab.cwd } : { kind: "shell", cwd: tab.cwd }}
        visible={visible}
        focusOnShow={focus}
        generation={gen}
        onExit={() => {
          setExited(true);
          if (tab.login) void deck().refresh();
        }}
      />
      {exited && (
        <div
          className="overlay"
          style={{ position: "relative", flex: "none", padding: 10 }}
        >
          <span>{tab.claude ? "Claude exited. You can close this tab." : "Shell exited."}</span>
          <button
            className="btn"
            onClick={() => {
              deck().ptyClose(tab.id);
              setExited(false);
              setGen(gen + 1);
            }}
          >
            Restart
          </button>
        </div>
      )}
    </>
  );
}

function SessionPaneView(p: {
  tab: Extract<Tab, { kind: "session" }>;
  state: AppState;
  visible: boolean;
  focus: boolean;
  /** When a resume last asked for this tab (0: never): reattach an exited terminal and focus it. */
  wakeAt: number;
  onClose: () => void;
  onAskMaster: (s: Session) => void;
  onStartHere: (s: Session, stopOther: boolean) => void;
  masterAttached: boolean;
  armed: boolean;
  onArm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const s = p.state.sessions.find((x) => x.key === p.tab.key);
  const [exited, setExited] = useState(false);
  const [gen, setGen] = useState(0);
  const phone = usePhone();
  const paneId = `s:${p.tab.key}`;
  // The session's own tab row: the terminal stays mounted (and keeps its buffer) under a file tab.
  const own = useSessionTabs(p.tab.key);
  const onTerminal = own.active === TERMINAL_ID;
  const openTab = own.tabs.find((t) => tabId(t) === own.active);
  // A resume woke this session: the "Session ended" / "Detached" terminal attaches again.
  const exitedNow = useRef(exited);
  exitedNow.current = exited;
  useEffect(() => {
    if (!p.wakeAt || !exitedNow.current) return;
    deck().ptyClose(paneId);
    setExited(false);
    setGen((g) => g + 1);
  }, [p.wakeAt, paneId]);

  if (!s) {
    return (
      <div className="welcome">
        <h2>Session no longer listed</h2>
        <div>
          `claude agents` does not list it anymore. It may have been removed.
        </div>
        <button className="btn" onClick={p.onClose}>
          Close tab
        </button>
      </div>
    );
  }

  const reattach = () => {
    deck().ptyClose(paneId);
    setExited(false);
    setGen(gen + 1);
  };

  // Two or more GitHub accounts: which one this session works as (the phone shows it in its header).
  const login = accountLabel(s, p.state.config);
  const ghActive = isMulti(p.state.config) && !!s.ghActive;
  return (
    <>
      {(login || ghActive) && !phone && (
        <div className="pane-head">
          <b>{s.name}</b>
          <SessionAccount login={login} ghActive={ghActive} />
        </div>
      )}
      <SessionTabRow sessionKey={s.key} />
      <HeldBar held={(p.state.held ?? []).filter((m) => m.sessionKey === s.key)} />
      {!onTerminal && openTab && openTab.kind !== "terminal" && (
        <div className="stab-body">
          <SessionTabBody session={s} tab={openTab} visible={p.visible} />
        </div>
      )}
      {own.active === VISUALIZE_ID && (
        <div className="stab-body">
          <VisualizeTab
            session={s}
            state={p.state}
            visible={p.visible}
            contextPct={p.state.stats[s.sessionId]?.contextPct ?? null}
          />
        </div>
      )}
      <div className={`stab-body${onTerminal ? "" : " hidden"}`}>
      {s.kind === "background" && s.bgId && !p.armed ? (
        <NotStarted
          label={
            s.state === "suspended"
              ? `${s.name} is parked. Attaching resumes it.`
              : `${s.name} from your last session`
          }
          action="Attach"
          onStart={p.onArm}
        />
      ) : s.kind === "background" && s.bgId ? (
        <div
          style={{
            position: "relative",
            flex: 1,
            display: "flex",
            minHeight: 0,
          }}
        >
          <TerminalView
            paneId={paneId}
            spec={{ kind: "attach", bgId: s.bgId }}
            visible={p.visible && onTerminal}
            focusOnShow={p.focus}
            focusAt={p.wakeAt}
            generation={gen}
            onExit={() => setExited(true)}
            onOpenPath={(path) => {
              const rel = relativeTo(s.cwd, path);
              if (rel) sessionTabs.open(s.key, { kind: "file", path: rel });
            }}
          />
          {exited && (
            <div className="overlay">
              <h3>{s.state === "done" ? "Session ended" : "Detached"}</h3>
              <div>
                The attach process exited. The background session keeps running
                unless it was stopped.
              </div>
              <button className="btn primary" onClick={reattach}>
                Reattach
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="welcome">
          <h2>{s.name} runs in another terminal</h2>
          <div>
            Interactive session, pid {s.pid}. It can't be attached here; the
            header above still tracks it.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="btn"
              onClick={() => deck().copy(`claude --resume ${s.sessionId}`)}
            >
              Copy resume command
            </button>
            <button className="btn primary" onClick={() => setAsking(true)}>
              Start session here
            </button>
          </div>
          {asking && (
            <StartHereDialog
              session={s}
              isMaster={false}
              onClose={() => setAsking(false)}
              onStart={(stop) => p.onStartHere(s, stop)}
            />
          )}
        </div>
      )}
      </div>
    </>
  );
}

/** Phone: keys a soft keyboard lacks, under the terminal on screen. */
type PaneProps = Parameters<typeof SessionPaneView>[0];
/**
 * A pane behind another tab draws again only for its own session (or its own props): every open
 * tab keeps its pane mounted, and each took every state. The pane in front takes them all.
 */
const SessionPane = steady(SessionPaneView, (a: PaneProps, b: PaneProps) => {
  const { state: sa, ...x } = a;
  const { state: sb, ...y } = b;
  if (!sameDataProps(x, y)) return false;
  if (sa === sb) return true;
  if (a.visible || b.visible) return false;
  const of = (st: AppState) => st.sessions.find((s) => s.key === a.tab.key);
  return of(sa) === of(sb) && sa.config === sb.config;
});

function QuickKeys({ paneId }: { paneId: string }) {
  return (
    <div className="quick-keys" aria-label="Terminal keys">
      {QUICK_KEYS.map((k) => (
        <button
          key={k}
          className="qk"
          // Never take focus (the terminal keeps it, and the soft keyboard stays up). Send on click,
          // so a swipe along the bar scrolls it instead of sending a key.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            terminalKey(paneId, k);
          }}
          tabIndex={-1}
        >
          {k}
        </button>
      ))}
    </div>
  );
}

/**
 * A start Claude Code refused because it was never allowed to work in the folder: say so plainly,
 * open Claude there for the user to answer its prompt, and start the same proposal again.
 */
function StartRefused(p: {
  name: string;
  error: string;
  folder: string | null;
  onClose: () => void;
  onRetry: () => void;
}) {
  const trust = useTrust(p.folder, undefined);
  const ready = trust.trusted === true;
  return (
    <>
      <h2>{p.name} did not start</h2>
      <div title={p.error}>
        <TrustNote trust={trust} />
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn" onClick={p.onClose}>
          Close
        </button>
        <button className="btn primary" onClick={p.onRetry}>
          {ready ? "Start now" : "Try again"}
        </button>
      </div>
    </>
  );
}

/** A retry that started nothing because the ticket has a session already: that session, and no Retry. */
function AlreadyRunning(p: {
  ticket: string;
  name: string;
  session: Session | undefined;
  onOpen: (s: Session) => void;
  onClose: () => void;
}) {
  return (
    <>
      <h2>
        {p.ticket} already has a session: {p.name}
      </h2>
      <div>Nothing new was started.</div>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn" onClick={p.onClose}>
          Close
        </button>
        {p.session && (
          <button className="btn primary" onClick={() => p.onOpen(p.session!)}>
            Open it
          </button>
        )}
      </div>
    </>
  );
}

function NotStarted({
  label,
  action,
  onStart,
}: {
  label: string;
  action: string;
  onStart: () => void;
}) {
  return (
    <div className="welcome">
      <div>{label}</div>
      <button className="btn primary" onClick={onStart}>
        {action}
      </button>
    </div>
  );
}
