/**
 * Terminal output on its way to the Mac's window, gathered per pane.
 *
 * A pane in front is sent at once when it was quiet (a typed key's echo waits for nothing), and a
 * burst is gathered into one message per `FRONT_MS`. A pane the window does not show is sent
 * every `HIDDEN_MS`: its terminal still has the whole output when the user switches to it, but a
 * working session's spinner no longer wakes the window ten times a second for a tab nobody sees.
 *
 * Each message carries the output joined in order and the `seq` of its end, as a single chunk
 * does, so a view drops or cuts what its replay already covers the same way (`afterSeq`).
 */
export const FRONT_MS = 4;
export const HIDDEN_MS = 300;
/** Output waiting for a hidden pane goes at once past this many characters: never one huge message. */
export const HIDDEN_MAX = 256 * 1024;

interface Waiting {
  d: string;
  seq: number;
  timer: ReturnType<typeof setTimeout> | null;
  /** When the timer fires (ms): a pane that comes to the front is not left on a hidden pane's wait. */
  due: number;
}

/**
 * Output that asks the terminal something and waits for its answer: device attributes (`CSI c`,
 * `CSI > c`), status and cursor position (`CSI 5 n`, `CSI 6 n`), the terminal's name (`CSI > q`),
 * a mode (`CSI ? … $ p`), a colour (`OSC 4/10/11/12 ; ?`), a setting (`DCS $ q`).
 */
// eslint-disable-next-line no-control-regex
const ASKS = /\x1b\[[>=]?\d*c|\x1b\[\??[56]n|\x1b\[>\d*q|\x1b\[\??\d+\$p|\x1b\](?:4;\d+|1[0-2]);\?|\x1bP\$q/;

export class PtyBatch {
  private waiting = new Map<string, Waiting>();
  private sentAt = new Map<string, number>();

  constructor(
    /** Deliver one message for the pane. */
    private send: (id: string, d: string, seq: number) => void,
    /** Whether the window shows the pane now. */
    private front: (id: string) => boolean,
    private now: () => number = Date.now,
  ) {}

  push(id: string, d: string, seq: number): void {
    const now = this.now();
    const w = this.waiting.get(id);
    // A question to the terminal is answered by the window's xterm, hidden or not: it goes now.
    const asks = ASKS.test(d);
    const front = asks || this.front(id);
    if (!w) {
      if (front && now - (this.sentAt.get(id) ?? -Infinity) >= FRONT_MS) {
        this.sentAt.set(id, now);
        this.send(id, d, seq);
        return;
      }
      const wait = front ? Math.max(1, (this.sentAt.get(id) ?? now) + FRONT_MS - now) : HIDDEN_MS;
      this.waiting.set(id, { d, seq, due: now + wait, timer: setTimeout(() => this.flush(id), wait) });
      return;
    }
    w.d += d;
    w.seq = seq;
    if (asks) this.flush(id);
    else if (!front && w.d.length >= HIDDEN_MAX) this.flush(id);
    // It came to the front while its output waited as a hidden pane's.
    else if (front && w.due - now > FRONT_MS) this.flush(id);
  }

  /** Send what waits for the pane now (it came to the front, or it exits). */
  flush(id: string): void {
    const w = this.waiting.get(id);
    if (!w) return;
    this.waiting.delete(id);
    if (w.timer) clearTimeout(w.timer);
    this.sentAt.set(id, this.now());
    this.send(id, w.d, w.seq);
  }

  flushAll(): void {
    for (const id of [...this.waiting.keys()]) this.flush(id);
  }

  /** The pane is gone: what waited for it is dropped with it. */
  drop(id: string): void {
    const w = this.waiting.get(id);
    if (w?.timer) clearTimeout(w.timer);
    this.waiting.delete(id);
    this.sentAt.delete(id);
  }
}
