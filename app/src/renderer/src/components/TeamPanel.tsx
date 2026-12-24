import { useCallback, useEffect, useRef, useState } from 'react'
import { emailError, teamNameError, teamOpConfirm, type TeamDetail, type TeamOp, type TeamRole, type TeamRow } from '@shared/teams'
import type { AppState } from '@shared/types'
import { deck } from '../deck'
import { Field } from './AccountPanel'

type Ask = { op: TeamOp; title: string; detail: string; button: string }

/**
 * Settings → Team (#143): your teams, what you share with each, their members and invites.
 * Everything is read from and decided by MasterDeck's server; nothing here is kept on the Mac.
 */
export function TeamPanel({ state, onAccount, onRemote }: { state: AppState; onAccount: () => void; onRemote: () => void }) {
  const me = state.account?.kind === 'signedIn' ? state.account.email.toLowerCase() : null
  const [teams, setTeams] = useState<TeamRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [detail, setDetail] = useState<TeamDetail | null>(null)
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [name, setName] = useState('')
  const openRef = useRef(open)
  openRef.current = open

  const load = useCallback(async () => {
    const r = await deck().teamsList()
    if (!r.ok) {
      setError(r.message)
      return
    }
    setError(null)
    setTeams(r.teams)
    const id = openRef.current
    if (!id) return
    if (!r.teams.some((t) => t.id === id)) {
      setOpen(null)
      setDetail(null)
      return
    }
    const d = await deck().teamGet(id)
    if (openRef.current !== id) return
    if (d.ok) setDetail(d.team)
    else setError(d.message)
  }, [])

  // Again when the server says the teams changed (someone joined, a role changed): state.teams is its word.
  const stamp = JSON.stringify(state.teams ?? null)
  useEffect(() => {
    if (me) void load()
  }, [me, stamp, load])

  const show = (id: string | null) => {
    setOpen(id)
    openRef.current = id
    setDetail(null)
    setAsk(null)
    setNote(null)
    if (id) void load()
  }

  const run = async (op: TeamOp, done?: string) => {
    setBusy(true)
    setAsk(null)
    setNote(null)
    try {
      const r = await deck().teamAct(op)
      if (!r.ok) {
        setError(r.message)
        return false
      }
      setError(null)
      if (done) setNote(done)
      if (op.op === 'create' && r.id) openRef.current = r.id
      if (op.op === 'create' && r.id) setOpen(r.id)
      await load()
      return true
    } finally {
      setBusy(false)
    }
  }

  /** Ask first when the op takes something away; otherwise do it. */
  const act = (op: TeamOp, ctx: { team: string; who?: string; self?: boolean; lastMember?: boolean }, done?: string) => {
    const c = teamOpConfirm(op, ctx)
    if (c) setAsk({ op, ...c })
    else void run(op, done)
  }

  if (!me)
    return (
      <>
        <p className="set-hint team-lead">
          A team sees which tickets your sessions work on, so two people do not start on the same one. Teams belong to your MasterDeck account.
        </p>
        <Field label="Account" hint="Teams need a signed-in account.">
          <button className="btn" onClick={onAccount}>
            Sign in…
          </button>
        </Field>
      </>
    )

  const nameErr = name ? teamNameError(name) : null
  return (
    <>
      <p className="set-hint team-lead">
        A team sees, on its Board, that you have a session on a ticket: the ticket, whether the session is working, waiting or idle, when it was last active, and your
        name and GitHub login. Nothing else: not the session's name, its folder, its conversation or its cost. Hide a single session from its right-click menu.
      </p>
      {/* Presence travels over the remote line: without it a team neither sees your sessions nor shows you theirs. */}
      {state.remote?.conn !== 'connected' && (teams?.length ?? 0) > 0 && (
        <p className="team-warn" role="status">
          {state.remote?.conn === 'off' || !state.remote
            ? 'Remote is off, so your sessions are not shared and the Board does not show teammates.'
            : 'MasterDeck is not connected to its server, so your sessions are not shared and the Board does not show teammates.'}{' '}
          <button className="btn" onClick={onRemote}>
            Remote settings
          </button>
        </p>
      )}
      {error && (
        <p className="team-error" role="alert">
          {error}{' '}
          {teams === null && (
            <button className="btn" onClick={() => void load()}>
              Try again
            </button>
          )}
        </p>
      )}
      {teams === null && !error && <p className="set-hint">Loading…</p>}
      {teams?.length === 0 && <p className="set-hint">You are in no team yet. Create one below, or open the link in an invite someone sent you.</p>}
      {teams?.map((t) => (
        <section key={t.id} className={`team-card${open === t.id ? ' open' : ''}`} aria-label={`Team ${t.name}`}>
          <header className="team-head">
            <button className="team-name" aria-expanded={open === t.id} onClick={() => show(open === t.id ? null : t.id)}>
              <span className="mark">{open === t.id ? '▾' : '▸'}</span>
              {t.name}
            </button>
            <span className="chip muted">{t.role === 'admin' ? 'Admin' : 'Member'}</span>
            <span className="muted">
              {t.members} {t.members === 1 ? 'member' : 'members'}
            </span>
            <span style={{ flex: 1 }} />
            <label className="team-share" title="Off: this team sees none of your sessions, and what it had is removed at once">
              Share my Board presence
              <button
                className={`switch ${t.sharePresence ? 'on' : ''}`}
                role="switch"
                aria-checked={t.sharePresence}
                aria-label={`Share my Board presence with ${t.name}`}
                disabled={busy}
                onClick={() => void run({ op: 'share', team: t.id, on: !t.sharePresence })}
              />
            </label>
          </header>
          {open === t.id && (
            <TeamBody team={t} detail={detail} me={me} busy={busy} act={act} run={run} />
          )}
          {open === t.id && ask && (
            <div className="team-ask" role="alertdialog" aria-label={ask.title}>
              <div>
                <b>{ask.title}</b>
                <div className="set-hint">{ask.detail}</div>
              </div>
              <span style={{ flex: 1 }} />
              <button className="btn" onClick={() => setAsk(null)} autoFocus>
                Cancel
              </button>
              <button className="btn danger" disabled={busy} onClick={() => void run(ask.op)}>
                {ask.button}
              </button>
            </div>
          )}
          {open === t.id && note && <p className="team-note">{note}</p>}
        </section>
      ))}
      {teams && (
        <Field label="New team" hint="You become its admin. Invite people by email afterwards.">
          <form
            className="f-row"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim() || nameErr) return
              void run({ op: 'create', name: name.trim() }).then((ok) => ok && setName(''))
            }}
          >
            <input className="input" style={{ flex: 1 }} value={name} maxLength={60} placeholder="Team name" aria-label="Team name" aria-invalid={!!nameErr} onChange={(e) => setName(e.target.value)} />
            <button className="btn primary" disabled={busy || !name.trim() || !!nameErr}>
              Create team
            </button>
          </form>
        </Field>
      )}
      {nameErr && <p className="team-error">{nameErr}</p>}
    </>
  )
}

function TeamBody({
  team,
  detail,
  me,
  busy,
  act,
  run,
}: {
  team: TeamRow
  detail: TeamDetail | null
  me: string
  busy: boolean
  act: (op: TeamOp, ctx: { team: string; who?: string; self?: boolean; lastMember?: boolean }, done?: string) => void
  run: (op: TeamOp, done?: string) => Promise<boolean>
}) {
  const admin = team.role === 'admin'
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<TeamRole>('member')
  const [renaming, setRenaming] = useState<string | null>(null)
  if (!detail || detail.id !== team.id) return <p className="set-hint team-pad">Loading…</p>
  const mine = detail.members.find((m) => m.email.toLowerCase() === me)
  const emailErr = email ? emailError(email) : null
  const renameErr = renaming !== null ? teamNameError(renaming) : null
  return (
    <div className="team-body">
      <table className="team-table">
        <thead>
          <tr>
            <th scope="col">Member</th>
            <th scope="col">Role</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {detail.members.map((m) => {
            const self = m.userId === mine?.userId
            return (
              <tr key={m.userId}>
                <th scope="row">
                  <div className="set-label">
                    {m.name || m.email}
                    {self && <span className="muted"> (you)</span>}
                  </div>
                  <div className="set-hint">{m.email}</div>
                </th>
                <td>
                  {admin ? (
                    <select
                      className="input"
                      aria-label={`Role of ${m.name || m.email}`}
                      value={m.role}
                      disabled={busy}
                      onChange={(e) => void run({ op: 'role', team: team.id, user: m.userId, role: e.target.value as TeamRole })}
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                    </select>
                  ) : m.role === 'admin' ? (
                    'Admin'
                  ) : (
                    'Member'
                  )}
                </td>
                <td className="team-actions">
                  {self ? (
                    <button className="btn" disabled={busy} onClick={() => act({ op: 'remove', team: team.id, user: m.userId }, { team: team.name, self: true, lastMember: detail.members.length === 1 })}>
                      Leave
                    </button>
                  ) : (
                    admin && (
                      <button className="btn" disabled={busy} onClick={() => act({ op: 'remove', team: team.id, user: m.userId }, { team: team.name, who: m.name || m.email })}>
                        Remove
                      </button>
                    )
                  )}
                </td>
              </tr>
            )
          })}
          {(detail.invites ?? []).map((i) => (
            <tr key={i.id} className="team-invited">
              <th scope="row">
                <div className="set-label">{i.email}</div>
                <div className="set-hint">Invited · the link works until {new Date(i.expiresAt).toLocaleDateString()}</div>
              </th>
              <td>{i.role === 'admin' ? 'Admin' : 'Member'}</td>
              <td className="team-actions">
                <button className="btn" disabled={busy} onClick={() => void run({ op: 'revokeInvite', team: team.id, invite: i.id }, 'The invite no longer works.')}>
                  Revoke
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {admin && (
        <>
          <form
            className="f-row team-invite"
            onSubmit={(e) => {
              e.preventDefault()
              if (!email.trim() || emailErr) return
              const to = email.trim().toLowerCase()
              void run({ op: 'invite', team: team.id, email: to, role }, `Invite sent to ${to}. Only the account with that address can join with it.`).then((ok) => ok && setEmail(''))
            }}
          >
            <input className="input" style={{ flex: 1 }} type="email" value={email} placeholder="name@example.com" aria-label="Email to invite" aria-invalid={!!emailErr} onChange={(e) => setEmail(e.target.value)} />
            <select className="input" aria-label="Role for the invite" value={role} onChange={(e) => setRole(e.target.value as TeamRole)}>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
            <button className="btn primary" disabled={busy || !email.trim() || !!emailErr}>
              Send invite
            </button>
          </form>
          {emailErr && <p className="team-error">{emailErr}</p>}
          <div className="f-row team-foot">
            {renaming === null ? (
              <button className="btn" onClick={() => setRenaming(team.name)}>
                Rename…
              </button>
            ) : (
              <form
                className="f-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (renameErr) return
                  void run({ op: 'rename', team: team.id, name: renaming.trim() }).then((ok) => ok && setRenaming(null))
                }}
              >
                <input className="input" style={{ flex: 1 }} value={renaming} maxLength={60} aria-label="Team name" aria-invalid={!!renameErr} autoFocus onChange={(e) => setRenaming(e.target.value)} />
                <button className="btn primary" disabled={busy || !!renameErr}>
                  Save
                </button>
                <button type="button" className="btn" onClick={() => setRenaming(null)}>
                  Cancel
                </button>
              </form>
            )}
            <span style={{ flex: 1 }} />
            {renaming === null && (
              <button className="btn danger" disabled={busy} onClick={() => act({ op: 'delete', team: team.id }, { team: team.name })}>
                Delete team…
              </button>
            )}
          </div>
          {renameErr && <p className="team-error">{renameErr}</p>}
        </>
      )}
    </div>
  )
}
