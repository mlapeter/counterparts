/**
 * Doctor's `Transcripts` line (P8 lane S, 2026-12-06): whether this copy reads
 * Claude Code's own transcripts, whether the person was told, what the search
 * index holds, and the way off. Never red: an off switch is a choice, and a
 * runtime with no FTS5 is amber with the fact. Counts and paths only.
 */
import { openTranscriptIndex, transcriptIndexPath } from "../../core/transcripts/search.js";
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
  const host = sw.on
    ? told.length === 0
      ? "Claude Code transcripts on, not read yet (the notice is shown at the next prompt typed in Claude Code)"
      : `Claude Code transcripts read here, for folders this memory holds, since ${localDate(Date.parse(told), store.zone())}`
    : `Claude Code transcripts ${WHY[sw.why] ?? "not read"}`;
  const where = input.config.transcripts?.everywhere === true ? "every folder that is on" : "each session's own folder";
  const opened = openTranscriptIndex(transcriptIndexPath(input.dir), { look: true });
  if (!opened.ok && opened.reason === "absent") {
    return [finding("transcripts", "green", "Transcripts", `${host}; no search index yet (made after a session's turn); a search sees ${where}`, sw.on ? `To stop reading Claude Code's transcripts: ${TRANSCRIPTS_OFF_COMMAND}` : "", { on: sw.on, why: sw.why, told: told.length > 0, available: true, sessions: 0 })];
  }
  if (!opened.ok) {
    return [
      finding(
        "transcripts",
        "amber",
        "Transcripts",
        `${host}; search unavailable (${opened.reason === "fts5-unavailable" ? "this runtime's SQLite has no FTS5" : opened.detail})`,
        opened.reason === "fts5-unavailable" ? "Nothing to do: recall answers \"search unavailable\"; memory itself is unaffected" : "Delete the index with `counterparts transcripts --drop`; it is rebuilt",
        { on: sw.on, why: sw.why, told: told.length > 0, available: false },
      ),
    ];
  }
  try {
    const s = opened.index.stats();
    return [
      finding(
        "transcripts",
        "green",
        "Transcripts",
        `${host}; search index ${String(s.sessions)} sessions, ${String(s.turns)} turns, ${(s.bytes / (1024 * 1024)).toFixed(1)} MB, local only; a search sees ${where}`,
        sw.on ? `To stop reading Claude Code's transcripts: ${TRANSCRIPTS_OFF_COMMAND}` : "",
        { on: sw.on, why: sw.why, told: told.length > 0, available: true, sessions: s.sessions, turns: s.turns, bytes: s.bytes },
      ),
    ];
  } finally {
    opened.index.close();
  }
}
