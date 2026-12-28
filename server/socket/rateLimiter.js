/**
 * Per-user token buckets for socket events. Keyed by user id, not socket,
 * so opening more connections does not buy more throughput.
 *
 * capacity = burst size, refillPerSec = sustained rate.
 * silent buckets (typing, cursor) drop excess quietly and never count as abuse.
 */
const LIMITS = {
  join: { capacity: 10, refillPerSec: 1 },
  message: { capacity: 10, refillPerSec: 2 },
  mutate: { capacity: 15, refillPerSec: 3 }, // edit, delete, react, pin
  read: { capacity: 20, refillPerSec: 5 },
  typing: { capacity: 10, refillPerSec: 3, silent: true },
  cursor: { capacity: 40, refillPerSec: 25, silent: true },
  draw: { capacity: 60, refillPerSec: 20 },
  board: { capacity: 10, refillPerSec: 1 }, // clear, undo, state requests
  call: { capacity: 3, refillPerSec: 1 / 20 }, // ring someone: 3 then 1 per 20s
  signal: { capacity: 200, refillPerSec: 50 }, // ICE candidates, answers
  misc: { capacity: 20, refillPerSec: 5 },
};

const ABUSE_WINDOW_MS = 10 * 1000;
const ABUSE_THRESHOLD = 60; // rejected non-silent events per window before disconnect
const IDLE_EVICT_MS = 10 * 60 * 1000;

class SocketRateLimiter {
  constructor(limits = LIMITS) {
    this.limits = limits;
    this.users = new Map(); // userId -> { buckets: {}, strikes: [], lastSeen }
    this.sweeper = setInterval(() => this.sweep(), IDLE_EVICT_MS);
    this.sweeper.unref();
  }

  entry(userId) {
    let e = this.users.get(userId);
    if (!e) {
      e = { buckets: {}, strikes: [], lastSeen: Date.now() };
      this.users.set(userId, e);
    }
    e.lastSeen = Date.now();
    return e;
  }

  /**
   * @returns {{ allowed: boolean, silent: boolean, abusive: boolean, retryAfterMs: number }}
   */
  consume(userId, category) {
    const limit = this.limits[category] || this.limits.misc;
    const e = this.entry(userId);
    const now = Date.now();
    const b = e.buckets[category] || (e.buckets[category] = { tokens: limit.capacity, at: now });

    b.tokens = Math.min(limit.capacity, b.tokens + ((now - b.at) / 1000) * limit.refillPerSec);
    b.at = now;

    if (b.tokens >= 1) {
      b.tokens -= 1;
      return { allowed: true, silent: !!limit.silent, abusive: false, retryAfterMs: 0 };
    }

    const retryAfterMs = Math.ceil(((1 - b.tokens) / limit.refillPerSec) * 1000);
    if (limit.silent) return { allowed: false, silent: true, abusive: false, retryAfterMs };

    e.strikes = e.strikes.filter((t) => now - t < ABUSE_WINDOW_MS);
    e.strikes.push(now);
    return { allowed: false, silent: false, abusive: e.strikes.length >= ABUSE_THRESHOLD, retryAfterMs };
  }

  sweep() {
    const cutoff = Date.now() - IDLE_EVICT_MS;
    for (const [id, e] of this.users) if (e.lastSeen < cutoff) this.users.delete(id);
  }
}

module.exports = { SocketRateLimiter, LIMITS };
