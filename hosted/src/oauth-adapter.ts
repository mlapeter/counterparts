/**
 * oidc-provider's STORAGE, ON SQLITE, WITH EVERY BEARER VALUE HASHED
 * (OL2 step 4; design §4.5).
 *
 * oidc-provider hands its adapter an opaque token's VALUE as the row id, and
 * repeats it in the payload as `jti`. Stored as given, a copy of this file
 * would hold every live access token, refresh token and authorization code.
 * So:
 *
 *   - the row key is `sha256(id)`, and every lookup (`find`, `consume`,
 *     `destroy`) hashes the id it is handed;
 *   - for the BEARER models (access and refresh tokens, authorization codes),
 *     `jti` — which IS the token — is removed from the stored payload and put
 *     back from the id on `find`: only a caller who already holds the value
 *     can rebuild the row;
 *   - a Session's `uid` is stored hashed, and `findByUid` hashes. A Session
 *     keeps its `jti` in the payload (oidc-provider needs it back from
 *     `findByUid`); that session only carries an authorization flow, and the
 *     Allow page also requires our own web session, which is hashed in
 *     `accounts.sqlite`.
 *
 * Two kinds of row are not credentials and keep their ids readable, because
 * the account page has to list and disconnect them: `Grant` (an id that grants
 * nothing by itself — tokens are checked against it) and `Client` (a
 * `client_id` is public by definition). Grants also keep their account id in a
 * column, so "this person's connected AIs" is one indexed query.
 */
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { errors } from "oidc-provider";

import { openDb } from "../../src/core/store/db.js";
import type { Db } from "../../src/core/store/db.js";
import { SYNC_SCOPE } from "../../src/core/sync/wire.js";
import { STREAMED_WAL_PAGES } from "./wal.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS oidc (
  model TEXT NOT NULL,
  key TEXT NOT NULL,
  payload TEXT NOT NULL,
  grant_id TEXT,
  uid_hash TEXT,
  account_id TEXT,
  expires_at INTEGER,
  consumed_at INTEGER,
  PRIMARY KEY (model, key)
);
CREATE INDEX IF NOT EXISTS oidc_grant ON oidc(grant_id);
CREATE INDEX IF NOT EXISTS oidc_uid ON oidc(model, uid_hash);
CREATE INDEX IF NOT EXISTS oidc_account ON oidc(model, account_id);
CREATE TABLE IF NOT EXISTS grant_use (
  grant_id TEXT PRIMARY KEY,
  last_used_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS client_use (
  client_id TEXT PRIMARY KEY,
  first_grant_at INTEGER NOT NULL
);
`;

/** OL2b: a registered client that no one ever allowed is dropped this long after it registered (the old INTERFACE-GAPS item "unused DCR clients pile up"). */
export const UNUSED_CLIENT_DAYS = 30;

/** Rows whose ids are not bearer credentials (see the header). */
const READABLE = new Set(["Grant", "Client"]);

/** Rows whose id IS a bearer credential: its `jti` is never stored. */
const BEARER = new Set(["AccessToken", "RefreshToken", "AuthorizationCode", "RegistrationAccessToken", "InitialAccessToken", "ClientCredentials", "DeviceCode", "BackchannelAuthenticationRequest", "PreAuthorizedCode"]);

/**
 * A COMPUTER'S RENEWAL WHOSE ANSWER WAS LOST (2027-01-02). The server has spent the refresh token and the computer never got
 * the next one; asking again with the old one would end its sign-in (the library's rule, which stands for every AI). So
 * for a sign-in to sync, the old one is taken ONCE more, this long after it was spent, and only while the one it was
 * renewed to hasn't been used itself, for a call or a renewal: then the answer had arrived, and whoever comes with the old one
 * is somebody else. A week, since a laptop closed just then is rarely opened again in ten minutes (`hosted/CONTRACT.md` says
 * what a thief could do with it).
 * What the lost answer held is spent with it: should its holder turn up after all, two have the sign-in, and it ends.
 */
export const LATE_RENEWAL_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * TWO AT ONCE (Claude Code and Codex on one computer): whoever comes with a refresh token spent this lately is told to try
 * again, and nothing changes, neither for it nor for the one that was first. By then the other's answer is on that computer,
 * or it was lost and the old one is taken once more. Spending is one write (`consume`), so at most one of any number is first.
 */
export const JUST_RENEWED_MS = 30 * 1000;

/** A 503 the computer's side reads as "not now" (`src/adapters/sync/http-log.ts#renew`), never as the end of its sign-in. */
export class RenewingNow extends errors.OIDCProviderError {
  constructor() {
    super(503, "temporarily_unavailable");
    this.error_description = "this sign-in is being renewed just now; try again";
    this.expose = true;
  }
}

function hash(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export interface StoredPayload {
  [key: string]: unknown;
  jti?: string;
  uid?: string;
  grantId?: string;
  accountId?: string;
  consumed?: number;
}

/** The refresh tokens of the same sign-in that came after this one: the library counts its renewals, and keeps when it began. */
const RENEWED_FROM = "model = 'RefreshToken' AND grant_id = ? AND json_extract(payload, '$.iiat') = ? AND COALESCE(json_extract(payload, '$.rotations'), 0) > ?";
const renewedFrom = (payload: StoredPayload): [string, number, number] => [payload.grantId ?? "", Number(payload["iiat"] ?? 0), Number(payload["rotations"] ?? 0)];

/** One SQLite file for every model. `adapterFor(model)` is what oidc-provider's `adapter` option takes. */
export class OidcStore {
  readonly db: Db;
  private readonly now: () => number;

  constructor(path: string, now: () => number = () => Date.now()) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = openDb(path, { wal: true, walPages: STREAMED_WAL_PAGES });
    // A revoked grant's rows (account id, client id, token payloads) must not
    // stay in a free cell of this file: Litestream's every later snapshot copies
    // the whole page. node:sqlite's default is OFF (bun's is FAST).
    this.db.get("PRAGMA secure_delete = ON");
    this.db.exec(SCHEMA);
    // A database from before `client_use`: every client a grant names was allowed once.
    this.db.run("INSERT OR IGNORE INTO client_use (client_id, first_grant_at) SELECT json_extract(payload, '$.clientId'), ? FROM oidc WHERE model = 'Grant' AND json_extract(payload, '$.clientId') IS NOT NULL", now());
    // Codes and tokens minted before `expiresWithSession: false` (2026-12-01) carry
    // `expiresWithSession: true` in their payload; the library reads the token's own flag and
    // copies it forward on every refresh, so without this they'd stay bound to the 24 h login
    // session for good. Unbound here, at open: only rows still `true` match, so a second open
    // changes nothing. The count is logged; nothing else.
    this.db.run(
      "UPDATE oidc SET payload = json_set(payload, '$.expiresWithSession', json('false')) WHERE model IN ('AccessToken', 'RefreshToken', 'AuthorizationCode') AND json_extract(payload, '$.expiresWithSession') = 1",
    );
    this.unboundAtOpen = this.db.get<{ n: number }>("SELECT changes() AS n")?.n ?? 0;
    if (this.unboundAtOpen > 0) process.stderr.write(`[hosted] oauth: ${String(this.unboundAtOpen)} tokens unbound from the library's login session\n`);
    this.now = now;
  }

  /** How many codes and tokens the open just unbound from the library's login session (above). */
  readonly unboundAtOpen: number;

  close(): void {
    this.db.close();
  }

  keyOf(model: string, id: string): string {
    return READABLE.has(model) ? id : hash(id);
  }

  /** Expired rows go; called lazily. */
  sweep(): void {
    this.db.run("DELETE FROM oidc WHERE expires_at IS NOT NULL AND expires_at <= ?", this.now());
  }

  /** The live grants of one person: id, client id, issued-at (ms). `resources`: what it opens, by address. */
  grantsOf(accountId: string): { id: string; clientId: string; createdAt: number; resources: string[] }[] {
    const rows = this.db.all<{ key: string; payload: string }>(
      "SELECT key, payload FROM oidc WHERE model = 'Grant' AND account_id = ? AND (expires_at IS NULL OR expires_at > ?)",
      accountId,
      this.now(),
    );
    return rows.map((r) => {
      const p = JSON.parse(r.payload) as { clientId: string; iat?: number; resources?: Record<string, unknown> };
      return { id: r.key, clientId: p.clientId, createdAt: (p.iat ?? 0) * 1000, resources: Object.keys(p.resources ?? {}) };
    });
  }

  grantAccount(grantId: string): string | null {
    return this.db.get<{ account_id: string | null }>("SELECT account_id FROM oidc WHERE model = 'Grant' AND key = ?", grantId)?.account_id ?? null;
  }

  /** Delete a grant and everything issued under it (disconnect). */
  revokeGrant(grantId: string): void {
    this.db.transaction(() => {
      this.db.run("DELETE FROM oidc WHERE grant_id = ?", grantId);
      this.db.run("DELETE FROM oidc WHERE model = 'Grant' AND key = ?", grantId);
      this.db.run("DELETE FROM grant_use WHERE grant_id = ?", grantId);
    });
  }

  /**
   * DIR1 (12-20): a grant that holds no code or token row NOW (no row of any kind under it) and was never used at
   * /mcp. An Allow pressed twice (a refresh, a resubmit) or a page after Allow closed before its button leaves one;
   * the next Allow for the same app removes it (`oauth.ts`). A grant whose code or tokens expired unused (and were
   * swept) reads the same and is removed too, which is harmless: it never reached the person's memory, and the
   * connect being made replaces it.
   */
  neverIssued(grantId: string): boolean {
    return this.db.get("SELECT 1 AS one FROM oidc WHERE grant_id = ? LIMIT 1", grantId) === undefined && this.lastUsed(grantId) === null;
  }

  /**
   * The name an app gave itself when it registered, taken out of its record: a computer's, once the person's own memory
   * keeps it (`sync-door.ts`). Left alone where another account has signed in with the same app.
   */
  forgetClientName(grantId: string): void {
    this.db.transaction(() => {
      const g = this.db.get<{ account_id: string | null; client: string | null }>("SELECT account_id, json_extract(payload, '$.clientId') AS client FROM oidc WHERE model = 'Grant' AND key = ?", grantId);
      if (g === undefined || g.client === null) return;
      if (this.db.get("SELECT 1 AS one FROM oidc WHERE model = 'Grant' AND json_extract(payload, '$.clientId') = ? AND account_id IS NOT ?", g.client, g.account_id) !== undefined) return;
      this.db.run("UPDATE oidc SET payload = json_remove(payload, '$.client_name') WHERE model = 'Client' AND key = ?", g.client);
    });
  }

  /** Every grant of one person (account delete, suspension). */
  revokeAccount(accountId: string): void {
    for (const g of this.grantsOf(accountId)) this.revokeGrant(g.id);
    // And the library's own login sessions of this person (R6). One left naming
    // an account `findAccount` no longer finds (a pending delete) made the
    // library's consent check throw at the next authorize (a 500); without it,
    // that browser is asked to sign in, and our login shows the pending page.
    this.db.run("DELETE FROM oidc WHERE model = 'Session' AND json_extract(payload, '$.accountId') = ?", accountId);
  }

  /** Readiness: the database answers. Throws when it doesn't. */
  ping(): void {
    this.db.get("SELECT 1 AS one");
  }

  /**
   * THE DCR SWEEP (OL2b). Registration is open, and Claude registers a client
   * per fresh connection, so `Client` rows pile up. Dropped: a REGISTERED
   * client (not an https client id: a CIMD document is the client's own, and
   * the library caches it) that registered more than `maxAgeMs` ago and was
   * NEVER allowed by anyone (`client_use`, written at its first grant). With
   * it go its registration tokens. A client someone allowed once is kept, even
   * after a disconnect. Returns how many went.
   */
  sweepClients(maxAgeMs: number = UNUSED_CLIENT_DAYS * 24 * 60 * 60 * 1000): number {
    const cutoffSeconds = Math.floor((this.now() - maxAgeMs) / 1000);
    const due = this.db
      .all<{ key: string; payload: string }>("SELECT key, payload FROM oidc WHERE model = 'Client' AND key NOT LIKE 'https://%'")
      .filter((r) => {
        const issued = (JSON.parse(r.payload) as { client_id_issued_at?: number }).client_id_issued_at;
        return typeof issued === "number" && issued < cutoffSeconds;
      })
      .map((r) => r.key)
      .filter((id) => this.db.get("SELECT 1 AS one FROM client_use WHERE client_id = ?", id) === undefined)
      // Belt and braces for a database older than `client_use`: anything still issued to the client keeps it.
      .filter((id) => this.db.get("SELECT 1 AS one FROM oidc WHERE model IN ('Grant', 'RefreshToken', 'AccessToken') AND json_extract(payload, '$.clientId') = ?", id) === undefined);
    for (const id of due) {
      this.db.transaction(() => {
        this.db.run("DELETE FROM oidc WHERE model = 'RegistrationAccessToken' AND json_extract(payload, '$.clientId') = ?", id);
        this.db.run("DELETE FROM oidc WHERE model = 'Client' AND key = ?", id);
      });
    }
    return due.length;
  }

  touchGrant(grantId: string, minGapMs = 10 * 60 * 1000): void {
    const at = this.now();
    const prev = this.db.get<{ last_used_at: number }>("SELECT last_used_at FROM grant_use WHERE grant_id = ?", grantId)?.last_used_at;
    if (prev !== undefined && at - prev < minGapMs) return;
    this.db.run("INSERT INTO grant_use (grant_id, last_used_at) VALUES (?, ?) ON CONFLICT(grant_id) DO UPDATE SET last_used_at = excluded.last_used_at", grantId, at);
  }

  /**
   * Can anything still use this grant without connecting again (OB1, the account
   * page)? True while it holds an unexpired access token, or an unexpired refresh
   * token not yet spent by rotation. Read from the rows this file already keeps.
   */
  grantActive(grantId: string): boolean {
    return (
      this.db.get(
        "SELECT 1 AS one FROM oidc WHERE grant_id = ? AND (expires_at IS NULL OR expires_at > ?) AND (model = 'AccessToken' OR (model = 'RefreshToken' AND consumed_at IS NULL)) LIMIT 1",
        grantId,
        this.now(),
      ) !== undefined
    );
  }

  /** A sync token was used: the answer that brought it arrived, so the refresh token it was renewed with is never taken again. One write at most for each renewal. */
  answerArrived(token: string): void {
    const spent = this.db.get<{ key: string }>(
      `SELECT r.key FROM oidc a JOIN oidc r ON r.model = 'RefreshToken' AND r.key = json_extract(a.payload, '$.renewedWith')
        WHERE a.model = 'AccessToken' AND a.key = ? AND json_extract(r.payload, '$.answered') IS NULL`,
      this.keyOf("AccessToken", token),
    )?.key;
    if (spent !== undefined) this.db.run("UPDATE oidc SET payload = json_set(payload, '$.answered', json('true')) WHERE model = 'RefreshToken' AND key = ?", spent);
  }

  lastUsed(grantId: string): number | null {
    return this.db.get<{ last_used_at: number }>("SELECT last_used_at FROM grant_use WHERE grant_id = ?", grantId)?.last_used_at ?? null;
  }

  adapterFor(model: string): OidcAdapter {
    return new OidcAdapter(this, model);
  }
}

export class OidcAdapter {
  private readonly store: OidcStore;
  private readonly model: string;

  constructor(store: OidcStore, model: string) {
    this.store = store;
    this.model = model;
  }

  async upsert(id: string, payload: StoredPayload, expiresIn?: number): Promise<void> {
    const rest: StoredPayload = { ...payload };
    if (BEARER.has(this.model)) delete rest.jti;
    const expiresAt = typeof expiresIn === "number" ? Date.now() + expiresIn * 1000 : null;
    const put = (): void => this.store.db.run(
      `INSERT INTO oidc (model, key, payload, grant_id, uid_hash, account_id, expires_at, consumed_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(model, key) DO UPDATE SET payload = excluded.payload, grant_id = excluded.grant_id, uid_hash = excluded.uid_hash,
         account_id = excluded.account_id, expires_at = excluded.expires_at`,
      this.model,
      this.store.keyOf(this.model, id),
      JSON.stringify(rest),
      typeof payload.grantId === "string" ? payload.grantId : null,
      typeof payload.uid === "string" ? hash(payload.uid) : null,
      this.model === "Grant" && typeof payload.accountId === "string" ? payload.accountId : null,
      expiresAt,
    );
    if ((this.model === "AccessToken" || this.model === "RefreshToken") && payload["scope"] === SYNC_SCOPE) {
      // Disconnected on the account page while it was being renewed: nothing of that sign-in is made any more.
      this.store.db.transaction(() => {
        if (this.store.db.get("SELECT 1 AS one FROM oidc WHERE model = 'Grant' AND key = ?", payload.grantId ?? "") === undefined) throw new errors.InvalidGrant("grant not found");
        if (this.model === "AccessToken") {
          // Spent just before, by the renewal this one is the answer to. None: it came with the sign-in itself.
          const spent = this.store.db.get<{ key: string }>("SELECT key FROM oidc WHERE model = 'RefreshToken' AND grant_id = ? AND consumed_at IS NOT NULL ORDER BY consumed_at DESC, COALESCE(json_extract(payload, '$.rotations'), 0) DESC LIMIT 1", payload.grantId ?? "");
          if (spent !== undefined) rest["renewedWith"] = spent.key;
        }
        put();
      });
    } else put();
    if (this.model === "Grant" && typeof payload.clientId === "string") {
      this.store.db.run("INSERT OR IGNORE INTO client_use (client_id, first_grant_at) VALUES (?, ?)", payload.clientId, Date.now());
    }
    if (Math.random() < 0.02) this.store.sweep();
  }

  private row(where: string, ...params: string[]): { key: string; payload: string; consumed_at: number | null; expires_at: number | null } | undefined {
    return this.store.db.get(`SELECT key, payload, consumed_at, expires_at FROM oidc WHERE model = ? AND ${where}`, this.model, ...params);
  }

  private build(row: { payload: string; consumed_at: number | null; expires_at: number | null } | undefined, id: string | null): StoredPayload | undefined {
    if (row === undefined) return undefined;
    if (row.expires_at !== null && row.expires_at <= Date.now()) return undefined;
    const payload = JSON.parse(row.payload) as StoredPayload;
    if (id !== null && BEARER.has(this.model)) payload.jti = id;
    if (row.consumed_at !== null && !this.mayComeAgain(payload, row.consumed_at)) payload.consumed = row.consumed_at;
    return payload;
  }

  /** A spent refresh token that doesn't end its sign-in: spent just now (`consume` then says so), or taken once more (`LATE_RENEWAL_MS`). */
  private mayComeAgain(payload: StoredPayload, consumedAt: number): boolean {
    if (this.model !== "RefreshToken" || payload["scope"] !== SYNC_SCOPE) return false;
    if (Date.now() - consumedAt * 1000 < JUST_RENEWED_MS) return true;
    if (payload["late"] === true || payload["answered"] === true) return false;
    if (Date.now() - consumedAt * 1000 > LATE_RENEWAL_MS) return false;
    return this.store.db.get(`SELECT 1 AS one FROM oidc WHERE ${RENEWED_FROM} AND consumed_at IS NOT NULL LIMIT 1`, ...renewedFrom(payload)) === undefined;
  }

  async find(id: string): Promise<StoredPayload | undefined> {
    return this.build(this.row("key = ?", this.store.keyOf(this.model, id)), id);
  }

  async findByUid(uid: string): Promise<StoredPayload | undefined> {
    const row = this.store.db.get<{ key: string; payload: string; consumed_at: number | null; expires_at: number | null }>(
      "SELECT key, payload, consumed_at, expires_at FROM oidc WHERE model = ? AND uid_hash = ?",
      this.model,
      hash(uid),
    );
    // A session's id is not recoverable from its hash; oidc-provider reads it from the payload's own fields.
    return this.build(row, null);
  }

  async findByUserCode(): Promise<undefined> {
    return undefined; // the device flow is not enabled
  }

  async consume(id: string): Promise<void> {
    const [at, key] = [Math.floor(Date.now() / 1000), this.store.keyOf(this.model, id)];
    this.store.db.transaction(() => {
      const row = this.row("key = ?", key);
      const payload = row === undefined ? {} : (JSON.parse(row.payload) as StoredPayload);
      if (this.model === "RefreshToken" && row !== undefined && payload["scope"] === SYNC_SCOPE && row.consumed_at !== null) {
        // Asked here, not only when it was looked up: others may have been first since.
        if (Date.now() - row.consumed_at * 1000 < JUST_RENEWED_MS) throw new RenewingNow();
        if (!this.mayComeAgain(payload, row.consumed_at)) throw new errors.InvalidGrant("refresh token already used");
        // Taken once more. Not a second time; and what the lost answer held is spent, for good.
        this.store.db.run("UPDATE oidc SET payload = json_set(payload, '$.late', json('true')) WHERE model = ? AND key = ?", this.model, key);
        this.store.db.run(`UPDATE oidc SET consumed_at = ?, payload = json_set(payload, '$.late', json('true')) WHERE ${RENEWED_FROM}`, at, ...renewedFrom(payload));
        this.store.db.run("DELETE FROM oidc WHERE model = 'AccessToken' AND grant_id = ?", payload.grantId ?? "");
      }
      this.store.db.run("UPDATE oidc SET consumed_at = ? WHERE model = ? AND key = ?", at, this.model, key);
    });
  }

  async destroy(id: string): Promise<void> {
    this.store.db.run("DELETE FROM oidc WHERE model = ? AND key = ?", this.model, this.store.keyOf(this.model, id));
  }

  async revokeByGrantId(grantId: string): Promise<void> {
    this.store.db.run("DELETE FROM oidc WHERE model = ? AND grant_id = ?", this.model, grantId);
  }
}
