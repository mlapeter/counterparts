/**
 * THE HOOKS KEY (PLG1 piece 1, 2026-12-03; design: thin-client design §2.1b and §2.5 item 5).
 *
 * A per-person key a Claude plugin's hook sends to the hooks door (`hooks-door.ts`), so a hook in a cloud
 * session can say whose memory it wants. Issued, listed and revoked on the account page, behind
 * `AppOptions.hooksDoor` (off by default).
 *
 * THE GUARANTEES:
 *   - **A hooks key opens the hooks door and nothing else.** Only `hooks-door.ts` calls `caller`. `/mcp`'s
 *     `authenticate` is OAuth's and never reads this table; the dashboard and the account pages read the web
 *     session cookie, never a bearer. That is the barrier: the shapes are not one. A key passes `/mcp`'s
 *     bearer parser (`server.ts#bearer` allows `_`), and `authenticate` then finds no grant for it and refuses.
 *     The other way, `caller` needs the `cph_` prefix, which no OAuth token has. Tested both ways
 *     (`test/plg1-hooks-key.test.ts`), the key handed to `authenticate` itself among them.
 *   - **Only a hash is kept** (`sha256` of the whole key, CONTRACT §9). The key is shown once, on the answer to
 *     the form that made it, and never again: not in a URL, an audit row, a log or the list.
 *   - **At most `HOOKS_KEYS_MAX` live keys a person.** A new one past it is refused until one is revoked.
 *   - **A key works only while its person is live** (`people.state = 'active'`) and has an active store; a
 *     pending delete stops it at once, and every way of locking an account revokes all of them
 *     (`revokeAll`, run beside `oauth.revokeAll`), so a Keep doesn't bring them back (as connections). The erase
 *     deletes the rows (`Accounts.markDeleted`).
 *   - **Audit rows**: `hooks.key.issued`, `hooks.key.revoked`, `hooks.key.refused` (over the limit),
 *     `hooks.keys.revoked-all` (with how many), each with the key's row id at most, never the key.
 *   - **Last used**, to within ten minutes: one write per key per ten minutes at most, so a busy hook doesn't
 *     write the control database on every call.
 */
import { createHash, randomBytes } from "node:crypto";

import type { Db } from "../../src/core/store/db.js";

// The same three as `accounts.ts` (kept here so the two files don't import each other).
const sha256 = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");
const secret = (prefix: string): string => `${prefix}${randomBytes(32).toString("base64url")}`;
const id128 = (): string => randomBytes(16).toString("hex");

/** The key's shape: the kind prefix and 32 random bytes in base64url. */
export const HOOKS_KEY_PREFIX = "cph_";
export const HOOKS_KEY_SHAPE = /^cph_[A-Za-z0-9_-]{43}$/;
/** Live keys a person may hold at once (one per device or plugin download, with room to rotate). */
export const HOOKS_KEYS_MAX = 5;
/** A key's label, as typed on the account page: trimmed, this long at most. */
export const HOOKS_KEY_LABEL_MAX = 60;
/** How stale "last used" may be. */
export const HOOKS_KEY_TOUCH_MS = 10 * 60 * 1000;

export const HOOKS_KEYS_SCHEMA = `
CREATE TABLE IF NOT EXISTS hooks_keys (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id),
  key_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS hooks_keys_person ON hooks_keys(person_id);
`;

/** One key as the account page lists it: never the key itself. */
export interface HooksKeyView {
  readonly id: string;
  readonly label: string | null;
  readonly createdAt: number;
  readonly lastUsedAt: number | null;
}

/** Who a valid hooks key speaks for (the door's caller). */
export interface HooksKeyCaller {
  readonly personId: string;
  readonly storeId: string;
  readonly keyId: string;
  readonly timeZone?: string;
}

export type IssueResult = { readonly ok: true; readonly key: string; readonly id: string } | { readonly ok: false; readonly reason: "limit" | "not-live" };

/** A label as typed: printable, trimmed, cut to `HOOKS_KEY_LABEL_MAX`; null when empty. */
export function cleanLabel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const t = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, HOOKS_KEY_LABEL_MAX);
  return t === "" ? null : t;
}

export class HooksKeys {
  private readonly db: Db;
  private readonly now: () => number;
  private readonly audit: (personId: string | null, action: string, detail: string | null) => void;

  constructor(db: Db, now: () => number, audit: (personId: string | null, action: string, detail: string | null) => void) {
    this.db = db;
    this.now = now;
    this.audit = audit;
  }

  /** A new key for a live person, or why not. The key is in the answer and nowhere else. */
  issue(personId: string, label: unknown): IssueResult {
    const live = this.db.get<{ one: number }>("SELECT 1 AS one FROM people WHERE id = ? AND state = 'active'", personId) !== undefined;
    if (!live) return { ok: false, reason: "not-live" };
    const key = secret(HOOKS_KEY_PREFIX);
    const id = id128();
    const made = this.db.transaction((): boolean => {
      const n = this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM hooks_keys WHERE person_id = ? AND revoked_at IS NULL", personId)?.n ?? 0;
      if (n >= HOOKS_KEYS_MAX) return false;
      this.db.run("INSERT INTO hooks_keys (id, person_id, key_hash, label, created_at) VALUES (?, ?, ?, ?, ?)", id, personId, sha256(key), cleanLabel(label), this.now());
      return true;
    });
    if (!made) {
      this.audit(personId, "hooks.key.refused", "limit");
      return { ok: false, reason: "limit" };
    }
    this.audit(personId, "hooks.key.issued", id);
    return { ok: true, key, id };
  }

  /** This person's live keys, newest first. */
  list(personId: string): HooksKeyView[] {
    return this.db
      .all<{ id: string; label: string | null; created_at: number; last_used_at: number | null }>(
        "SELECT id, label, created_at, last_used_at FROM hooks_keys WHERE person_id = ? AND revoked_at IS NULL ORDER BY created_at DESC, id",
        personId,
      )
      .map((r) => ({ id: r.id, label: r.label, createdAt: r.created_at, lastUsedAt: r.last_used_at }));
  }

  /** Revoke one of this person's keys. An id that isn't theirs, or is already revoked, does nothing: false. */
  revoke(personId: string, id: unknown): boolean {
    if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return false;
    this.db.run("UPDATE hooks_keys SET revoked_at = ? WHERE id = ? AND person_id = ? AND revoked_at IS NULL", this.now(), id, personId);
    const changed = (this.db.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0) === 1;
    if (changed) this.audit(personId, "hooks.key.revoked", id);
    return changed;
  }

  /** Every live key of this person revoked (a delete's lock, a suspension, a reviewer's end). Returns how many. */
  revokeAll(personId: string): number {
    this.db.run("UPDATE hooks_keys SET revoked_at = ? WHERE person_id = ? AND revoked_at IS NULL", this.now(), personId);
    const n = this.db.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
    if (n > 0) this.audit(personId, "hooks.keys.revoked-all", String(n));
    return n;
  }

  /** The erase: this person's rows gone (`Accounts.markDeleted`, inside its transaction). */
  eraseOf(personId: string): void {
    this.db.run("DELETE FROM hooks_keys WHERE person_id = ?", personId);
  }

  /**
   * THE DOOR'S CHECK: a key → its person and store, or null. Null for anything not shaped like a key (an OAuth
   * token, a session cookie's value), an unknown or revoked key, a person not live, or no active store. Touches
   * "last used" at most once per `HOOKS_KEY_TOUCH_MS`.
   */
  caller(key: string): HooksKeyCaller | null {
    if (!HOOKS_KEY_SHAPE.test(key)) return null;
    const row = this.db.get<{ id: string; person_id: string; last_used_at: number | null; time_zone: string | null; store_id: string | null }>(
      `SELECT k.id, k.person_id, k.last_used_at, p.time_zone,
              (SELECT s.id FROM stores s WHERE s.person_id = p.id AND s.state = 'active' ORDER BY s.created_at LIMIT 1) AS store_id
         FROM hooks_keys k JOIN people p ON p.id = k.person_id
        WHERE k.key_hash = ? AND k.revoked_at IS NULL AND p.state = 'active'`,
      sha256(key),
    );
    if (row === undefined || row.store_id === null) return null;
    const now = this.now();
    if (row.last_used_at === null || now - row.last_used_at >= HOOKS_KEY_TOUCH_MS) {
      this.db.run("UPDATE hooks_keys SET last_used_at = ? WHERE id = ?", now, row.id);
    }
    return { personId: row.person_id, storeId: row.store_id, keyId: row.id, ...(row.time_zone === null ? {} : { timeZone: row.time_zone }) };
  }
}
