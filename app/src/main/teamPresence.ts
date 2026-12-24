import type { PresenceEntry, TeamInfo } from '@shared/remote'
import { PRESENCE_RETRY_MS, PRESENCE_SEND_MS, PRESENCE_UNKNOWN_MS, newlyShared, sendPlan } from '@shared/teamPresence'

export interface TeamPresenceOpts {
  /** Sends the set over the remote line; false when the line is not up. */
  send: (entries: PresenceEntry[]) => boolean
  now?: () => number
  log?: (line: string) => void
}

/**
 * Publishes this Mac's Board presence (#143): the set built from each state (`presenceEntries`),
 * sent when it changed and when `sendPlan` allows. Nothing goes before the server sent `teams` on
 * this connection, and nothing while no team shares presence.
 */
export class TeamPresencePublisher {
  private teams: TeamInfo[] | null = null
  private sent: PresenceEntry[] | null = null
  private sentAt = 0
  private holdUntil = 0
  private next: PresenceEntry[] = []
  /** No set was built yet: nothing is sent, an empty set would say "no sessions" without knowing. */
  private known = false
  private unknownSince: number | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(private o: TeamPresenceOpts) {}

  private now(): number {
    return this.o.now?.() ?? Date.now()
  }

  /** The server's `teams` message (after every welcome and on a change), or null when the line dropped. */
  onTeams(teams: TeamInfo[] | null): void {
    if (teams === null) {
      // A new connection starts over: the server may have dropped what this Mac sent.
      this.sent = null
      this.holdUntil = 0
    } else if (this.sent !== null && newlyShared(this.teams, teams)) {
      // Another team shares now: it gets the set, no sooner than the gap since the last send.
      this.sent = null
      this.holdUntil = this.sentAt + PRESENCE_SEND_MS
    }
    this.teams = teams
    this.run()
  }

  /** The set as of the latest state. */
  onEntries(entries: PresenceEntry[]): void {
    this.next = entries
    this.known = true
    this.unknownSince = null
    this.run()
  }

  /** A state without a readable session list. After PRESENCE_UNKNOWN_MS of those the set is emptied. */
  onUnknown(): void {
    const now = this.now()
    this.unknownSince ??= now
    if (!this.known || now - this.unknownSince < PRESENCE_UNKNOWN_MS || !this.next.length) return
    this.next = []
    this.run()
  }

  /** The server stored nothing (`presence_retry`): the set goes again after a pause. */
  retry(): void {
    this.sent = null
    this.holdUntil = this.now() + PRESENCE_RETRY_MS
    this.run()
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.teams = null
    this.sent = null
    this.holdUntil = 0
  }

  private run(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!this.known) return
    const now = this.now()
    const plan = sendPlan({ now, teams: this.teams, sent: this.sent, sentAt: this.sentAt, next: this.next, holdUntil: this.holdUntil > now ? this.holdUntil : undefined })
    if (plan.do === 'none') return
    if (plan.do === 'wait') {
      this.timer = setTimeout(() => this.run(), plan.ms)
      this.timer.unref?.()
      return
    }
    if (!this.o.send(plan.entries)) return // the line is down: its next `teams` starts this again
    this.sent = plan.entries
    this.sentAt = now
    this.holdUntil = 0
  }
}
