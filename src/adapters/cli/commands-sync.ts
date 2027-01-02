/**
 * `counterparts sync` (2027-01-01): the person's switch for keeping one memory
 * on all their computers, and how it is doing.
 *
 * - no flag: on or off, and anything that isn't simply fine. No network.
 * - `--on`: sign in through a browser and turn it on, then bring the two together;
 * - `--off`: stop, and forget the sign-in here. The memory stays whole;
 * - `--now`: a round now instead of after the next turn.
 */
import { randomBytes, randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { DATABASE_FILE, DEFAULT_STORE_SUBDIR, defaultSnapshotsDir, storeExists } from "../../core/store/index.js";
import { localDate, readableDate } from "../../core/time.js";
import { settleDeletes } from "../../core/sync/deletes.js";
import { copyFirst } from "../../core/sync/merge/first.js";
import { madeHereWords } from "../../core/sync/merge/rows.js";
import { STATE } from "../../core/sync/tables.js";
import { SYNC_LEVEL } from "../../core/sync/types.js";
import { CONFIG_FLAG, defaultConfigPath } from "../config-path.js";
import type { ConfigChoice } from "../config-path.js";
import { installRoute } from "../plugin.js";
import type { InstallRoute } from "../plugin.js";
import { fenceStore } from "../scopes.js";
import { INSTALL_SYNCS, SYNC_SERVER, accountLog, computerName, realFetch, tieOf } from "../sync/account.js";
import { hereNow, isHere, noteHere, readHere, signedInHere } from "../sync/here.js";
import { HttpLog, SyncStopped } from "../sync/http-log.js";
import { ROUND, clearSync, syncRound, turnOn } from "../sync/round.js";
import { endUnanswered, isUsed, signIn, signOut } from "../sync/sign-in.js";
import { forgetSignIn, forgetUnanswered, readSignIn, readUnanswered, serverOrigin, signInOf, sweepLeftovers, writeSignIn, writeUnanswered } from "../sync/sign-in-file.js";
import { WAY_BACK, noteWayBack, wayBacks } from "../sync/way-back.js";
import { LEAVE, NO_SYNC_HERE, STILL_LISTED, inTheirWords, stopped, syncLine, syncNotes, syncState } from "../sync/state.js";
import { cantKeep } from "../sync/this-computer.js";
import { wentBackDone, wentBackWords } from "../sync/went-back.js";
import { q } from "./commands-import.js";
import { openInBrowser } from "./commands-dashboard.js";
import { sweepHeldRemovals } from "./removal.js";
import { EXIT, hostConfigFor, openCounterpart, resolveDir, snapshotsDirBeside } from "./commands-shared.js";
import { snapshot, snapshotName } from "./snapshot.js";
import type { Store } from "../../core/store/index.js";
import type { FetchLike } from "../sync/http-log.js";
import type { RoundReport } from "../sync/round.js";
import type { WayBack } from "../sync/way-back.js";
import type { SignInFailed } from "../sync/sign-in.js";
import type { Account, Kept, SignIn, Unanswered } from "../sync/sign-in-file.js";
import type { Io, Parsed, RunOptions } from "./commands-shared.js";

export const SYNC_FLAG_HELP: Record<string, string> = {
  on: "sign in through your browser and keep this memory the same on your computers and online",
  off: "stop syncing and sign this computer out; the memory here stays whole",
  now: "sync now, instead of after the next turn",
  "leave-account": "let this memory go from the account it syncs with, so it can go into another; says what that means and asks first",
  yes: "with the code `--on` printed: that is my account, go on",
  no: "with the code `--on` printed: that isn't my account, sign this computer out again",
  port: "with --on: the port the browser comes back to, for a computer with no browser of its own",
  server: "with --on: another server than Counterparts Online, by its https address; it asks you before anything goes there",
};

/** The network and the browser, as a seam: a test brings its own. */
export interface SyncSeam {
  readonly fetch?: FetchLike;
  readonly open?: (url: string) => void;
  /** How long the browser has. */
  readonly waitMs?: number;
  /** As an install that syncs, or one that doesn't (`INSTALL_SYNCS`). */
  readonly syncs?: boolean;
}

const SIGN_IN_FAILED: Readonly<Record<SignInFailed, string>> = {
  offline: "the server couldn't be reached. Check the network and run this again",
  "no-sync": "that server has no sync",
  denied: "you said no in the browser",
  "timed-out": "nobody finished signing in within 10 minutes. Run this again",
  refused: "the server didn't accept the sign-in. Run this again",
  "port-taken": "another program is using that port. Name another with --port",
};

/**
 * Which memory: `--dir` names one; without it the one the hooks and the memory
 * tools open, by the configuration's `dataDir` (as `doctor` and `rollback`).
 */
export async function syncEntry(parsed: Parsed, io: Io, env: Record<string, string | undefined>, opts: RunOptions, named: ConfigChoice | undefined, observer: boolean): Promise<number> {
  const asked = parsed.flags["dir"];
  if (typeof asked === "string") return await syncCommand(resolve(asked), io, parsed, observer, true, env, opts.sync);
  const configPath = named === undefined ? defaultConfigPath(opts.home ?? homedir()) : resolve(named.path);
  if (!existsSync(configPath)) return await syncCommand(resolveDir(env), io, parsed, observer, false, env, opts.sync);
  const host = hostConfigFor(configPath);
  if (host.reason === "unreadable") {
    io.err(`refused: ${configPath} is there and can't be understood, so which memory is meant can't be told. --dir <path> names one.`);
    return EXIT.refused;
  }
  const dir = host.config.dataDir ?? join(dirname(configPath), DEFAULT_STORE_SUBDIR);
  return await syncCommand(dir, io, parsed, observer || host.config.observer === true, false, env, opts.sync, { path: configPath, snapshots: host.config.snapshots?.dir, named: named !== undefined && named.source !== "default" });
}

interface Beside {
  readonly path: string;
  readonly snapshots: string | undefined;
  /** Another than the usual one. */
  readonly named: boolean;
}

/** To whom it speaks, and the flag that names this memory in a command, where one is needed. */
interface Telling extends Io {
  readonly which: string;
  readonly route: InstallRoute;
}

export async function syncCommand(dir: string, terminal: Io, parsed: Parsed, observer: boolean, namedDir: boolean, env: Record<string, string | undefined>, seam: SyncSeam = {}, config?: Beside): Promise<number> {
  const route = installRoute(env);
  const which = namedDir ? ` --dir ${q(dir)}` : config?.named === true ? ` ${CONFIG_FLAG} ${q(config.path)}` : "";
  const io: Telling = { ...terminal, which, route, out: (l) => terminal.out(inTheirWords(l, route)), err: (l) => terminal.err(inTheirWords(l, route)) };
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const { on, off, now, yes, no } = parsed.flags;
  const leave = parsed.flags["leave-account"];
  const asked = [on, off, now, yes, no, leave].filter((x) => x === true).length;
  if (asked > 1) {
    io.err("refused: --on, --off, --now, --yes, --no and --leave-account are different things to do. Pass one.");
    return EXIT.usage;
  }
  if (asked === 1 && observer) {
    io.err("refused: this console is an observer; it reads and changes nothing. Nothing was changed.");
    return EXIT.refused;
  }
  // Turning it off works in every install.
  const sends = seam.syncs ?? INSTALL_SYNCS;
  if (!sends && (on === true || now === true || yes === true)) {
    io.err(NO_SYNC_HERE);
    return EXIT.refused;
  }
  const fetch: FetchLike = !sends ? () => Promise.reject(new Error("this install sends nothing")) : (seam.fetch ?? realFetch);
  const counterpart = openCounterpart(dir, asked === 0);
  const store = counterpart.store;
  // The folder settings sit beside the configuration, which need not be beside the store.
  if (config !== undefined) fenceStore(store, config.path);
  try {
    if (yes === true || no === true) return await answer(store, io, parsed.positional, yes === true, fetch, config);
    // One that waited too long ends with any of these; a new answer about sync ends one that still waits.
    if (!observer) await endUnanswered(store, fetch, store.now(), { all: on === true || off === true || leave === true });
    if (on === true) return await turnSyncOn(store, io, parsed, fetch, seam.open ?? ((url) => openInBrowser(url, env)), route, seam.waitMs, config);
    if (off === true) return await turnSyncOff(store, io, fetch);
    if (leave === true) return await leaveAccount(store, io, fetch);
    if (now === true) {
      if (!syncState(store).on) {
        io.err("Sync is off, so there is nothing to do. `counterparts sync --on` turns it on.");
        return EXIT.refused;
      }
      const r = await round(store, io, fetch);
      tell(store, io);
      return r.stopped === null ? EXIT.ok : EXIT.failed;
    }
    tell(store, io, sends);
    if (sends && !syncState(store).on) io.out("  `counterparts sync --on` keeps it the same on all your computers. Its text is then also kept in your online account.");
    const u = readUnanswered(store.dir);
    if (sends && u !== null && store.now() < u.until && !isUsed(store, u)) for (const line of ask(store, u)) io.out(`  ${line}`);
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

/** The copy from before sync, its day, how to go back to it and what that costs. Said when sync is turned on, and by `sync` until it goes. */
const howBack = (w: WayBack, on: boolean, { which, route }: Telling): readonly string[] => [
  `You can go back to how this memory was before sync, until ${readableDate(w.until)}, when that copy is removed. ${on ? "Run `counterparts sync --now` first, so that everything done here has reached your account. Then close" : "Close"} every other app that uses this memory and run, in a terminal${route === "plugin" ? " (it needs `npm install -g counterparts`)" : ""}:`,
  `  counterparts import ${q(join(w.where, DATABASE_FILE))}${which}`,
  "On this computer that loses what was saved since, and brings back what was deleted since. Sync is off then. If you turn it on again, everything comes back as it is in your account, and what was deleted there is deleted here too.",
];

function tell(store: Store, io: Telling, syncs = true): void {
  const s = syncState(store);
  io.out(syncLine(s, store));
  for (const line of syncNotes(s, store, syncs, "npm")) io.out(`  ${line}`);
  // On its day it is as good as gone.
  for (const w of wayBacks(store)) if (existsSync(w.where) && localDate(store.now(), store.zone()) < w.until) for (const line of howBack(w, s.on, io)) io.out(`  ${line}`);
}

async function round(store: Store, io: Io, fetch: FetchLike): Promise<RoundReport> {
  let said = 0;
  const r = await syncRound(store, () => accountLog(store, fetch), {
    between: () => void sweepHeldRemovals(store),
    onProgress: ({ read, sent }) => {
      if (read + sent - said < 2_000) return;
      said = read + sent;
      io.out(`  … ${String(read)} received, ${String(sent)} sent`);
    },
  });
  if (r.stopped === "busy") io.out("  Another sync is running on this computer just now; it will finish by itself.");
  return r;
}

async function turnSyncOn(store: Store, io: Telling, parsed: Parsed, fetch: FetchLike, open: (url: string) => void, route: InstallRoute, waitMs?: number, config?: Beside): Promise<number> {
  const before = syncState(store);
  if (before.on && before.signedIn) {
    io.out("Sync is already on here. Syncing now.");
    const r = await round(store, io, fetch);
    // Signed out from the account page, or too long away: go on, and sign in again.
    if (r.stopped === null || !["token", "signed-out", "other-account"].includes(r.stopped)) {
      tell(store, io);
      return r.stopped === null || r.stopped === "busy" ? EXIT.ok : EXIT.failed;
    }
    io.out(`Sign in again: ${stopped(r.stopped).words}.`);
  }
  if (before.moved) io.out(`Sign in again: ${stopped("moved").words}.`);
  // Before anybody signs in for nothing.
  if (store.syncRead((t) => tieOf(t).is) === "unknown") {
    io.err(NOT_TOLD);
    return EXIT.refused;
  }
  const cant = cantKeep(store.dir);
  if (cant !== null) {
    io.err(cant);
    return EXIT.refused;
  }
  const origin = serverOrigin(typeof parsed.flags["server"] === "string" ? parsed.flags["server"] : (before.server ?? SYNC_SERVER));
  const port = parsed.flags["port"] === undefined ? undefined : Number(parsed.flags["port"]);
  if (origin === null || (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65_536))) {
    io.err(origin === null ? "refused: --server takes an https address." : "refused: --port takes a number from 1 to 65535.");
    return EXIT.usage;
  }
  // It decides where the whole memory goes: any address but ours is said, and a person says yes to it here.
  if (origin !== SYNC_SERVER) {
    io.out(`This would send the whole text of this memory to ${origin}, which is not Counterparts Online (${SYNC_SERVER}).`);
    if (io.prompt === undefined) {
      io.err("Not turned on: a person has to agree to that address, in a terminal. Nothing was changed.");
      return EXIT.refused;
    }
    if ((await io.prompt(`Type ${new URL(origin).host} to go ahead: `)).trim() !== new URL(origin).host) {
      io.err("Not turned on: that wasn't the address. Nothing was changed.");
      return EXIT.refused;
    }
  }
  io.out("Keeping this memory the same on all your computers:");
  io.out("  What you save, correct or delete here happens on the others, and the other way round.");
  io.out("  The text of your memories is then also kept in your online account. Turning it off leaves the memory here whole.");
  io.out(`  This computer shows there as "${computerName()}". You can change that name on your account page; it lasts until this computer signs in again.`);
  const signed = await signIn({
    origin,
    name: computerName(),
    fetch,
    ...(port === undefined ? {} : { port }),
    ...(waitMs === undefined ? {} : { waitMs }),
    show: (url, short) => {
      io.out("");
      io.out("Sign in, and choose Allow, in the browser page that just opened. If none did, open this on this computer:");
      io.out(url);
      if (route === "npm") io.out("(No browser here? Run this again with --port 8976 after connecting with: ssh -L 8976:127.0.0.1:8976 <this computer>, then open the address on the computer you are sitting at.)");
      open(short);
    },
  });
  if (!signed.ok) {
    io.err(`Not turned on: ${SIGN_IN_FAILED[signed.why]}. Nothing was changed.`);
    return signed.why === "denied" ? EXIT.refused : EXIT.failed;
  }
  return await whose(store, io, signed, fetch, config);
}

/** How long a sign-in waits for its answer where there is no terminal to ask in. */
const ANSWER_WAIT_MS = 30 * 60_000;
const newCode = (): string => String(randomInt(1_000, 10_000));
const NOT_MINE = "Not turned on. This computer is signed out again, and nothing was sent or changed.";

/** One that was in that account before has most of it there, and so has the one an older copy took the place of. */
function joining(store: Store, account: Account): string {
  const back = wentBackWords(store, account.id);
  const again = back !== null || store.syncRead(tieOf)?.is === "tied";
  return `You signed in as ${account.email}. This computer will sync with that account's memory: what is saved here goes there, and what is saved there comes here. ${back === null ? "" : `${back} `}What was saved in folders you turned off or set to read only stays here. ${again ? "Nothing new has been sent yet." : "Nothing has been sent yet."}`;
}
const ask = (store: Store, u: Unanswered): readonly [string, string] => [
  joining(store, u.account),
  `If that is your account, run \`counterparts sync --yes ${u.code}\`. If it isn't, run \`counterparts sync --no ${u.code}\`, which signs this computer out. This waits 30 minutes.`,
];

/**
 * WHOSE ACCOUNT IS IT, asked at every sign-in before anything is sent, copied
 * or changed: a browser can be signed in as somebody else. In a terminal the
 * person types yes; with none, the sign-in waits with a code, and only an
 * answer with that code goes on with it.
 */
async function whose(store: Store, io: Telling, signed: { readonly signIn: SignIn; readonly account: Account | null }, fetch: FetchLike, config?: Beside): Promise<number> {
  const { signIn: s, account } = signed;
  const no = async (why: string, code: number): Promise<number> => {
    await signOut(s, fetch);
    io.err(why);
    return code;
  };
  if (account === null) return await no("Not turned on: the server didn't say whose account that is, so you can't be asked. Nothing was sent or changed.", EXIT.failed);
  const wrong = notFor(store.syncRead(tieOf), account);
  if (wrong !== null) return await no(wrong, EXIT.refused);
  io.out("");
  io.out(joining(store, account));
  if (io.prompt !== undefined) {
    if ((await io.prompt("Is that your account? Type yes to go on: ")).trim().toLowerCase() !== "yes") return await no(NOT_MINE, EXIT.refused);
    return await goOn(store, io, s, account, fetch, config);
  }
  const code = newCode();
  const u = { signIn: s, account, code, until: store.now() + ANSWER_WAIT_MS };
  writeUnanswered(store.dir, u);
  io.out(ask(store, u)[1]);
  return EXIT.ok;
}

/** `--yes <code>` and `--no <code>`: only to the sign-in that waits, and only with the code it was shown with. */
async function answer(store: Store, io: Telling, said: readonly string[], yes: boolean, fetch: FetchLike, config?: Beside): Promise<number> {
  const asked = readUnanswered(store.dir);
  const used = asked !== null && isUsed(store, asked);
  await endUnanswered(store, fetch, store.now());
  if (used) {
    io.out(`Sync is on already, with ${asked.account.email}, so nothing waits for an answer. Nothing was changed. \`counterparts sync --off\` turns it off.`);
    return yes ? EXIT.ok : EXIT.refused;
  }
  const u = readUnanswered(store.dir);
  if (u === null) {
    io.err("refused: no sign-in is waiting for an answer, or it waited too long. Nothing was changed. `counterparts sync --on` starts one.");
    return EXIT.refused;
  }
  if (said.length !== 1 || said[0] !== u.code) {
    io.err("refused: that isn't the code printed with the question. Nothing was changed.");
    return EXIT.refused;
  }
  // Another server is agreed to in a terminal, where nothing waits: a file that names one was not written here.
  if (u.signIn.origin !== SYNC_SERVER) {
    io.err("refused: the sign-in that waits is not for Counterparts Online. Nothing was sent or changed. `counterparts sync --on` starts one.");
    return EXIT.refused;
  }
  if (yes) return await goOn(store, io, u.signIn, u.account, fetch, config);
  forgetUnanswered(store.dir);
  await signOut(u.signIn, fetch);
  io.out(NOT_MINE);
  return EXIT.ok;
}

/** Not this account's store: found again in the step that would have tied it. The message is for the person. */
class NotTheirs extends Error {}
const NOT_TOLD = `Not turned on. This memory has synced before, and its note of which account with is gone or can't be read. Going on could put it into somebody else's account. Nothing was sent or changed. ${LEAVE}.`;
/** Why this store can't go into that account. Null: it can. */
function notFor(tie: ReturnType<typeof tieOf> | null, account: Account): string | null {
  if (tie?.is === "unknown") return NOT_TOLD;
  return tie?.is === "tied" && tie.account.id !== account.id ? otherAccount(tie.account, account) : null;
}
/** A reminder for whose it is. The other one may be another person's, so never the whole of it, and it is not what anybody chooses by. */
const masked = (email: string): string => email.replace(/^(.)[^@]*/su, "$1…");
function otherAccount(before: Account, account: Account): string {
  // Signing in with that address again only leads back here.
  if (before.email.toLowerCase() === account.email.toLowerCase())
    return `Not turned on. This memory synced before with an older account that had the same address, ${account.email}. That one isn't the account you signed in to, as when an account is deleted and made again. Nothing was sent or changed. If both are yours, this memory can start again in the new one. ${LEAVE}.`;
  return `Not turned on. This memory was first used with another account, and going on would put it into ${account.email}'s. Sign in with the account this memory was first used with (${masked(before.email)}): sign out of ${account.email} in your browser first, then run \`counterparts sync --on\`. Nothing was sent or changed. (If that account is gone for good: \`counterparts sync --help\`.)`;
}

/**
 * The person said it is theirs. Until the one step that ties this store to that
 * account, turns sync on and keeps the sign-in, sync is as it was: whatever
 * stops this, the sign-in is ended, here or by the worker once its time is over
 * (`endUnanswered`). That step asks again whether another account was there
 * before, since a yes can be a late one.
 */
async function goOn(store: Store, io: Telling, signIn: SignIn, account: Account, fetch: FetchLike, config?: Beside): Promise<number> {
  const cant = cantKeep(store.dir);
  if (cant !== null) {
    forgetUnanswered(store.dir);
    await signOut(signIn, fetch);
    io.err(cant);
    return EXIT.refused;
  }
  sweepLeftovers(store.dir);
  let now = signIn;
  const keep = (): void => writeUnanswered(store.dir, { signIn: now, account, code: newCode(), until: store.now() + ANSWER_WAIT_MS });
  keep();
  const settled = (): void => {
    if (readUnanswered(store.dir)?.signIn.client === now.client) forgetUnanswered(store.dir);
  };
  const no = async (why: string, code: number): Promise<number> => {
    settled();
    await signOut(now, fetch);
    io.err(why);
    return code;
  };
  const wrong = notFor(store.syncRead(tieOf), account);
  if (wrong !== null) return await no(wrong, EXIT.refused);
  // This memory as it was, before the other reaches it: no copy, no sync.
  const folder = config?.snapshots ?? snapshotsDirBeside(store.dir) ?? defaultSnapshotsDir(store.dir);
  const copy = copyFirst(store, () => {
    const target = join(folder ?? `${store.dir}-snapshots`, snapshotName(store.now()));
    return snapshot(store, target).ok ? target : null;
  }, (where) => existsSync(where) && wayBacks(store).some((w) => w.where === where));
  if (copy.is === "failed") return await no("Not turned on: a copy of this memory is made first, and it couldn't be. Check that the disk has room, and run this again. Nothing was changed.", EXIT.failed);
  if (copy.is === "made") noteWayBack(store, copy);
  const kept: Kept = { read: () => now, write: (s) => ((now = s), keep(), s), forget: () => null };
  let stays: string | null;
  try {
    const { log, computer } = await register(store, { kept, account, fetch });
    stays = madeHereWords(turnOn(store, log, {
      first: (t) => {
        const wrong = notFor(tieOf(t), account);
        if (wrong !== null) throw new NotTheirs(wrong);
        // A copy of a store that syncs: as if sync had been off here, and with an id of its own.
        if (t.computer() !== computer) t.turnOff();
        noteHere(t, store.dir);
        t.set(ROUND.ACCOUNT, JSON.stringify(account));
        t.set(STATE.COMPUTER, computer);
        t.set(ROUND.COMPUTER_NEXT, null);
        wentBackDone(t);
      },
      last: () => writeSignIn(store.dir, now),
    }));
  } catch (err) {
    // Written, and then the step itself didn't hold.
    if (readSignIn(store.dir)?.client === now.client) forgetSignIn(store.dir);
    if (err instanceof NotTheirs) return await no(err.message, EXIT.refused);
    const cant = err instanceof SyncStopped ? null : cantKeep(store.dir);
    if (cant !== null) return await no(cant, EXIT.refused);
    const why = stopped(err instanceof SyncStopped ? err.code : "unreadable");
    return await no(`Not turned on: ${why.words}.${why.fix === null ? " Try again in a few minutes." : ` ${why.fix}.`}`, EXIT.failed);
  }
  settled();
  io.out("");
  io.out("Bringing this memory and your online one together. This can take a few minutes the first time; if you stop it, it goes on by itself in the background.");
  const r = await round(store, io, fetch);
  tell(store, io);
  if (stays !== null) io.out(`  ${stays}`);
  return r.stopped === null || r.stopped === "busy" ? EXIT.ok : EXIT.failed;
}

/**
 * Make this computer known to the account, before sync is on here. It keeps the
 * id it goes by for the next try. A store that carries the id of the online
 * memory it was copied from gets one of its own, and so does one copied or
 * moved from another folder (`here.ts`): two that go by one id are one computer
 * to the account.
 */
async function register(store: Store, o: { readonly kept: Kept; readonly account: Account; readonly fetch: FetchLike }): Promise<{ readonly log: string; readonly computer: string }> {
  const fresh = (): string => `cmp_${randomBytes(9).toString("hex")}`;
  const ask = async (computer: string): Promise<{ readonly log: string; readonly computer: string }> => {
    store.syncStep((t) => t.set(ROUND.COMPUTER_NEXT, JSON.stringify({ computer, here: hereNow(store.dir) })));
    const { log } = await new HttpLog({ kept: o.kept, computer, level: SYNC_LEVEL, account: o.account.id, fetch: o.fetch }).register();
    return { log, computer };
  };
  const mine = store.syncRead((t) => {
    try {
      const next = JSON.parse(t.get(ROUND.COMPUTER_NEXT) ?? "null") as { computer?: unknown; here?: unknown } | null;
      if (typeof next?.computer === "string" && isHere(store.dir, readHere(next.here))) return next.computer;
    } catch {
      // none kept
    }
    return t.log() === null || signedInHere(store) ? t.computer() : null;
  });
  try {
    return await ask(mine ?? fresh());
  } catch (err) {
    if (!(err instanceof SyncStopped) || err.code !== "account-id") throw err;
    return await ask(fresh());
  }
}

async function turnSyncOff(store: Store, io: Io, fetch: FetchLike): Promise<number> {
  const before = syncState(store);
  // Another computer's, that came with a copied folder, is that one's to end.
  const { signIn: had, is } = signInOf(store);
  if (!before.on && had === null) {
    io.out("Sync is already off.");
    return EXIT.ok;
  }
  store.syncStep((t) => {
    t.turnOff();
    forgetSignIn(store.dir);
  });
  // An undo that waited for the account is this computer's own again.
  const back = settleDeletes(store).released.length;
  const left = is === "blocked" || (had !== null && !(await signOut(had, fetch)));
  io.out("Sync is off, and this computer is signed out. The memory here is whole.");
  if (left) io.out(`  ${STILL_LISTED}.`);
  if (back > 0) io.out(`  ${String(back)} deleted ${back === 1 ? "memory" : "memories"} whose undo was waiting for your account ${back === 1 ? "is" : "are"} back here.`);
  if (before.toSend > 0) io.out(`  ${String(before.toSend)} ${before.toSend === 1 ? "change" : "changes"} from here hadn't been sent yet. If you turn it on again, ${before.toSend === 1 ? "it goes" : "they go"} then${before.heldForFolders + before.heldForOffFolders > 0 ? ", but for what waits for its folder" : ""}.`);
  io.out("  What your online account already has stays there, and your other computers go on syncing.");
  return EXIT.ok;
}

/**
 * ANOTHER ACCOUNT, on purpose: nothing else lets go of the one this memory is
 * tied to. Never suggested to somebody who signed in as somebody else, and a
 * person says so in a terminal. What is left is a memory that never synced.
 */
async function leaveAccount(store: Store, io: Io, fetch: FetchLike): Promise<number> {
  const s = syncState(store);
  if (s.account) {
    io.err("refused: this is the online memory itself. Nothing was changed.");
    return EXIT.refused;
  }
  const tie = store.syncRead(tieOf);
  if (tie === null || tie.is === "free") {
    io.out("This memory isn't in any account, so there is nothing to leave. `counterparts sync --on` puts it in one.");
    return EXIT.ok;
  }
  const whose = tie.is === "tied" ? `the account ${masked(tie.account.email)}` : "the account it synced with";
  io.out(`This lets this memory go from ${whose}:`);
  io.out("  Here: every memory stays, with what came from that account and your other computers. Sync is turned off, and this computer is signed out.");
  io.out("  In that account: everything it has stays, and nothing is deleted. What you change or delete here from now on no longer reaches it or your other computers.");
  if (s.toSend > 0) io.out(`  ${String(s.toSend)} ${s.toSend === 1 ? "change" : "changes"} made here (a delete counts as one) ${s.toSend === 1 ? "hasn't" : "haven't"} reached it, and won't. To send ${s.toSend === 1 ? "it" : "them"} first, answer no and run \`counterparts sync --now\`.`);
  io.out("  Next: nothing is sent until you run `counterparts sync --on`. Then all that is here goes to the account you sign in to, what came from the old one too.");
  io.out("  This can't be undone by signing in to the old account again: the two would be joined like two memories that never met.");
  if (io.prompt === undefined) {
    io.err("Nothing was changed: a person has to agree to that, in a terminal.");
    return EXIT.refused;
  }
  if ((await io.prompt("Type leave to go on: ")).trim().toLowerCase() !== "leave") {
    io.err("Nothing was changed.");
    return EXIT.refused;
  }
  const { signIn: had, is } = signInOf(store);
  store.syncStep((t) => {
    t.turnOff();
    forgetSignIn(store.dir);
  });
  const back = settleDeletes(store).released.length;
  store.syncStep((t) => {
    // The copies from before keep their date.
    const copies = t.get(WAY_BACK);
    clearSync(t);
    t.set(WAY_BACK, copies ?? null);
  });
  const left = is === "blocked" || (had !== null && !(await signOut(had, fetch)));
  io.out("Done. This memory is whole, syncs with nothing, and is in no account any more.");
  if (left) io.out(`  ${STILL_LISTED}.`);
  if (back > 0) io.out(`  ${String(back)} deleted ${back === 1 ? "memory" : "memories"} whose undo was waiting for that account ${back === 1 ? "is" : "are"} back here.`);
  return EXIT.ok;
}
