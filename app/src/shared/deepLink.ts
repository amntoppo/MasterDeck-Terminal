/**
 * MasterDeck links (`masterdeck://session/<id>`): a click in a browser, a chat or a terminal opens
 * the app and that session. The id is the session's `Session.key` (what "Copy link" writes: the
 * background id, which survives a resume); a link written by hand may also carry a session id, a
 * background id or its first 8+ characters, or the session's name.
 */
import type { Session } from "./types";

export const DEEP_LINK_SCHEME = "masterdeck";

export type DeepLink = { kind: "session"; id: string };

/** What an id may hold: ids, names. No control characters, no path tricks; at most 200 characters. */
const ID = /^[^\x00-\x1f\x7f/\\]{1,200}$/;

/**
 * `masterdeck://session/<id>` (also `masterdeck:session/<id>` and `masterdeck://session?id=<id>`)
 * → the link; anything else → null. Never throws.
 */
export function parseDeepLink(raw: string): DeepLink | null {
  if (typeof raw !== "string" || raw.length > 1000) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== `${DEEP_LINK_SCHEME}:`) return null;
  // `masterdeck://session/x`: host "session", path "/x". `masterdeck:session/x`: path "session/x".
  const parts = [u.host, ...u.pathname.split("/")].filter(Boolean);
  if (parts[0] !== "session") return null;
  let id: string | null = parts.length === 2 ? parts[1] : null;
  if (parts.length === 1) id = u.searchParams.get("id");
  if (!id) return null;
  try {
    id = decodeURIComponent(id).trim();
  } catch {
    return null;
  }
  return ID.test(id) ? { kind: "session", id } : null;
}

/** The link "Copy link" writes for a session. */
export function sessionLink(s: Pick<Session, "key">): string {
  return `${DEEP_LINK_SCHEME}://session/${encodeURIComponent(s.key)}`;
}

/**
 * The session a link means, or null. Exact ids first (key, background id, session id), then a
 * unique prefix of 8 or more characters of a background or session id, then a unique name (case
 * ignored). An ambiguous prefix or name opens nothing rather than the wrong session.
 */
export function findLinkedSession<S extends Pick<Session, "key" | "sessionId" | "bgId" | "name">>(
  sessions: readonly S[],
  id: string,
): S | null {
  const exact = sessions.find(
    (s) => s.key === id || s.bgId === id || s.sessionId === id,
  );
  if (exact) return exact;
  const one = (hits: S[]): S | null => (hits.length === 1 ? hits[0] : null);
  if (id.length >= 8) {
    const hit = one(
      sessions.filter(
        (s) => (s.bgId?.startsWith(id) ?? false) || s.sessionId.startsWith(id),
      ),
    );
    if (hit) return hit;
  }
  const lower = id.toLowerCase();
  return one(sessions.filter((s) => s.name.toLowerCase() === lower));
}

/** The first MasterDeck link among a process's arguments (Windows passes the link as one). */
export function deepLinkArg(argv: readonly string[]): string | null {
  return (
    argv.find((a) => a.toLowerCase().startsWith(`${DEEP_LINK_SCHEME}:`)) ??
    null
  );
}

/** A link's session that is not listed but whose conversation is on disk: the window offers Resume. */
export interface EndedSession {
  /** The newest session id of it with a transcript (`claude --bg --resume <sessionId>`). */
  sessionId: string;
  /** Its title (custom, else Claude's), if the transcript has one. */
  title: string | null;
  cwd: string;
  lastActivity: number;
}

/** What the window shows for a link to no listed session: Resume when `ended`, and New session. */
export interface LinkOffer {
  id: string;
  ended: EndedSession | null;
}

/**
 * The session ids a link may mean among sessions no longer listed, or null. A background id is
 * the first 8 characters of its first session id and every resume adds an id (`history`, by
 * background id); a link may carry any of those. A prefix that fits more than one conversation
 * (and is no background id MasterDeck recorded) means nothing.
 */
export function endedCandidates(
  id: string,
  history: Readonly<Record<string, readonly string[]>>,
  prefixed: readonly string[],
): string[] | null {
  const uniq = (ids: readonly string[]) => [...new Set(ids)];
  if (Object.hasOwn(history, id))
    return uniq([...history[id], ...prefixed.filter((p) => p.startsWith(id))]);
  for (const ids of Object.values(history)) if (ids.includes(id)) return uniq(ids);
  if (prefixed.includes(id)) return [id];
  return prefixed.length === 1 ? [...prefixed] : null;
}

/** The name a resumed session gets: its title, cut to what `claude -n` takes. */
export function resumeName(e: Pick<EndedSession, "title">): string {
  return (e.title ?? "").replace(/[^A-Za-z0-9 ._-]/g, "").trim().slice(0, 60) || "resumed";
}
