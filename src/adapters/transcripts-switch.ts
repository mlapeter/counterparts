/**
 * TRANSCRIPT SEARCH'S SWITCH, KEYS AND WORDS (P8 lane S, 2026-12-06): the light
 * half of `transcripts.ts`, which re-exports it. Here so the hook, doctor and
 * the console read the switch without importing the sources and the fence
 * (each import edge to those moves modules between the plugin bundle's shared
 * chunks). No reads of its own but one `existsSync` and, since lane S2, the
 * few small settings files Claude Code's cleanup period is read from.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { transcriptIndexPath } from "../core/transcripts/index.js";
import type { AdapterConfig } from "./config.js";
import type { InstallRoute } from "./plugin.js";
import { TRANSPILED } from "./runtime.js";

/**
 * THE ONE SWITCH for the plugin builds (the directory's transpiled tree, the
 * marketplace's core flavor, the single binary run as the plugin): false, so
 * no plugin copy reads `~/.claude/projects` whatever its configuration says,
 * until rule 1F is settled with Mike. Flip it here and nowhere else.
 */
export const PLUGIN_READS_HOST_TRANSCRIPTS = false;

/** `COUNTERPARTS_TRANSCRIPTS=off` (or 0, false, no) where Counterparts runs: Claude Code's transcripts are not read. */
export const TRANSCRIPTS_ENV = "COUNTERPARTS_TRANSCRIPTS";
/** Store meta: `off` when the person said so (`counterparts transcripts --off`). */
export const TRANSCRIPTS_OFF_KEY = "adapter.transcripts.claude-code";
/** Store meta: the ISO time the one-time notice was shown. Until then nothing reads Claude Code's files. */
export const TRANSCRIPTS_NOTICE_KEY = "adapter.transcripts.notice";

/** Store meta: the epoch ms of `counterparts delete conversation-text`; nothing said before it is searched again, from any source. */
export const TRANSCRIPTS_DELETED_KEY = "adapter.transcripts.deleted-before";

/** The command that turns it off, as the notice and doctor say it. */
export const TRANSCRIPTS_OFF_COMMAND = "counterparts transcripts --off";

/**
 * THE ONE-TIME NOTICE, for the person (the hook's `systemMessage`, at the
 * first prompt a person types after this version). Says what is read, that
 * it stays here, the this-folder rule and its setting, and the way off.
 */
export const TRANSCRIPTS_NOTICE =
  "Counterparts now also searches this computer's Claude Code transcripts (~/.claude/projects) when your Claude looks something up, for folders it already remembers. It reads them here and keeps a search copy beside your memory, for as long as Claude Code keeps the transcript. Counterparts sends them nowhere itself, but what a search finds goes into your Claude's context, which is sent to the model provider like the rest of the conversation. A search sees only the project it runs in: its git repository with its worktrees, or else that folder alone (to search every folder, set \"transcripts\": {\"everywhere\": true} in claude-code.json). To turn it off: " +
  `\`${TRANSCRIPTS_OFF_COMMAND}\`.`;

/** The check-before-advising line (§4) as the wake says it, above Still open, where a source has been read. */
export const CHECK_LOG_WAKE_LINE =
  "Before reporting the state of open work or recommending a step, check the log since it was last updated: recall mode \"transcripts\" searches past sessions' words here.";

/** Why Claude Code's transcripts are, or are not, read here. */
export type HostTranscriptsWhy = "on" | "plugin-build" | "observer" | "env-off" | "config-off" | "asked-off";

/**
 * Whether this copy reads Claude Code's own transcripts. Reads no file: the
 * caller hands what it has (`asked`: the store's `TRANSCRIPTS_OFF_KEY`, when a
 * store is open). Pure.
 */
export function hostTranscripts(input: {
  readonly config: AdapterConfig;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly route?: InstallRoute;
  readonly transpiled?: boolean;
  readonly asked?: string | undefined;
}): { readonly on: boolean; readonly why: HostTranscriptsWhy } {
  const plugin = (input.transpiled ?? TRANSPILED) || input.route === "plugin" || input.route === "either";
  if (plugin && !PLUGIN_READS_HOST_TRANSCRIPTS) return { on: false, why: "plugin-build" };
  if (input.config.observer === true) return { on: false, why: "observer" };
  const env = (input.env[TRANSCRIPTS_ENV] ?? "").trim().toLowerCase();
  if (env === "off" || env === "0" || env === "false" || env === "no") return { on: false, why: "env-off" };
  if (input.config.transcripts?.claudeCode === false) return { on: false, why: "config-off" };
  if (input.asked === "off") return { on: false, why: "asked-off" };
  return { on: true, why: "on" };
}


/** Is there an index file at all (a source has been read here)? One stat. */
export function transcriptIndexExists(dataDir: string): boolean {
  try {
    return existsSync(transcriptIndexPath(dataDir));
  } catch {
    return false;
  }
}

/**
 * CLAUDE CODE'S OWN DEFAULT for `cleanupPeriodDays` when no settings file sets
 * it: 30 days (code.claude.com/docs/en/claude-directory, "Cleaned up
 * automatically", read 12-07: "The default is 30 days and the minimum is 1").
 * Claude Code's number, not ours: the index keeps a transcript exactly as long
 * as Claude Code keeps it (Mike, 12-07).
 */
export const CLAUDE_CODE_CLEANUP_DEFAULT_DAYS = 30;

/** Where Claude Code keeps its user settings and transcripts: `$CLAUDE_CONFIG_DIR`, else `~/.claude`. */
export function claudeCodeHome(env: Readonly<Record<string, string | undefined>>, home: string): string {
  const configured = (env["CLAUDE_CONFIG_DIR"] ?? "").trim();
  return configured.length > 0 ? configured : join(home, ".claude");
}

/** Where Claude Code keeps its transcripts: `$CLAUDE_CONFIG_DIR/projects`, else `~/.claude/projects`. Entry points only. */
export function claudeCodeProjectsDir(env: Readonly<Record<string, string | undefined>>, home: string): string {
  return join(claudeCodeHome(env, home), "projects");
}

/** Claude Code's directory name for a folder: every character but a letter or digit becomes `-`. Pure. */
export function projectSlug(folder: string): string {
  return folder.replace(/[^a-zA-Z0-9]/g, "-");
}

/** The managed settings files, by platform (Claude Code's settings docs): the highest level. */
export function managedSettingsPaths(platform: string = process.platform): string[] {
  if (platform === "darwin") return ["/Library/Application Support/ClaudeCode/managed-settings.json"];
  if (platform === "win32") return ["C:\\Program Files\\ClaudeCode\\managed-settings.json"];
  return ["/etc/claude-code/managed-settings.json"];
}

/**
 * HOW LONG CLAUDE CODE KEEPS ITS TRANSCRIPTS (lane S2, Mike 12-07): its
 * `cleanupPeriodDays`, from the highest settings level that sets a valid one
 * (managed, then the user's `settings.json`), else Claude Code's own default.
 * A project's own settings are not read: the transcripts of every project sit
 * in one directory, and a project file says how that project's sessions run,
 * not how the user's machine cleans. A value Claude Code would refuse (not a
 * whole number of at least 1) is skipped, as it would be. `where` says which
 * file decided, or "default". Reads two small files; never throws.
 */
export function claudeCodeCleanupDays(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
  opts: { readonly managed?: readonly string[] } = {},
): { readonly days: number; readonly where: string } {
  const files = [...(opts.managed ?? managedSettingsPaths()), join(claudeCodeHome(env, home), "settings.json")];
  for (const file of files) {
    try {
      if (!existsSync(file)) continue;
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      const v = (parsed as Record<string, unknown>)["cleanupPeriodDays"];
      if (typeof v === "number" && Number.isInteger(v) && v >= 1) return { days: v, where: file };
    } catch {
      /* a file that will not read sets nothing */
    }
  }
  return { days: CLAUDE_CODE_CLEANUP_DEFAULT_DAYS, where: "default" };
}
