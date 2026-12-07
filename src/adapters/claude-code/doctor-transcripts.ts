/**
 * Doctor's `Transcripts` line (P8 lane S, 2026-12-06): whether this copy reads
 * Claude Code's own transcripts, whether the person was told, what the search
 * index holds, and the way off. Never red: an off switch is a choice, and a
 * runtime with no FTS5 is amber with the fact. Counts and paths only.
 */
import { existsSync } from "node:fs";

import { ftsAvailable, transcriptIndexCounts, transcriptIndexPath } from "../../core/transcripts/index.js";
import { promptMarksSinceIn } from "../../core/remember/index.js";
import type { Store } from "../../core/store/index.js";
import { localDate } from "../../core/time.js";
import type { AdapterConfig } from "../config.js";
import type { InstallRoute } from "../plugin.js";
import { TRANSCRIPTS_NOTICE_KEY, TRANSCRIPTS_OFF_COMMAND, TRANSCRIPTS_OFF_KEY, hostTranscripts } from "../transcripts-switch.js";
import { finding } from "./doctor-finding.js";
import type { Finding } from "./doctor-finding.js";

const WHY: Record<string, string> = {
  "plugin-build": "not read: this is the plugin's copy, which never reads them",
  observer: "not read: this configuration is an observer",
  "env-off": "not read: COUNTERPARTS_TRANSCRIPTS is off where this runs",
  "config-off": "not read: \"transcripts\": {\"claudeCode\": false} in the configuration",
  "asked-off": "not read: turned off (`counterparts transcripts --on` turns it back on)",
};

export function transcriptsFindings(
  input: { readonly config: AdapterConfig; readonly dir: string; readonly install?: InstallRoute; readonly env?: Readonly<Record<string, string | undefined>> },
  store: Pick<Store, "getMeta" | "zone">,
): Finding[] {
  const sw = hostTranscripts({
    config: input.config,
    env: input.env ?? process.env,
    ...(input.install === undefined ? {} : { route: input.install }),
    asked: store.getMeta(TRANSCRIPTS_OFF_KEY),
  });
  const told = store.getMeta(TRANSCRIPTS_NOTICE_KEY) ?? "";
  // FROM THIS VERSION ON (lane S3): a session is searched only where PC1's
  // on-markers vouch for its prompts, so the day this store began writing them
  // is the day search covers sessions from. Never a 1970 date: none yet, or a
  // file that would not read, is said in words.
  const since = promptMarksSinceIn(input.dir);
  const from =
    since === null
      ? "search covers sessions from this version on (from the first prompt typed in a folder that is on)"
      : since <= 0
        ? "search covers sessions from this version on (the day it began could not be read)"
        : `search covers sessions from this version on (from ${localDate(since, store.zone())})`;
  const host = sw.on
    ? told.length === 0
      ? "Claude Code transcripts on, not read yet (the notice is shown at the next prompt typed in Claude Code)"
      : `Claude Code transcripts read here, for folders this memory holds, since ${localDate(Date.parse(told), store.zone())}; ${from}`
    : `Claude Code transcripts ${WHY[sw.why] ?? "not read"}`;
  const where = input.config.transcripts?.everywhere === true ? "every folder that is on" : "each session's own folder";
  const path = transcriptIndexPath(input.dir);
  const counts = transcriptIndexCounts(path);
  const fix = sw.on ? `To stop reading Claude Code's transcripts: ${TRANSCRIPTS_OFF_COMMAND}` : "";
  if (!ftsAvailable()) {
    return [
      finding("transcripts", "amber", "Transcripts", `${host}; search unavailable (this runtime's SQLite has no FTS5)`, "Nothing to do: recall answers \"search unavailable\"; memory itself is unaffected", { on: sw.on, why: sw.why, told: told.length > 0, available: false }),
    ];
  }
  if (counts === null) {
    return [
      finding(
        "transcripts",
        "green",
        "Transcripts",
        `${host}; ${existsSync(path) ? "the search index could not be read now" : "no search index yet (made after a session's turn)"}; a search sees ${where}`,
        fix,
        { on: sw.on, why: sw.why, told: told.length > 0, available: true, sessions: 0, ...(since === null || since <= 0 ? {} : { from: localDate(since, store.zone()) }) },
      ),
    ];
  }
  return [
    finding(
      "transcripts",
      "green",
      "Transcripts",
      `${host}; search index ${String(counts.sessions)} sessions, ${String(counts.turns)} turns, ${(counts.bytes / (1024 * 1024)).toFixed(1)} MB, local only; a search sees ${where}`,
      fix,
      { on: sw.on, why: sw.why, told: told.length > 0, available: true, sessions: counts.sessions, turns: counts.turns, bytes: counts.bytes, ...(since === null || since <= 0 ? {} : { from: localDate(since, store.zone()) }) },
    ),
  ];
}
