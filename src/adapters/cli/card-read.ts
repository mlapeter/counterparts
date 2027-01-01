/**
 * `counterparts dream --card "<name>"` (2026-12-29): one person's card read in
 * full, now, instead of waiting for a night to reach them.
 *
 * The same child and the same door as the night's full read
 * (`claude-code/night-run.ts#cardRead`, `core/dream/cards.ts#askCardFull`): a
 * `claude -p` allowed one tool, the dream tool's `cards` phase, which skims
 * every memory of theirs, opens the ones it chooses and writes the whole card.
 * This process waits in the foreground and prints what changed. It is recorded
 * as a night's cards are, under a run of its own, so `dream --undo-cards` takes
 * it back.
 */
import { randomBytes } from "node:crypto";

import type { Counterpart } from "../../core/counterpart.js";
import { seatAsk } from "../../core/counterpart.js";
import type { Seat } from "../../core/counterpart.js";
import { cardsNightOf } from "../../core/dream/index.js";
import { OWNER_CARD_ID, cardsWriting, readPersonCard } from "../../core/person-card.js";
import { cardRead, claudeCodeSeat, openNightCounterpart } from "../claude-code/night-run.js";
import type { NightAnswer } from "../claude-code/night-run.js";
import { TUNABLES } from "../config.js";
import type { AdapterConfig } from "../config.js";
import { foldersOn, scopesPath } from "../scopes.js";
import { EXIT } from "./commands-shared.js";
import type { Io } from "./commands-shared.js";
import { BIN } from "./install.js";

export interface CardReadCommandInput {
  readonly config: AdapterConfig & { readonly dataDir: string };
  /** The configuration file the child's memory server reads, when one was. */
  readonly configPath?: string;
  readonly env: Record<string, string | undefined>;
  readonly io: Io;
  readonly now: () => number;
  /** Who, as typed: a name, another name of theirs, an id, or "owner". */
  readonly name: string;
  /** TESTS ONLY: who answers; absent, a real `claude -p`. */
  readonly seat?: Seat<NightAnswer>;
  /** TESTS ONLY: how the store opens (a test's clock). */
  readonly open?: () => Counterpart;
}

export async function cardReadCommand(input: CardReadCommandInput): Promise<number> {
  const { config, io } = input;
  const open = input.open ?? ((): Counterpart => openNightCounterpart(config, undefined, input.configPath));
  let person: { readonly id: string; readonly name: string };
  const c = open();
  try {
    if (cardsWriting(c.store) !== "on") {
      io.err(`refused: person cards are switched off for this store. '${BIN.cli} dream --cards on' turns them on. Nothing was read.`);
      return EXIT.refused;
    }
    if (input.configPath !== undefined && input.configPath.length > 0) c.fenceNight(foldersOn(scopesPath(input.configPath)));
    const found = c.dreams.cardPersonNamed(input.name);
    if (found.length !== 1) {
      io.err(
        found.length === 0
          ? `refused: nobody a card could be for is called "${input.name}" here. '${BIN.cli} person-cards-show' lists who has one. Nothing was read.`
          : `refused: "${input.name}" is ${String(found.length)} people here: ${found.map((p) => `${p.name} (${p.id})`).join(", ")}. Pass the id of the one you mean. Nothing was read.`,
      );
      return EXIT.refused;
    }
    person = found[0] as { id: string; name: string };
    if (person.id !== OWNER_CARD_ID && c.store.memoriesNaming(person.id).length === 0) {
      io.err(`refused: no memory names ${person.name} yet, so there is nothing to write a card from. Nothing was read.`);
      return EXIT.refused;
    }
    if (c.dreams.cardHidden(person.id)) {
      io.err(`refused: ${person.name}'s card is hidden, and nothing is read for a hidden card. '${BIN.cli} person-cards-show unhide "${person.name}"' brings it back. Nothing was read.`);
      return EXIT.refused;
    }
    if (c.dreams.nightRunUnderWay() || c.dreams.cardsAskBusy()) {
      io.err("refused: a night, or another read, is writing cards on this store right now, and two at once would take each other's turn. Try again in a few minutes. Nothing was read.");
      return EXIT.refused;
    }
    // What no longer stands comes off every card first, as a night does it.
    c.dreams.cardsDue();
  } finally {
    c.close();
  }
  const run = `card_${randomBytes(6).toString("hex")}`;
  const session = `card-${run}`;
  const seat =
    input.seat ??
    claudeCodeSeat({ config, open, now: input.now, baseEnv: input.env, ...(input.configPath === undefined ? {} : { configPath: input.configPath }) });
  io.out(`Reading everything told of ${person.name} and writing their card: a windowless claude -p allowed one tool, the dream tool. This takes a few minutes.`);
  const line = await cardRead(
    open,
    seat,
    (prompt) => seatAsk("card", { prompt, run, session, scope: config.dataDir, limits: { turns: TUNABLES.NIGHT_CARD_READ_MAX_TURNS, ms: TUNABLES.NIGHT_CARD_READ_MS } }),
    session,
    person,
  );
  const after = open();
  try {
    // Its turn is over, however it ended: the next read, or the night, need not wait for it.
    after.dreams.cardsAskDrop(run);
    const did = cardsNightOf(after.store, run, person.id);
    if (did === null) {
      const why = line.skipped !== undefined ? (line.skipped === "no-claude" ? "claude is not on your PATH" : `the child did not start (${line.skipped})`) : line.timedOut === true ? "it ran out of time" : `the child ended without writing the card (exit ${String(line.code)})`;
      io.err(`Nothing was written: ${why}. The card is as it was, and a night will read ${person.name} in full in its turn.`);
      return EXIT.failed;
    }
    const text = (id: string): string => (after.store.row(id)?.body ?? "").replace(/\s+/gu, " ").trim() || id;
    io.out(`${person.name}'s card${did.full ? ", read in full" : ""}: ${String(did.on.length)} on, ${String(did.off.length)} off, ${String(did.kept)} kept${did.stayed === 0 ? "" : ` (${String(did.stayed)} of them in your own words, which the read left out and which stay)`}.${did.crowded === 0 ? "" : ` ${String(did.crowded)} of those off were in your own words: the card had no room for them.`}`);
    for (const id of did.on) io.out(`  + ${text(id)}`);
    for (const id of did.off) io.out(`  - ${text(id)}`);
    if (did.refused > 0) io.out(`  Refused (${String(did.refused)}): ${did.why}`);
    const card = readPersonCard(after.store, person.id);
    if (card !== null && card.facts.length > 0) {
      io.out("The card now, in its order:");
      card.facts.forEach((f, i) => io.out(`  ${String(i + 1)}. ${f.text.replace(/\s+/gu, " ").trim()}`));
    }
    io.out(`  Take it back: ${BIN.cli} dream --undo-cards ${run}`);
    return EXIT.ok;
  } finally {
    after.close();
  }
}
