/**
 * `counterparts transcripts` (P8 lane S, 2026-12-06): the person's switch for
 * Claude Code's own transcripts, and the search copy's door.
 *
 * - no flag: whether this store reads Claude Code's transcripts, whether the
 *   one-time notice was shown, and what the index holds (counts only);
 * - `--off`: stop reading them (a store meta key every process reads; the
 *   index's copies of them go at the next refresh);
 * - `--on`: read them again (on the npm install; the plugin build never does);
 * - `--drop`: delete the search copy now (it is rebuilt from what the sources
 *   hold; the remedy for a secret the redaction missed).
 */
import { rmSync } from "node:fs";

import { storeExists } from "../../core/store/index.js";
import { localDate } from "../../core/time.js";
import { openTranscriptIndex, transcriptIndexPath } from "../../core/transcripts/search.js";
import { installRoute } from "../plugin.js";
import { TRANSPILED } from "../runtime.js";
import { PLUGIN_READS_HOST_TRANSCRIPTS, TRANSCRIPTS_NOTICE_KEY, TRANSCRIPTS_OFF_KEY } from "../transcripts-switch.js";
import { EXIT, openCounterpart } from "./commands-shared.js";
import type { Io, Parsed } from "./commands-shared.js";

/** The flags, for the console's flag table and help. */
export const TRANSCRIPTS_FLAG_HELP: Record<string, string> = {
  on: "read Claude Code's own transcripts again (npm install only)",
  off: "stop reading Claude Code's own transcripts; their copies leave the search index at its next refresh",
  drop: "delete the transcript search index now (it is rebuilt from what is still there)",
};

export function transcriptsCommand(dir: string, io: Io, parsed: Parsed, observer: boolean, namedDir: boolean, env: Readonly<Record<string, string | undefined>> = process.env): number {
  if (!storeExists(dir)) {
    io.err(`No store at ${dir}. Run 'counterparts init${namedDir ? ` --dir ${dir}` : ""}' to create one.`);
    return EXIT.usage;
  }
  const on = parsed.flags["on"] === true;
  const off = parsed.flags["off"] === true;
  const drop = parsed.flags["drop"] === true;
  if ([on, off, drop].filter(Boolean).length > 1) {
    io.err("refused: --on, --off and --drop are different things to do. Pass one.");
    return EXIT.usage;
  }
  if ((on || off || drop) && observer) {
    io.err("refused: this console is an observer; it reads and changes nothing. Nothing was changed.");
    return EXIT.refused;
  }
  const indexPath = transcriptIndexPath(dir);
  if (drop) {
    try {
      for (const suffix of ["", "-wal", "-shm"]) rmSync(`${indexPath}${suffix}`, { force: true });
    } catch (err) {
      io.err(`failed: the index could not be deleted (${err instanceof Error ? err.message : String(err)}).`);
      return EXIT.failed;
    }
    io.out("Dropped: the transcript search index is deleted. It is rebuilt, from what the sources still hold, after the next session's turn.");
    return EXIT.ok;
  }
  const plugin = TRANSPILED || installRoute(env) !== "npm";
  const counterpart = openCounterpart(dir, observer || (!on && !off));
  try {
    const store = counterpart.store;
    if (off) {
      store.setMeta(TRANSCRIPTS_OFF_KEY, "off");
      io.out("Off: Counterparts no longer reads Claude Code's transcripts. Their copies leave the search index at its next refresh; its own recent conversation stays searchable.");
      io.out("  `counterparts transcripts --on` reads them again.");
      return EXIT.ok;
    }
    if (on) {
      store.updateMeta(TRANSCRIPTS_OFF_KEY, () => null);
      io.out(
        plugin && !PLUGIN_READS_HOST_TRANSCRIPTS
          ? "On, as far as you are concerned: but this copy is the plugin's, and the plugin never reads Claude Code's transcripts. The npm install's does."
          : "On: Counterparts reads Claude Code's transcripts on this computer again, for folders it already remembers. `counterparts transcripts --off` stops it.",
      );
      return EXIT.ok;
    }
    const asked = store.getMeta(TRANSCRIPTS_OFF_KEY) === "off";
    const told = store.getMeta(TRANSCRIPTS_NOTICE_KEY);
    const state =
      plugin && !PLUGIN_READS_HOST_TRANSCRIPTS
        ? "not read (this is the plugin's copy, which never reads them)"
        : asked
          ? "not read (you turned it off; `counterparts transcripts --on` turns it back on)"
          : told === undefined || told.length === 0
            ? "on, not read yet (the notice is shown at the next prompt you type in Claude Code)"
            : `read, for folders this memory already holds, since the notice on ${localDate(Date.parse(told), store.zone())}`;
    io.out(`Claude Code transcripts: ${state}.`);
    const opened = openTranscriptIndex(indexPath, { look: true });
    if (!opened.ok) {
      io.out(
        opened.reason === "fts5-unavailable"
          ? "Search: unavailable (this runtime's SQLite has no FTS5)."
          : opened.reason === "absent"
            ? "Search index: none yet (it is made after a session's turn)."
            : `Search index: could not be opened (${opened.detail}).`,
      );
      return EXIT.ok;
    }
    try {
      const s = opened.index.stats();
      const by = Object.entries(s.bySource).map(([k, n]) => `${k} ${String(n)}`).join(", ");
      io.out(`Search index: ${String(s.sessions)} sessions${by.length > 0 ? ` (${by})` : ""}, ${String(s.turns)} turns, ${(s.bytes / (1024 * 1024)).toFixed(1)} MB at ${indexPath}.`);
    } finally {
      opened.index.close();
    }
    return EXIT.ok;
  } finally {
    counterpart.close();
  }
}
