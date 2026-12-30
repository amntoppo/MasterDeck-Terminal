import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { DECK_ACCESS } from './remoteDeck'
import { CH } from './ipc'

// Only DeckApi members: everything after "export interface DeckApi" up to the closing brace.
const api = (() => {
  const src = readFileSync(new URL('./ipc.ts', import.meta.url), 'utf8')
  const body = src.slice(src.indexOf('export interface DeckApi'))
  return [...body.slice(0, body.indexOf('\n}')).matchAll(/^\s{2}(\w+)\??\s*[(:]/gm)].map((m) => m[1])
})()

describe('DECK_ACCESS', () => {
  it('classifies every DeckApi member', () => {
    for (const m of api) expect(DECK_ACCESS, `unclassified DeckApi member: ${m}`).toHaveProperty(m)
    expect(Object.keys(DECK_ACCESS).length).toBe(api.length)
  })
  it('remote entries name a real channel', () => {
    const chans = new Set(Object.values(CH))
    for (const [m, a] of Object.entries(DECK_ACCESS)) if (a.kind === 'remote' || a.kind === 'event') expect(chans, m).toContain(a.ch)
  })
  it('allowlist is stage 1 plus stage 2; identity and native-window methods stay blocked', () => {
    const remote = Object.entries(DECK_ACCESS).filter(([, a]) => a.kind === 'remote' || a.kind === 'event').map(([m]) => m).sort()
    const stage1 = ['answerMenu','approve','defaultModel','dismissStopped','getState','inboxAct','linkSession','peersSet','peersSync','modSet','masterStart','onFocusSession','onPtyData','onPtyExit','onShowInboxItem','onShowNeedsYou','onState','ptyClose','ptyOpen','ptyResize','ptyWrite','queueEdit','queueList','queueSendNext','reject','resumeSession','resumeStopped','sendText','heldSend','heldDrop','setManualStatus','setStatus','startClaude','stopOtherSession','stopSession','stopSessions','templates','workspaceRepos']
    const stage2 = ['setSprint','refresh','refreshBoard','refreshTeamPrs','ticketBuilderPrepare','prReviewPrepare','autoReviewSet','reviewBatchAdd','reviewBatchCancel','reviewBatchRetry','prWatchSet','saveTemplate','deleteTemplate','workflowGet','workflowBuiltinRestore','issueBody','issueSubIssues','draftAssign','ticketMemory','assign','assignIssue','ticketCreate','ticketRepoMeta','prSummary','tokensByDay','janitor','removeWorktree','removeSession','searchHistory','historyTranscript','workflowSave','workflowTemplateSave','workflowTemplateDelete','workflowBuilderPrepare','workflowDraftGet','workflowDraftDiscard','workflowDraftApply','workflowStatus','workflowLoopHistory','workflowLoopStop','workflowLoopMore','workflowTriggerDelete','sessionWorkflowGet','sessionWorkflowSave','watchStop','watchEvents','prDetail','summaryGet','summaryMake','summaryPost','standupCommits','getSettings','setSettings','notifyTest','statuslineInstall','statuslineUninstall','modsInstall','modsUninstall','modsReload','skillReinstall','skillRemove','configDetect','configDetectAll','configSave','setupTool','setupCheck','startHere','onWorkflowDraft','onTicketsCreated','accountFor','folderExists','boardRepos','assignableUsers','notesList','notesGet','notesSearch','notesSave','notesDelete','onNotesChanged','schedList','schedSave','schedDelete','schedEnable','schedRunNow','onSchedChanged','btwList','btwAsk','btwStop','btwRemove','onBtwEvent','filesList','filesRead','diffList','diffFile','procsList','procsOutput','procsAll','activityList','onActivityChanged','sessionGroupsAct','teamsList','teamGet','teamAct','teamPresence','teamHide','shareRevoke','shareRevokeAll','cloneSession','sharedPrAct','sharedPrLog','vizRead','vizDetail','rewindPreview','rewindDiff','rewind']
    expect(remote).toEqual([...stage1, ...stage2].sort())
    for (const m of ['pickFolder','openEditor','accountSignIn','ghUser','ghAccounts','ghOwners','onAutoOpen','onGhLogin','browserDecide','browserRevoke','boardCreatePlan','boardCreate','boardCreateRetry','onBoardCreateProgress','meetingsSetup','meetingsConsent','meetingsPermission','meetingsModel','onMeetingsModelProgress','meetingsRestart','meetingsMicOff','meetingsMuteCheck'] as const) expect(DECK_ACCESS[m].kind, m).toBe('blocked')
  })
})
