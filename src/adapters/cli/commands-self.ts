/** The commands on what the self holds and dreams: `dream`, `settle`, `about`, `core`, `claims-era`, `self-page` and the night's `catch-up` (moved out of `commands.ts`, 2026-10-11). */
import { existsSync } from "node:fs";
import { localDate, readableDate } from "../../core/time.js";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Counterpart } from "../../core/counterpart.js";
import { CARDS_SHOW_KEY, CARDS_SHOW_MODES, cardsShow } from "../../core/person-cards-show.js";
import { WAKE_SHAPE_KEY } from "../../core/counterpart-wake-shape.js";
import { NO_PAGE_VERSION, PAGE_FORM_KEY, pageFormOf } from "../../core/self/index.js";
import { REFLECTED_FEELING_KEY } from "../../core/sleep/index.js";
import { CLAIMS_ERA_CUTOFF_KEY, storeExists } from "../../core/store/index.js";
// The twin cards' undo is an owner op (2026-10-22): the store has no general un-archive.
import { TWIN_RECORD_PREFIX, chaseRemoved, unarchiveTwin } from "../../core/store/owner-op-seam.js";
// The ONE rule for "which host configuration": the console resolves it with the
// same function the hook, the worker and the MCP server do.
import { CONFIG_FLAG, defaultConfigPath } from "../config-path.js";
import type { ConfigChoice } from "../config-path.js";
import { withBudgetDefault } from "../config.js";
import type { AdapterConfig } from "../config.js";
import { BIN, DEFAULT_STORE_DIR } from "./install.js";
import { bodyFrom, writeLines, versionLines, NO_PAGE_LINES, pageLines } from "./self-page.js";
import { dreamingSettingWords, dreamShowLines, dreamListLines, coreListLines } from "./dream-core.js";
import { chaseWriteAheadLog } from "./removal.js";
import { settleListLines } from "./settle.js";
import { reoweCommand, catchUpCommand } from "./catch-up.js";
import { cardPeople, cardRecord, cardsWriting, clearLoss, ownerCoreId, quietPeople, readPersonCard, setCardsWriting, setOut } from "../../core/person-card.js";
import { Holds, holding, liftHold, noteSwitch } from "../../core/person-hold.js";
import type { Quiet } from "../../core/person-card.js";
import { DREAMING_SETTINGS, NIGHT_RUN_FINISHES, cardsNightLines, cardsUndoneLine, forgetCards, undoCardsNight, undoTagNight } from "../../core/dream/index.js";
import { EXIT, openCounterpart, openRefusalLine, hostConfigFor } from "./commands-shared.js";
import type { Io, Parsed, RunOptions } from "./commands-shared.js";

/**
 * `dream` — what each dream did, and its undo (2026-09-26). The rules are the
 * core's (`core/dream/`); this picks one of three modes and prints lines
 * (`dream-core.ts`). Reading opens the store as an instrument; `--undo` opens
 * it in the console's stance and the core refuses it under observer.
 */
export function dreamCommand(dir: string, io: Io, parsed: Parsed, observer: boolean, namedDir: boolean): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const show = parsed.flags["show"];
  const undo = parsed.flags["undo"] === true;
  const undoId = typeof parsed.flags["undo"] === "string" ? parsed.flags["undo"] : parsed.positional[0];
  const setting = parsed.flags["setting"];
  if (typeof show === "string" && undo) {
    io.err("refused: --show and --undo are two different things to do. Pass one.");
    return EXIT.usage;
  }
  const cards = parsed.flags["cards"];
  if (cards !== undefined) {
    // PERSON CARDS, WRITTEN OR NOT (2026-12-23, an experiment; `core/person-card.ts`).
    if (typeof show === "string" || undo || setting !== undefined || parsed.flags["undo-tags"] !== undefined || parsed.flags["undo-twins"] !== undefined || parsed.flags["undo-cards"] !== undefined || parsed.flags["list"] === true || parsed.flags["all"] === true) {
      io.err("refused: --cards is one thing to do on its own. Pass it alone.");
      return EXIT.usage;
    }
    if (cards !== "on" && cards !== "off") {
      io.err("refused: --cards takes on or off.");
      return EXIT.usage;
    }
    if (observer) {
      io.err("refused: this console is an observer; it reads and changes nothing. Nothing was changed.");
      return EXIT.refused;
    }
    const counterpart = openCounterpart(dir, observer);
    try {
      const before = setCardsWriting(counterpart.store, cards);
      io.out(`Person cards: ${cards}${before === cards ? " (they already were)" : ` (were ${before})`}.`);
      io.out(cards === "on" ? "  The next night on its own (dreaming set to auto) writes the first ones." : "  The night writes no more; the cards already written stay.");
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  if (parsed.flags["undo-twins"] !== undefined) {
    // THE TWIN CARDS PUT BACK (2026-10-22): what `Schemas#mergeTwinCards`
    // archived, through the one door that un-archives that reason.
    if (typeof show === "string" || undo || setting !== undefined || parsed.flags["undo-tags"] !== undefined || parsed.flags["list"] === true || parsed.flags["all"] === true) {
      io.err("refused: --undo-twins is one thing to do on its own. Pass it alone.");
      return EXIT.usage;
    }
    if (observer) {
      io.err("refused: this console is an observer; it reads and changes nothing. Nothing was put back.");
      return EXIT.refused;
    }
    const named = typeof parsed.flags["undo-twins"] === "string" ? parsed.flags["undo-twins"] : parsed.positional[0];
    const counterpart = openCounterpart(dir, observer);
    try {
      const records = [...counterpart.store.metaWithPrefix(TWIN_RECORD_PREFIX)].flatMap(([key, value]) => {
        try {
          const r = JSON.parse(value) as Record<string, unknown>;
          return [{ id: key.slice(TWIN_RECORD_PREFIX.length), keep: typeof r["keep"] === "string" ? r["keep"] : null, undone: typeof r["undone"] === "string" }];
        } catch {
          return [];
        }
      });
      const targets = records.filter((r) => (named === undefined ? !r.undone : r.id === named));
      if (targets.length === 0) {
        io.err(
          named === undefined
            ? "refused: no twin card the night archived is waiting to be put back. Nothing was put back."
            : `refused: ${named} is not a twin card the night archived. Nothing was put back.`,
        );
        return EXIT.refused;
      }
      let back = 0;
      for (const t of targets.sort((a, b) => a.id.localeCompare(b.id))) {
        try {
          const out = unarchiveTwin(counterpart.store, t.id);
          if (!out.noop) back += 1;
          io.out(`  ${t.id}${out.keep === null ? "" : ` (stood under ${out.keep})`}${out.noop ? " was already back" : " is back"}`);
        } catch (err) {
          io.err(`  ${t.id}: not put back (${String((err as { code?: unknown }).code ?? err)})`);
        }
      }
      io.out(`Put back ${String(back)} twin ${back === 1 ? "card" : "cards"}; each record is kept, marked undone.`);
      // The cost, said plainly (review of #593), and what stays.
      io.out("  The cost: each name is held by two cards again, so a new memory naming it links to neither, and the night will not merge them again.");
      io.out("  The links the night gave the older card (memories that named it while the twins lived) stay: they are true.");
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  if (parsed.flags["undo-cards"] !== undefined) {
    // A NIGHT'S PERSON CARDS TAKEN BACK (2026-12-23), for a night with no dream to undo: the newest standing, or the run named.
    if (typeof show === "string" || undo || setting !== undefined || parsed.flags["undo-tags"] !== undefined || parsed.flags["list"] === true || parsed.flags["all"] === true) {
      io.err("refused: --undo-cards is one thing to do on its own. Pass it alone.");
      return EXIT.usage;
    }
    if (observer) {
      io.err("refused: this console is an observer; it reads and changes nothing. Nothing was undone.");
      return EXIT.refused;
    }
    const run = parsed.positional[0];
    const counterpart = openCounterpart(dir, observer);
    try {
      const out = undoCardsNight(counterpart.store, run === undefined ? {} : { run });
      if (out === null) {
        io.err(`refused: no night's person cards ${run === undefined ? "are" : `${run} is`} on record that ${run === undefined ? "have" : "has"} not been taken back already. Nothing was undone.`);
        return EXIT.refused;
      }
      io.out(cardsUndoneLine(out));
      io.out("  What that night called a confidence stays one, what it read as a request doesn't, and the memories it read will be read again.");
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  if (parsed.flags["undo-tags"] !== undefined) {
    // A NIGHT'S TAGGING TAKEN BACK (2026-10-22): the night's tags, merges and
    // card kinds (`dream/tags.ts#undoTagNight`), the newest night by default.
    if (typeof show === "string" || undo || setting !== undefined || parsed.flags["list"] === true || parsed.flags["all"] === true) {
      io.err("refused: --undo-tags is one thing to do on its own. Pass it alone.");
      return EXIT.usage;
    }
    if (observer) {
      io.err("refused: this console is an observer; it reads and changes nothing. Nothing was undone.");
      return EXIT.refused;
    }
    const named = typeof parsed.flags["undo-tags"] === "string" ? parsed.flags["undo-tags"] : parsed.positional[0];
    const counterpart = openCounterpart(dir, observer);
    try {
      const out = undoTagNight(counterpart.store, named);
      if (out === null) {
        io.err(
          named === undefined
            ? "refused: no night's tagging is on record that has not been taken back already. Nothing was undone."
            : `refused: no night's tagging ${named} in this store. Nothing was undone.`,
        );
        return EXIT.refused;
      }
      const which = out.nights.length === 1 ? `night ${out.nights[0] as string}` : `${String(out.nights.length)} nights, from ${out.nights[0] as string} on`;
      io.out(`Took back the tagging of ${which}: ${String(out.tags)} ${out.tags === 1 ? "tag" : "tags"}, ${String(out.merges)} ${out.merges === 1 ? "merge" : "merges"}, ${String(out.kinds)} card ${out.kinds === 1 ? "kind" : "kinds"}.`);
      io.out("  Your own tags and kinds set since are untouched; its \"not the same\" answers stay, so those pairs are not asked again.");
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  if (setting !== undefined) {
    // THE OWNER'S SETTING (2026-09-28): the same value the dream tool's
    // `setting` phase writes ("no dreams" in conversation).
    if (typeof setting !== "string" || !(DREAMING_SETTINGS as readonly string[]).includes(setting)) {
      io.err("refused: --setting takes auto, ask or off.");
      return EXIT.usage;
    }
    if (observer) {
      io.err("refused: this console is an observer; it reads and changes nothing. Nothing was changed.");
      return EXIT.refused;
    }
    const counterpart = openCounterpart(dir, observer);
    try {
      const out = counterpart.dreams.setSetting(setting, { by: "owner" });
      if (!out.ok) {
        io.err(`refused: ${out.reason}. Nothing was changed.`);
        return EXIT.refused;
      }
      io.out(`Dreaming: ${out.setting}${out.before === out.setting ? " (it already was)" : ` (was ${out.before})`}.`);
      io.out(`  ${dreamingSettingWords(out.setting)}`);
      // Owner decision D (2026-09-29): "off" does not stop a run already going.
      if (out.setting === "off" && counterpart.dreams.nightRunUnderWay()) io.out(`  ${NIGHT_RUN_FINISHES}`);
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  if (undo) {
    if (undoId === undefined || undoId.length === 0) {
      io.err("refused: --undo needs the dream's id after it (counterparts dream --list shows them).");
      return EXIT.usage;
    }
    const counterpart = openCounterpart(dir, observer);
    try {
      if (counterpart.store.dream(undoId) === undefined) {
        io.err(`refused: no dream ${undoId} in this store. counterparts dream --list shows them.`);
        return EXIT.refused;
      }
      const out = counterpart.dreams.undo(undoId);
      if (!out.ok) {
        io.err(
          out.reason === "observer"
            ? "refused: this console is an observer; it reads and changes nothing. Nothing was undone."
            : `refused: ${out.reason}. Nothing was undone.`,
        );
        return EXIT.refused;
      }
      io.out(
        out.reversed === 0
          ? `Dream ${undoId} had nothing left to reverse; it is marked undone.`
          : `Undid dream ${undoId}: ${String(out.reversed)} ${out.reversed === 1 ? "change" : "changes"} reversed.`,
      );
      io.out("  Merged memories are back as they were, its links and gists are gone, and its replays and nominations were taken back.");
      if (out.cards !== undefined) io.out(`  ${cardsUndoneLine(out.cards)}`);
      if (out.kept > 0) {
        io.out(
          `  ${String(out.kept)} ${out.kept === 1 ? "merge was" : "merges were"} left as ${out.kept === 1 ? "it is" : "they are"}: the merged memory has changed since (revised, merged again, or removed), and bringing its originals back would duplicate it.`,
        );
      }
      io.out("  Its journal is kept, marked undone: counterparts dream --show " + undoId);
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  const counterpart = openCounterpart(dir, true);
  try {
    if (typeof show === "string") {
      const lines = dreamShowLines(counterpart, show);
      if (lines === null) {
        io.err(`refused: no dream ${show} in this store. counterparts dream --list shows them.`);
        return EXIT.refused;
      }
      for (const line of lines) io.out(line);
      return EXIT.ok;
    }
    for (const line of dreamListLines(counterpart, parsed.flags["all"] === true ? "all" : undefined)) io.out(line);
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

/**
 * `night` — last night, read-only (2026-10-20). The same lines `dream`
 * prints (`dream-core.ts`), behind a command with no write at all, so a
 * session can run it to review the night with the owner: `dream` also undoes,
 * and a host's safety check refuses a command that can change shared data.
 * It always opens the store as an observer, so `--observer` changes nothing
 * here. `last` is the newest dream (and the reflection after it); with no
 * dream yet, the newest reflection. `last-reflection` is the newest reflection.
 */
export function nightCommand(dir: string, io: Io, parsed: Parsed, namedDir: boolean): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const words = parsed.positional[0] === "show" || parsed.positional[0] === "list" ? parsed.positional.slice(1) : parsed.positional;
  const listing = parsed.positional[0] === "list" || words.length === 0;
  if (parsed.positional[0] === "show" && words.length === 0) {
    io.err("refused: show needs an id (drm_… or rfl_…) or last. counterparts night lists them.");
    return EXIT.usage;
  }
  const counterpart = openCounterpart(dir, true);
  try {
    if (listing) {
      for (const line of dreamListLines(counterpart, parsed.flags["all"] === true ? "all" : undefined, "night")) io.out(line);
      // The newest night's person cards, whether or not it dreamed.
      const cards = cardsNightLines(counterpart.store);
      if (cards.length > 0) for (const line of ["", ...cards]) io.out(line);
      return EXIT.ok;
    }
    const asked = (words[0] ?? "").trim();
    let id: string | null = asked;
    if (asked === "last") id = counterpart.dreams.list(1)[0]?.dream.id ?? counterpart.reflections.list(1)[0]?.id ?? null;
    else if (asked === "last-reflection") id = counterpart.reflections.list(1)[0]?.id ?? null;
    if (id === null) {
      io.out(asked === "last-reflection" ? "No reflections yet." : "No dreams yet.");
      return EXIT.ok;
    }
    const lines = id.startsWith("drm_") || id.startsWith("rfl_") ? dreamShowLines(counterpart, id) : null;
    if (lines === null) {
      io.err(`refused: no dream or reflection ${id} in this store. counterparts night lists them.`);
      return EXIT.refused;
    }
    for (const line of lines) io.out(line);
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

/**
 * `settle` — contradictions, the owner's door (2026-09-29). The list reads
 * under any stance; a settle and an undo go through `Counterpart
 * .settleContradiction` / `.undoContradiction`, which decide everything and
 * refuse under observer. The owner is the actor on the trail.
 */
export function settleCommand(dir: string, io: Io, parsed: Parsed, observer: boolean, namedDir: boolean): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const str = (name: string): string | undefined => {
    const v = parsed.flags[name];
    return typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined;
  };
  const undo = parsed.flags["undo"] === true;
  const how = str("how");
  const writing = undo || how !== undefined || str("pair") !== undefined || str("holds") !== undefined || str("against") !== undefined;
  if (undo && how !== undefined) {
    io.err("refused: --undo and --how are two different things to do. Pass one.");
    return EXIT.usage;
  }
  if (!writing) {
    const counterpart = openCounterpart(dir, true);
    try {
      for (const line of settleListLines(counterpart)) io.out(line);
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  if (observer) {
    io.err("refused: this console is an observer; it reads and changes nothing. Nothing was settled.");
    return EXIT.refused;
  }
  const counterpart = openCounterpart(dir, observer);
  try {
    if (undo) {
      const id = parsed.positional[0];
      if (id === undefined || id.length === 0) {
        io.err("refused: --undo needs the pair's id after it (counterparts settle lists them).");
        return EXIT.usage;
      }
      const out = counterpart.undoContradiction({ pair: id, actor: "owner", why: str("why") ?? null });
      if (!out.ok) {
        io.err(`refused: ${out.reason} — ${out.detail} Nothing was undone.`);
        return EXIT.refused;
      }
      io.out(
        out.state === "unsettled"
          ? `Undid the settle of ${out.pair} (${out.how ?? "settled"}); the pair is unsettled again — a question to settle.`
          : `Undid the settle of ${out.pair} (${out.how ?? "settled"}); the pair is withdrawn — nobody had flagged it, so nothing is left to settle.`,
      );
      if (out.restored !== null) io.out(`  ${out.restored}'s strength is back to what it was.`);
      if (out.unarchived !== null) io.out(`  ${out.unarchived} is back in recall.`);
      if (out.reopened.length > 0) io.out(`  Reopened too: ${out.reopened.join(", ")}.`);
      if (out.note !== undefined) io.out(`  ${out.note}`);
      return EXIT.ok;
    }
    if (how === undefined) {
      io.err("refused: say how it settles: --how changed, corrected or open.");
      return EXIT.usage;
    }
    const pair = str("pair");
    const holds = str("holds");
    const over = str("against");
    const out = counterpart.settleContradiction({
      ...(pair === undefined ? {} : { pair }),
      ...(holds === undefined ? {} : { holds }),
      ...(over === undefined ? {} : { over }),
      how,
      why: str("why") ?? null,
      actor: "owner",
    });
    if (!out.ok) {
      io.err(`refused: ${out.reason} — ${out.detail} Nothing was settled.`);
      return EXIT.refused;
    }
    io.out(
      out.how === "open"
        ? `Settled ${out.pair}: open — both memories stay, each shown with the other.`
        : `Settled ${out.pair}: ${out.how} — ${String(out.holds)} holds over ${String(out.over)}.`,
    );
    if (out.faded !== null) io.out(`  ${out.faded.id} fades once (strength ${String(out.faded.before)} → ${String(out.faded.after)}) and is shown as earlier; use can hold it.`);
    if (out.archived !== null) io.out(`  ${out.archived} leaves recall; it stays readable by its id (counterparts ask --id ${out.archived}).`);
    if (out.note !== undefined) io.out(`  ${out.note}`);
    io.out(`  Undo: counterparts settle --undo ${out.pair}`);
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

/** Who set a mark, in the words `about` prints. */
const ABOUT_BY_WORDS: Record<string, string> = {
  writer: "the writer, when it was written",
  reflection: "a nightly reflection",
  owner: "you",
  upgrade: "the v9 upgrade, by its kind",
  self: "me, awake in a session",
};

/**
 * `about` — what a memory is about, and the owner's door to change it
 * (2026-10-11, the about-marks lane). With an id alone it reads; with a mark
 * it goes through `Counterpart.markAbout` as the owner, which decides
 * everything and refuses under observer. The dashboard's "about" action runs
 * this same command.
 */
/**
 * THE WAKE'S SHAPE FOR ONE STORE (WK2, 2026-10-30): one meta row, so a store can
 * read the shape on every host at once before any default changes, and go back
 * by saying so. Nothing else is written; the next session start reads it.
 */
export function wakeShapeCommand(dir: string, io: Io, parsed: Parsed, observer: boolean, namedDir: boolean): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const [word, ...rest] = parsed.positional;
  if (rest.length > 0 || (word !== undefined && word !== "on" && word !== "off" && word !== "default")) {
    io.err("refused: counterparts wake-shape [on|off|default].");
    return EXIT.usage;
  }
  if (word !== undefined && observer) {
    io.err("refused: this console has stood down (observer), so the shape stays as it is.");
    return EXIT.usage;
  }
  const counterpart = openCounterpart(dir, word === undefined || observer);
  try {
    if (word === "default") counterpart.store.setMeta(WAKE_SHAPE_KEY, "");
    else if (word !== undefined) counterpart.store.setMeta(WAKE_SHAPE_KEY, word);
    const said = (counterpart.store.getMeta(WAKE_SHAPE_KEY) ?? "").trim();
    io.out(`The wake's shape here: ${counterpart.wakeShapeOn() ? "on" : "off"}${said === "" ? " (the build's default)" : ""}.`);
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

/**
 * EVERY CARD GONE FROM A STORE (decision 19): the facts erased, on a card or
 * off it, and what the nights kept about cards. The memories they came from
 * stay, and so does what was told in confidence and who is out of sight, for a
 * day the cards are written again. Not undoable. How many facts it erased.
 */
function clearCards(store: Counterpart["store"]): number {
  const ids = [...store.cardFactIds()].filter((id) => store.row(id)?.body !== "").sort();
  for (const id of ids) {
    const note = { memoryId: id, actor: "owner" as const, reason: "every person card cleared" };
    store.appendRemovalRecord({ ...note, stage: "requested" });
    // Dark first, as every removal goes: stopped here, the fact is out of reach already, and the next clear finishes it.
    store.appendRemovalRecord({ ...note, stage: "dark" });
    chaseRemoved(store, id);
    store.appendRemovalRecord({ ...note, stage: "complete" });
  }
  forgetCards(store);
  if (ids.length > 0) store.rebuildCache({ keepVectors: true });
  return ids.length;
}

/** A memory's id among a command's words: what `unhide` printed, given back. */
const isMemoryId = (x: string): boolean => /^mem_[0-9a-z]+$/u.test(x);

/** One person's card out of sight or back (decision 16), or every card gone (19). The memories stay as they are. */
function personCardsChange(dir: string, io: Io, word: "hide" | "unhide" | "clear", who: string, observer: boolean, notALoss: boolean, listed: readonly string[] = []): number {
  if ((word === "clear") !== (who.length === 0)) {
    io.err(word === "clear" ? "refused: clear takes no name; it clears every card." : `refused: ${word} needs a name, or the id of the person's own card.`);
    return EXIT.usage;
  }
  if (observer) {
    io.err("refused: this console has stood down (observer), so person cards stay as they are.");
    return EXIT.refused;
  }
  const counterpart = openCounterpart(dir, observer);
  try {
    const { store } = counterpart;
    if (word === "clear") {
      const n = clearCards(store);
      // The words out of the files too, as a removal does it.
      const unchased: string[] = [];
      if (n > 0) chaseWriteAheadLog(store.dir, [], unchased);
      io.out(`Cleared every person card: ${String(n)} ${n === 1 ? "fact" : "facts"} erased. The memories they were written from are as they were.`);
      for (const line of unchased) io.out(`  Not cleaned: ${line}`);
      io.out("  Snapshots taken before now still hold them.");
      if (cardsWriting(store) === "on") io.out("  The night still writes cards: counterparts dream --cards off stops it.");
      return EXIT.ok;
    }
    const owner = ownerCoreId(store);
    const found = store.list({ type: "schema", archived: false }).filter((id) => id !== owner && (id === who || nameOf(store.row(id)).includes(who.toLowerCase())));
    if (found.length !== 1) {
      io.err(found.length === 0 ? `refused: nobody called ${who} here.` : `refused: more than one is called ${who}: ${found.map((id) => `${store.row(id)?.title ?? "?"} (${id})`).join(", ")}. Name one by id.`);
      return EXIT.refused;
    }
    const id = found[0] as string;
    // BARE, IT ONLY LISTS: something may have been told since the owner last looked, and that is no false alarm.
    if (word === "unhide" && notALoss && listed.length === 0) return sayHeld(counterpart, io, id, store.row(id)?.title ?? who);
    setOut(store, id, { by: word === "hide" ? "command" : "shown", at: store.now() });
    const name = store.row(id)?.title ?? who;
    if (word === "hide") {
      io.out(`${name}'s card is out of sight. What you remember of them stays.`);
      return EXIT.ok;
    }
    // The request is lifted. A loss, read by a night or not, is dropped only when the owner says it isn't one: bringing back
    // someone who has died, as if living, is the worst this could do.
    // ONLY WHAT WAS LISTED: a false alarm lifted isn't word on what else holds them, which is said after, with how to lift it.
    if (notALoss) {
      const loss = lossOf(store, quietPeople(store).get(id), id);
      if (loss.length > 0 && loss.every((x) => listed.includes(x))) clearLoss(store, id, new Set(loss));
      if (holding(store)) liftHold(store, id, new Set(listed));
    }
    return sayShown(counterpart, io, id, name);
  } finally {
    counterpart.close();
  }
}

/** For what was erased or deleted, that has no id any more to name. */
const ERASED = "erased";
/** What holds them for a loss, each to be named to lift it. */
function lossOf(store: Counterpart["store"], q: Quiet | undefined, id: string): string[] {
  const { over } = cardRecord(store, id);
  const own = over === null || over.how === "no" ? null : Object.keys(over.at);
  if (q === undefined || (q.loss.length === 0 && own === null)) return [];
  const ids = [...new Set([...q.loss, ...(q.state === "out" ? [] : q.why), ...(own ?? [])])];
  return over?.gone === true || ids.length === 0 ? [...ids, ERASED] : ids;
}
const liftWith = (id: string, ids: readonly string[]): string => `counterparts person-cards-show unhide ${id} --not-a-loss ${ids.join(" ")}`;

/** `unhide --not-a-loss` with nothing named: what holds them, and the command that lifts it. Nothing changes. */
function sayHeld(counterpart: Counterpart, io: Io, id: string, name: string): number {
  const { store } = counterpart;
  const q = quietPeople(store).get(id);
  const held = holding(store) ? heldBy(store, id, name) : [];
  if (q === undefined && held.length === 0) {
    io.out(`Nothing holds ${name}'s card back. Nothing was changed.`);
    return EXIT.ok;
  }
  io.out("Nothing was changed. Name what is no loss, and only that is lifted:");
  if (q !== undefined) io.out(`  ${name}: ${whyQuiet(store, q, id)}`);
  for (const line of held) io.out(`  ${line}`);
  const loss = lossOf(store, q, id);
  if (loss.length > 0 && held.length > 0) io.out(`  All of it at once: ${liftWith(id, [...new Set([...loss, ...heldIds(store, id)])])}`);
  return EXIT.refused;
}

/** After `unhide`: whether the person really shows, or what still holds them. */
function sayShown(counterpart: Counterpart, io: Io, id: string, name: string): number {
  const { store } = counterpart;
  const quiet = quietPeople(store);
  const q = quiet.get(id);
  if (q?.state === "waiting") {
    for (const line of stillHeld(store, q, name, id)) io.out(line);
    return EXIT.refused;
  }
  if (readPersonCard(store, id, { quiet }) === null) {
    const has = cardPeople(store).includes(id) && cardRecord(store, id).facts.length > 0;
    io.out(`${name} is no longer kept out of sight, but there is nothing to show${has ? ": what is on the card rests on memories that were changed, deleted or told in confidence. A night looks at it again." : " yet: no night has written anything on their card."}`);
    return EXIT.ok;
  }
  const held = holding(store) ? heldBy(store, id, name) : [];
  io.out(q?.state === "died" || q?.state === "ended" ? `${name}'s card is shown when you name them, not at the start: ${whyQuiet(store, q, id)}` : held.length > 0 ? `Nothing you asked keeps ${name} out of sight any more.` : `${name}'s card is shown again.`);
  for (const line of held) io.out(`  ${line}`);
  if (cardsShow(store) === "off") io.out("  Person cards are off here: counterparts person-cards-show named turns them on.");
  return EXIT.ok;
}

type Held = ReturnType<Holds["toAnswer"]>;
const isChanged = (n: Held[number]): boolean => n.said?.says === "something" || n.said?.says === "lost";
/** Those of them the list names. */
function heldIds(store: Counterpart["store"], id: string, all: Held = new Holds(store).toAnswer(id)): string[] {
  const news = all.filter((n) => !n.secret);
  return [news.filter((n) => n.plain), news.filter(isChanged), news.filter((n) => !n.plain && !isChanged(n)), all.filter((n) => n.secret)].flatMap((l) => l.slice(0, 5).map((n) => n.id));
}

/** What no night has answered for about someone (decision 24), by date and id, and how to lift it. Never its words. */
function heldBy(store: Counterpart["store"], id: string, name: string): string[] {
  const all = new Holds(store).toAnswer(id);
  if (all.length === 0) return [];
  const news = all.filter((n) => !n.secret);
  const secret = all.filter((n) => n.secret);
  const some = (n: readonly { readonly id: string }[]): string => `${n.slice(0, 5).map((x) => `${store.row(x.id)?.learned_on ?? "no date"}, ${x.id}`).join("; ")}${n.length > 5 ? `; and ${String(n.length - 5)} more` : ""}`;
  const changed = news.filter(isChanged);
  const unread = news.filter((n) => n.plain);
  const asked = news.filter((n) => !n.plain && !isChanged(n));
  const shown = heldIds(store, id, all);
  const lift = `  If ${shown.length < all.length ? "nothing listed" : "nothing there"} changes their card: ${liftWith(id, shown)}`;
  const kept = secret.length === 0 ? [] : [`  told in confidence (${some(secret)}). A night looks at it, and never writes it on a card.`];
  if (news.length === 0) return [`${name} isn't at the start of a chat until a night has looked at what you told me in confidence, and when you name them I only say there is something newer to look up:`, ...kept, lift];
  return [
    news.every((n) => n.said === null) ? `${name} isn't at the start of a chat, and when you name them I only say there is something newer to look up:` : `${name} isn't at the start of a chat, and when you name them I only say that what I have may not be current:`,
    ...(unread.length === 0 ? [] : [`  no night has read these yet (${some(unread)}). A night's reading lifts it.`]),
    ...(changed.length === 0 ? [] : [`  a night read that something changes their card, or may be a loss, in what can't be written there (${some(changed)}).`]),
    ...(asked.length === 0 ? [] : [`  told in confidence and maybe of a loss, or maybe of somebody else (${some(asked)}). A night looks at it and may say it changes nothing; one too long, or from a closed folder, waits for you.`]),
    ...kept,
    lift,
  ];
}

/** `unhide`, and they are held all the same: said to someone who may have just lost somebody. */
function stillHeld(store: Counterpart["store"], q: Quiet, name: string, id: string): string[] {
  const days = (ids: readonly string[]): string => {
    const on = [...new Set(ids.flatMap((x) => store.row(x)?.learned_on ?? []))].sort();
    return on.length === 0 ? "" : ` on ${on.map((d) => readableDate(d)).join(" and ")}`;
  };
  const away = `${name}'s card is put away`;
  const since = q.heldAt === undefined ? "" : ` since ${readableDate(localDate(q.heldAt, store.zone()))}`;
  const until = cardsWriting(store) !== "on" ? "until card writing is on (counterparts dream --cards on) and I've read it properly" : q.doubted === true ? "until I'm sure. One night read it as no loss, and another has to agree" : q.asked === undefined ? "until I've read it properly at night and can be sure" : `until I can be sure. A night was asked on ${readableDate(localDate(q.asked, store.zone()))} and couldn't settle it; it is asked again, within about a week at the latest`;
  const said = q.read
    ? q.secret === true ? `What you told me in confidence${days(q.why)} was of a loss, as I read it, so ${away} and I say nothing of it.` : `I read of a loss, and what told me was changed or deleted since. ${away} ${until}.`
    : q.held && q.loss.length === 0 ? `${away}${since}, when a memory about them was erased or deleted, until something newer shows me how they are now.` : `Something you told me${days(q.loss)} sounded like a loss, so ${away} ${until}.`;
  return [`${said} You don't need to do anything.`, `If I've misunderstood: ${liftWith(id, lossOf(store, q, id))}`];
}

/** Why someone is kept off the cards, for the owner at the console: since when, and what lifts it. A memory by its date and id, never its words: it may have been told in confidence. */
function whyQuiet(store: Counterpart["store"], q: Quiet, who: string): string {
  const at = (ids: readonly string[]): string => (ids.length === 0 ? "" : ` (${ids.map((id) => `${store.row(id)?.learned_on ?? "no date"}, ${id}`).join("; ")})`);
  const on = (ms: number | undefined): string => (ms === undefined ? "" : ` ${localDate(ms, store.zone())}`);
  const lift = liftWith(who, lossOf(store, q, who));
  const night = cardsWriting(store) !== "on" ? "Card writing is off here (counterparts dream --cards on), so no night reads it." : q.doubted === true ? "A night read it as no loss, and another has to agree." : q.asked === undefined ? "A night is asked about it." : `A night was asked on${on(q.asked)} and couldn't settle it; it is asked again, within about a week at the latest.`;
  const loss = q.loss.length === 0 ? "" : `something told since sounded like a loss${at(q.loss)}`;
  if (q.state === "out") return `asked to be left out${q.until === undefined ? "" : ` until${on(q.until)}`}${at(q.why)}. To bring them back: counterparts person-cards-show unhide ${who}${loss === "" && !q.held && !q.read ? "" : ` --not-a-loss ${lossOf(store, q, who).join(" ")}, since ${loss === "" ? "they are held for a loss too" : loss} as well`}.`;
  if (q.state === "died" || q.state === "ended") return `a night read that ${q.state === "died" ? "they have died" : "it has ended between you"}${at(q.why)}. If that is wrong: ${lift}`;
  if (q.secret === true) return `a night read of a death or an ending in what was told in confidence${at(q.why)}, so nothing is said of them. If that is wrong: ${lift}`;
  if (q.read) return `a night read of a death or an ending${on(q.since === 0 ? undefined : q.since)}, and the memory that told it was changed or deleted since${at(q.why)}. ${night} If nothing has: ${lift}`;
  if (q.held && q.loss.length === 0) return `held since${on(q.heldAt)}, when a memory about them was erased or deleted. ${night} It stays so until a night is sure from something newer, or you say: ${lift}`;
  return `${loss}. ${night} If nothing has: ${lift}`;
}

/** A card row's name and other names, lower case. */
function nameOf(row: { readonly meta: string } | undefined): string[] {
  try {
    const m = JSON.parse(row?.meta ?? "{}") as { role?: unknown; name?: unknown; aliases?: unknown };
    return m.role !== "entity" ? [] : [m.name, ...(Array.isArray(m.aliases) ? (m.aliases as unknown[]) : [])].filter((x): x is string => typeof x === "string").map((x) => x.trim().toLowerCase());
  } catch {
    return [];
  }
}

/** WHETHER PERSON CARDS ARE SHOWN, for one store (PEOPLE-2, 2026-12-23): one meta row, `core/person-cards-show.ts#CARDS_SHOW_KEY`. */
export function personCardsShowCommand(dir: string, io: Io, parsed: Parsed, observer: boolean, namedDir: boolean): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const [word, ...rest] = parsed.positional;
  const isNamed = (x: string, at = 1): boolean => isMemoryId(x) || (x === ERASED && at > 0 && parsed.flags["not-a-loss"] === true);
  if (word === "hide" || word === "unhide" || word === "clear") return personCardsChange(dir, io, word, rest.filter((x, at) => !isNamed(x, at)).join(" ").trim(), observer, parsed.flags["not-a-loss"] === true, rest.filter((x, at) => isNamed(x, at)));
  if (rest.length > 0 || (word !== undefined && word !== "default" && !(CARDS_SHOW_MODES as readonly string[]).includes(word))) {
    io.err("refused: counterparts person-cards-show [off|named|named-and-start|default|hide <name>|unhide <name> [--not-a-loss [<memory id> ...]]|clear].");
    return EXIT.usage;
  }
  if (word !== undefined && observer) {
    io.err("refused: this console has stood down (observer), so person cards stay as they are.");
    return EXIT.usage;
  }
  const counterpart = openCounterpart(dir, word === undefined || observer);
  try {
    if (word !== undefined) {
      const was = holding(counterpart.store);
      counterpart.store.setMeta(CARDS_SHOW_KEY, word === "default" ? "" : word);
      noteSwitch(counterpart.store, was);
    }
    io.out(`Person cards here: ${cardsShow(counterpart.store)}.`);
    const quiet = [...quietPeople(counterpart.store)];
    if (holding(counterpart.store)) {
      if (cardsWriting(counterpart.store) !== "on") io.out("  Card writing is off here (counterparts dream --cards on), so no night reads what you tell: whoever you tell of stays off the start of a chat.");
      for (const id of new Holds(counterpart.store).carded()) if (!quiet.some(([q]) => q === id)) for (const line of heldBy(counterpart.store, id, counterpart.store.row(id)?.title ?? "someone")) io.out(`  ${line}`);
    }
    const name = (id: string): string => `${counterpart.store.row(id)?.title ?? "someone"} (${id})`;
    const out = quiet.filter(([, q]) => q.state === "out");
    if (out.length > 0) io.out(`  Out of sight: ${out.map(([id]) => name(id)).join(", ")}.`);
    for (const [id, q] of quiet) io.out(`  ${name(id)}: ${whyQuiet(counterpart.store, q, id)}`);
    const named = new Set(quiet.map(([id]) => id));
    for (const [id] of quietPeople(counterpart.store, { atStart: true })) if (!named.has(id)) io.out(`  ${name(id)}: back when you name them; at the start, once you have spoken of them again.`);
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

/**
 * THE PAGE'S OWN FORM FOR ONE STORE (PF1, 2026-11-01): one meta row, so one
 * store's nightly writers keep the page's sections and form instead of "## How
 * I work" as short lessons (`self/writer.ts#PAGE_FORM_KEY`). `default` empties
 * the row, which reads as absent, as WK2's does. Nothing else is written; the
 * next night reads it.
 */
export function pageFormCommand(dir: string, io: Io, parsed: Parsed, observer: boolean, namedDir: boolean): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const [word, ...rest] = parsed.positional;
  if (rest.length > 0 || (word !== undefined && word !== "own" && word !== "default")) {
    io.err("refused: counterparts page-form [own|default].");
    return EXIT.usage;
  }
  if (word !== undefined && observer) {
    io.err("refused: this console has stood down (observer), so the page's form stays as it is.");
    return EXIT.usage;
  }
  const counterpart = openCounterpart(dir, word === undefined || observer);
  try {
    if (word !== undefined) counterpart.store.setMeta(PAGE_FORM_KEY, word === "own" ? "own" : "");
    io.out(
      pageFormOf(counterpart.store) === "own"
        ? "The page's form here: its own. The nightly writers keep its sections and form."
        : "The page's form here: the default. The nightly writers keep \"## How I work\" as a few short lessons.",
    );
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

export function aboutCommand(dir: string, io: Io, parsed: Parsed, observer: boolean, namedDir: boolean): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const [id, mark, ...rest] = parsed.positional;
  const why = typeof parsed.flags["why"] === "string" ? parsed.flags["why"].trim() : "";
  if (id === undefined || id.trim().length === 0) {
    io.err('refused: name a memory: counterparts about <id> [me|us|owner|work|world] [--why "..."].');
    return EXIT.usage;
  }
  if (rest.length > 0) {
    io.err(`refused: one id and one mark — "${rest.join(" ")}" is more. Put a reason in --why "...".`);
    return EXIT.usage;
  }
  if (mark === undefined) {
    if (why.length > 0) {
      io.err("refused: --why goes with a mark. Pass one, or leave it out.");
      return EXIT.usage;
    }
    const counterpart = openCounterpart(dir, true);
    try {
      // An earlier version reads as the current one, as the write marks it.
      let head = id;
      try {
        head = counterpart.store.resolve(id);
      } catch {
        /* unknown: refused below */
      }
      const row = counterpart.store.row(head);
      if (row === undefined || row.type !== "memory") {
        io.err(`refused: no memory ${id} in this store. Nothing was read.`);
        return EXIT.refused;
      }
      io.out(
        row.about === null
          ? `${head} is unmarked.`
          : `${head} is about ${row.about} — marked by ${ABOUT_BY_WORDS[row.about_by ?? ""] ?? row.about_by ?? "someone unrecorded"}.`,
      );
      if (head !== id) io.out(`  ${id} is an earlier version; this is the current one.`);
      io.out(`  Change it: counterparts about ${head} me|us|owner|work|world --why "..."`);
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  if (observer) {
    io.err("refused: this console is an observer; it reads and changes nothing. Nothing was marked.");
    return EXIT.refused;
  }
  const counterpart = openCounterpart(dir, observer);
  try {
    const out = counterpart.markAbout({ id, mark, by: "owner", why: why.length > 0 ? why : null });
    if (!out.ok) {
      io.err(`refused: ${out.detail} Nothing was marked.`);
      return EXIT.refused;
    }
    const was = out.before === null ? "unmarked" : out.before;
    io.out(
      out.changed
        ? `Marked ${out.id} about ${out.mark} (it was ${was}), as you.`
        : `${out.id} was already about ${out.mark}; it is recorded as yours now.`,
    );
    if (out.forwardedFrom !== undefined) io.out(`  ${out.forwardedFrom} is an earlier version; the current one, ${out.id}, carries the mark.`);
    if (out.why !== null) io.out(`  Why, as recorded: ${out.why}`);
    if (out.note !== undefined) io.out(`  ${out.note}`);
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

/**
 * `core` — what the core holds, and the owner's door out of it (2026-09-26).
 * `--demote` opens the store in the console's stance; `Counterpart.demoteCore`
 * decides everything and refuses under observer.
 */
export function coreCommand(dir: string, io: Io, parsed: Parsed, observer: boolean, namedDir: boolean): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const demote = parsed.flags["demote"];
  const keep = parsed.flags["reaffirm"];
  const reason = parsed.flags["reason"];
  const reflected = parsed.flags["reflected-feeling"];
  if (reflected !== undefined) {
    if (reflected !== "on" && reflected !== "off") {
      io.err("refused: --reflected-feeling takes on or off.");
      return EXIT.usage;
    }
    if (observer) {
      io.err("refused: this console is an observer; it reads and changes nothing. Nothing was changed.");
      return EXIT.refused;
    }
    const counterpart = openCounterpart(dir, observer);
    try {
      counterpart.store.setMeta(REFLECTED_FEELING_KEY, reflected);
      io.out(
        reflected === "on"
          ? "On: a feeling a reflection records later and a reflection citing a memory both count toward the fast lane, and a reflection may re-label what a memory is about either way — each re-label is recorded with its reason, and one into me, us or the owner is told in the next morning share."
          : "Off: nothing reaches the core on a reflection alone — the fast lane needs a feeling felt at the time (not one a reflection recorded later) and an ordinary use after a gap (not a reflection citing it), and a reflection may only move what a memory is about toward work or world.",
      );
      io.out("  It takes effect at the next consolidation. Nothing already in the core moves.");
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  if (typeof demote === "string" && typeof keep === "string") {
    io.err("refused: --demote or --reaffirm, not both.");
    return EXIT.usage;
  }
  if (reason !== undefined && typeof demote !== "string" && typeof keep !== "string") {
    io.err("refused: --reason goes with a --demote or a --reaffirm. Pass one, or leave it out.");
    return EXIT.usage;
  }
  // KEEP (2026-10-11, Group 3 part A): the owner's answer to "being reconsidered".
  if (typeof keep === "string") {
    if (typeof reason !== "string" || reason.trim().length === 0) {
      io.err('refused: keeping one needs a reason — --reason "why" — and it is kept with the record.');
      return EXIT.usage;
    }
    const counterpart = openCounterpart(dir, observer);
    try {
      const out = counterpart.keepCore(keep, { why: reason, actor: "owner" });
      if (!out.ok) {
        const why: Record<string, string> = {
          observer: "this console is an observer; it reads and changes nothing",
          "unknown-id": `no memory ${keep} in this store`,
          "not-core": `${keep} is not in the core (counterparts core --list shows what is)`,
          "reason-required": "keeping one needs a reason",
        };
        io.err(`refused: ${why[out.reason] ?? out.reason}. Nothing was changed.`);
        return EXIT.refused;
      }
      io.out(out.reason === "restored" ? `Put ${keep} back in the core: it had been retired.` : `Kept ${keep} in the core.`);
      io.out(`  Why, as recorded: ${reason.trim()}`);
      io.out("  It is no longer being reconsidered, and it is not flagged again for what it is — only if it stops coming back.");
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  if (typeof demote === "string") {
    if (typeof reason !== "string" || reason.trim().length === 0) {
      io.err('refused: a demotion needs a reason — --reason "why" — and it is kept with the record.');
      return EXIT.usage;
    }
    const counterpart = openCounterpart(dir, observer);
    try {
      const out = counterpart.demoteCore(demote, { reason, actor: "owner" });
      if (!out.ok) {
        const why: Record<string, string> = {
          observer: "this console is an observer; it reads and changes nothing",
          "unknown-id": `no memory ${demote} in this store`,
          "not-core": `${demote} is not in the core (counterparts core --list shows what is)`,
          "reason-required": "a demotion needs a reason",
        };
        io.err(`refused: ${why[out.reason] ?? out.reason}. Nothing was changed.`);
        return EXIT.refused;
      }
      if (out.reason === "confirmed") {
        io.out(`A reflection had already retired ${demote}; it is now recorded as your retire.`);
        io.out(`  Why, as recorded: ${reason.trim()}`);
        io.out("  It keeps fading, and no session can put it back in the core — only you can (counterparts core --reaffirm).");
        return EXIT.ok;
      }
      io.out(`Sent ${demote} back to ordinary fading, from today.`);
      io.out(`  Why, as recorded: ${reason.trim()}`);
      io.out("  It fades like any other memory now, and the core's lanes will not promote it again.");
      return EXIT.ok;
    } finally {
      counterpart.close();
    }
  }
  const counterpart = openCounterpart(dir, true);
  try {
    for (const line of coreListLines(counterpart)) io.out(line);
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

/**
 * `claims-era` — the old-claims era's switch (2026-10-10; decided by Mike,
 * 2026-10-10, loosely held). With no flags it reads; `--off` deletes the
 * cutoff the curve reads (`store/operational.ts#CLAIMS_ERA_CUTOFF_KEY`), so
 * every claim reads as stored again — old explicit claims read down and old
 * defaults read up or down alike (2026-10-11); `--on` puts back the cutoff
 * first recorded. The READING is what toggles: a memory the floor prune archived
 * while the era was on stays archived (no door un-archives a `pruned` row).
 * Either takes effect at the next nightly pass (the curve's signature carries
 * the cutoff, so every next-change day is recomputed once).
 */
export function claimsEraCommand(dir: string, io: Io, parsed: Parsed, observer: boolean, namedDir: boolean): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const on = parsed.flags["on"] === true;
  const off = parsed.flags["off"] === true;
  if (on && off) {
    io.err("refused: --on and --off are two different things to do. Pass one.");
    return EXIT.usage;
  }
  if ((on || off) && observer) {
    io.err("refused: this console is an observer; it reads and changes nothing. Nothing was changed.");
    return EXIT.refused;
  }
  const counterpart = openCounterpart(dir, observer || (!on && !off));
  try {
    const store = counterpart.store;
    const day = (ms: number): string => localDate(ms, store.zone());
    if (off) {
      store.updateMeta(CLAIMS_ERA_CUTOFF_KEY, () => null);
      io.out("Off: every claim reads as stored again. No claim was rewritten, so the reading comes back exactly.");
      io.out("  A memory let go at the floor while it was on stays archived (readable by id); turning it off does not bring it back.");
      io.out("  It takes effect at the next nightly pass. `counterparts claims-era --on` puts it back.");
      return EXIT.ok;
    }
    if (on) {
      const recorded = store.claimsEra().recorded;
      if (recorded === null) {
        io.err("refused: this store has no recorded cutoff yet; a writable open records it. Nothing was changed.");
        return EXIT.refused;
      }
      store.setMeta(CLAIMS_ERA_CUTOFF_KEY, String(recorded));
      const era = store.claimsEra();
      io.out(
        `On: memories written before ${day(recorded)} are read at today's default for what they are about — ${String(era.affected)} ${era.affected === 1 ? "memory" : "memories"} now${eraSplit(era)}.`,
      );
      io.out("  It takes effect at the next nightly pass. `counterparts claims-era --off` reads every claim as stored again.");
      return EXIT.ok;
    }
    const era = store.claimsEra();
    if (era.cutoff === null) {
      io.out(
        era.recorded === null
          ? "Off: no cutoff recorded yet (a writable open records one). Every claim reads as stored."
          : `Off: every claim reads as stored. \`counterparts claims-era --on\` reads the ones written before ${day(era.recorded)} at today's default again.`,
      );
      return EXIT.ok;
    }
    io.out(
      `On since ${day(era.cutoff)}: ${String(era.affected)} ${era.affected === 1 ? "memory" : "memories"} written before it ${era.affected === 1 ? "is" : "are"} read at today's default for what ${era.affected === 1 ? "it is" : "they are"} about${eraSplit(era)}. No claim was rewritten.`,
    );
    io.out("  Lower: a claim made under the old text, or an old default above today's. Higher: an old default below today's.");
    io.out("  An explicit claim is kept as claimed for the core, memories about the owner or us, said by the owner, protected, and dated ones still ahead or repeating, and wherever it is already at or below the default.");
    io.out("  `counterparts claims-era --off` reads every claim as stored again.");
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}

/** The era's two directions, in a clause (2026-10-11): empty when it reads none. */
function eraSplit(era: { affected: number; down: number; up: number }): string {
  return era.affected === 0 ? "" : ` (${String(era.down)} lower than stored, ${String(era.up)} higher)`;
}

/**
 * `self-page` — the owner's door to the written page (2026-09-18, S1).
 *
 * Four modes on one command, and they are the four questions the owner has:
 * what does it say, what did it used to say, what did version N say, and
 * replace it. Every rule about the write is the core seam's
 * (`self/#revisePage`); this decides nothing but which of the four ran.
 *
 * The store is opened in the CONSOLE's stance rather than always as an
 * observer, because `--write` is a real write. A read under observer works, and
 * a `--write` under observer refuses at the seam, which is where every other
 * write refuses (see the note on `OWNER_OPS`).
 */
export async function selfPageCommand(
  dir: string,
  io: Io,
  parsed: Parsed,
  observer: boolean,
  namedDir: boolean,
  stdin?: RunOptions["stdin"],
): Promise<number> {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const write = parsed.flags["write"] === true;
  const clear = parsed.flags["clear"] === true;
  const restore = parsed.flags["restore"];
  const wantsVersions = parsed.flags["versions"] === true;
  const seq = parsed.flags["version"];
  // ONE MODE PER INVOCATION. Three of these change the page and two read it;
  // a line that names two of them means something the console would have to
  // guess at, and the store it would guess against is the owner's memory.
  const modes = [write, clear, typeof restore === "string", wantsVersions, typeof seq === "string"];
  if (modes.filter(Boolean).length > 1) {
    io.err(
      "refused: --write, --clear, --restore, --versions and --version are five different things to do. Pass one.",
    );
    return EXIT.usage;
  }
  const ifVersionFlag = parsed.flags["if-version"];
  if (ifVersionFlag !== undefined && !write) {
    io.err("refused: --if-version guards a --write. Pass it with one, or leave it out.");
    return EXIT.usage;
  }
  let ifVersion: number | undefined;
  if (typeof ifVersionFlag === "string") {
    // `none` is the value that says "I read no page", so the guard can be used
    // on a first write as well as an amendment.
    ifVersion = ifVersionFlag.trim().toLowerCase() === "none" ? NO_PAGE_VERSION : Number(ifVersionFlag);
    if (!Number.isInteger(ifVersion) || ifVersion < NO_PAGE_VERSION) {
      io.err(
        `refused: --if-version takes the version number a read printed, or 'none' for a page that was not there, not '${ifVersionFlag}'.`,
      );
      return EXIT.usage;
    }
  }

  // THE SHORT VERSION (2026-10-10): a file, read before the store opens like
  // the page. With --file or --stdin it goes beside the page; alone, it is
  // added to the page as it stands.
  const shortFlag = parsed.flags["short"];
  if (shortFlag !== undefined && (!write || typeof shortFlag !== "string")) {
    io.err("refused: --short <file> is the page's short version, and goes with --write.");
    return EXIT.usage;
  }
  let short: string | null = null;
  if (typeof shortFlag === "string") {
    const read = bodyFrom({ file: shortFlag }, () => "");
    if ("error" in read) {
      io.err(`refused: ${read.error}`);
      return read.missing === true ? EXIT.usage : EXIT.failed;
    }
    short = read.body;
  }
  const shortAlone = short !== null && parsed.flags["file"] === undefined && parsed.flags["stdin"] === undefined;

  // THE PAGE IS READ FROM STDIN BEFORE THE STORE OPENS, so a pipe that never
  // closes cannot leave a store open behind it.
  let body: string | null = null;
  if (write && !shortAlone) {
    const from = parsed.flags["file"];
    const wantsStdin = parsed.flags["stdin"] === true;
    if (typeof from === "string" && wantsStdin) {
      io.err("refused: --file and --stdin both name where the page comes from; pass one.");
      return EXIT.usage;
    }
    if (typeof from !== "string" && !wantsStdin) {
      io.err("refused: --write needs the page: --file <path>, or --stdin.");
      return EXIT.usage;
    }
    if (typeof from === "string") {
      const read = bodyFrom({ file: from }, () => "");
      if ("error" in read) {
        io.err(`refused: ${read.error}`);
        // A missing file is a command line that is wrong; one that is there and
        // will not open is the machine failing, and `EXIT.failed` exists for it.
        return read.missing === true ? EXIT.usage : EXIT.failed;
      }
      body = read.body;
    } else {
      if (stdin === undefined) {
        io.err("refused: this console has no standard input to read the page from.");
        return EXIT.usage;
      }
      if (stdin.isTty) {
        io.err(
          "refused: stdin is a terminal. Pipe the page in (cat page.md | counterparts self-page --write --stdin), or use --file <path>.",
        );
        return EXIT.usage;
      }
      body = await stdin.read();
    }
  }

  let counterpart: Counterpart;
  try {
    counterpart = openCounterpart(dir, observer);
  } catch (err) {
    io.err(openRefusalLine(err, dir));
    return EXIT.failed;
  }
  try {
    const cap = counterpart.self.tunables.PAGE_MAX_BYTES;
    const room = counterpart.self.tunables.PAGE_ROOM_BYTES;
    const say = (out: ReturnType<typeof writeLines>): number => {
      for (const line of out.lines) (out.ok ? io.out : io.err)(line);
      return out.ok ? EXIT.ok : EXIT.refused;
    };
    const reason = parsed.flags["reason"];
    const why = (fallback: string): string =>
      typeof reason === "string" && reason.trim().length > 0 ? reason.trim() : fallback;

    if (write && shortAlone) {
      if (counterpart.selfPage() === null) {
        io.err("refused: there is no page to add a short version to. Write the page first (--write --file <path>), with --short beside it.");
        return EXIT.refused;
      }
      return say(
        writeLines(
          counterpart.addPageShort(short ?? "", {
            reason: why("owner added a short version"),
            by: "owner",
            ...(ifVersion === undefined ? {} : { ifVersion }),
          }),
          cap,
          room,
        ),
      );
    }
    if (write) {
      return say(
        writeLines(
          counterpart.revisePage(body ?? "", {
            reason: why("owner edit"),
            by: "owner",
            ...(ifVersion === undefined ? {} : { ifVersion }),
            ...(short === null ? {} : { short }),
          }),
          cap,
          room,
        ),
      );
    }
    if (clear) {
      // The door removal was standing in for. Nothing is destroyed: the body
      // becomes a version, the row stays live with a cleared marker, and the
      // store reads as having no page from the next call on.
      return say(writeLines(counterpart.clearPage({ reason: why("owner cleared the page") }), cap));
    }
    if (typeof restore === "string") {
      const want = Number(restore);
      if (!Number.isInteger(want) || want < 1) {
        io.err(`refused: --restore takes a version seq from 'self-page --versions', not '${restore}'.`);
        return EXIT.usage;
      }
      if (!counterpart.selfPageVersions({ bodies: false }).some((v) => v.seq === want)) {
        io.err(`refused: no version ${want}. 'self-page --versions' lists the ones there are.`);
        return EXIT.usage;
      }
      return say(writeLines(counterpart.restorePage(want, { reason: why(`restored version ${want}`) }), cap));
    }
    if (wantsVersions) {
      for (const line of versionLines(counterpart.selfPageVersions())) io.out(line);
      return EXIT.ok;
    }
    if (typeof seq === "string") {
      const want = Number(seq);
      const found = counterpart.selfPageVersions().find((v) => v.seq === want);
      if (found === undefined) {
        io.err(`refused: no version ${seq}. 'self-page --versions' lists the ones there are.`);
        return EXIT.usage;
      }
      // The header goes to STDERR, so `self-page --version 1 > file` writes the
      // page and nothing else. The owner had to hand-edit it out before, which
      // is half of why `--restore` exists.
      io.err(
        `version ${found.seq} — lived day ${found.day}, ${found.by === null ? "" : `${found.by}: `}${found.reason ?? "(reason unrecorded)"}`,
      );
      for (const line of (found.body ?? "(this version's prose could not be read)").split("\n")) io.out(line);
      return EXIT.ok;
    }
    const page = counterpart.selfPage();
    if (page === null) {
      for (const line of NO_PAGE_LINES) io.out(line);
      return EXIT.ok;
    }
    // COUNTED, not read (m9): printing one number used to read every archived
    // body off disk.
    const lines = pageLines(page, counterpart.self.pageStale(page), counterpart.selfPageVersionCount());
    for (const line of lines) io.out(line);
    return EXIT.ok;
  } finally {
    counterpart.store.close();
  }
}

/** `catch-up`: which store and which configuration, then the run (`catch-up.ts`). */
export async function catchUpEntry(
  parsed: Parsed,
  io: Io,
  env: Record<string, string | undefined>,
  opts: RunOptions,
  named: ConfigChoice | undefined,
  now: () => number,
): Promise<number> {
  const home_ = opts.home ?? homedir();
  const configPath = named === undefined ? defaultConfigPath(home_) : resolve(named.path);
  let config: AdapterConfig;
  let fromFile: string | undefined;
  if (typeof parsed.flags["dir"] === "string") {
    // `--dir` IS A NAME: the store alone, no configuration read beside it.
    config = { dataDir: resolve(parsed.flags["dir"]) };
  } else {
    if (!existsSync(configPath)) {
      io.err(
        `refused: there is no configuration at ${configPath}, so there is no store here to catch up. ` +
          `Run '${BIN.cli} install' first, name the configuration with ${CONFIG_FLAG} <absolute path>, or name a store with --dir <path>.`,
      );
      return EXIT.refused;
    }
    const host = hostConfigFor(configPath);
    if (host.reason === "unreadable") {
      io.err(`refused: ${configPath} is there and will not be understood, so this will not guess which store to write into. --dir <path> names one directly.`);
      return EXIT.refused;
    }
    // The hooks' ceiling default (`config.ts#withBudgetDefault`): the run
    // renders the wake under the ceiling a session start reads it at.
    config = withBudgetDefault({ ...host.config, dataDir: host.config.dataDir ?? join(dirname(configPath), DEFAULT_STORE_DIR) });
    fromFile = configPath;
  }
  const dataDir = config.dataDir ?? "";
  if (dataDir.length === 0 || !storeExists(dataDir)) {
    io.err(`no store at ${dataDir}. Run '${BIN.cli} install' first, or name another store with --dir.`);
    return EXIT.failed;
  }
  if (config.observer === true) {
    io.err("refused: this configuration is an observer's, and a catch-up writes memories.");
    return EXIT.refused;
  }
  // `--dry-run` and `--yes` belong to `--reowe` (review of #435): alone, a
  // typed `catch-up --dry-run` would start a real run that writes memories.
  if (parsed.flags["reowe"] === undefined && (parsed.flags["dry-run"] !== undefined || parsed.flags["yes"] !== undefined)) {
    io.err(`usage: --dry-run and --yes go with --reowe <run>. ${BIN.cli} catch-up alone starts a real run; it has no dry run.`);
    return EXIT.usage;
  }
  if (parsed.flags["reowe"] !== undefined) {
    return await reoweCommand({ config: { ...config, dataDir }, io, now, run: parsed.flags["reowe"], dryRun: parsed.flags["dry-run"] === true, yes: parsed.flags["yes"] === true });
  }
  return await catchUpCommand({
    config: { ...config, dataDir },
    ...(fromFile === undefined ? {} : { configPath: fromFile }),
    env,
    out: (l) => io.out(l),
    err: (l) => io.err(l),
    now,
    ...(opts.catchUpStart === undefined ? {} : { start: opts.catchUpStart }),
  });
}
