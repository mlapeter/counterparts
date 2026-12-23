/**
 * CLAUDE CODE'S TRANSCRIPTS, WIRED (P8 lane S, 2026-12-06): source (b) as the
 * MCP server's entry point and the worker hand it to `transcripts.ts`, built
 * only when the switch is on (`transcripts.ts#hostTranscripts`) and the
 * one-time notice has been shown, and limited to the folder directories whose
 * names are the slugs of folders this store has captured, so a folder it
 * never captured is never opened (a folder whose slug collides with a captured one has its
 * files' heads read for their `cwd`, which the fence then refuses).
 */
import { CLAUDE_CODE_SOURCE, claudeCodeTranscripts, projectSlug } from "./host-transcripts.js";
import { TRANSCRIPTS_NOTICE_KEY, TRANSCRIPTS_OFF_KEY, hostTranscripts } from "../transcripts-switch.js";
import type { HostAid } from "../transcripts.js";
import type { AdapterConfig } from "../config.js";
import type { InstallRoute } from "../plugin.js";
import type { TranscriptSource } from "../../core/transcripts/index.js";

export { CLAUDE_CODE_SOURCE };

/** The few store reads this needs (meta only). */
export interface MetaReader {
  getMeta(key: string): string | undefined;
}

/**
 * Source (b) for these captured folders, or null: off, or the person has not
 * been told yet. Read at each call, so `counterparts transcripts --off` in
 * another terminal takes effect at the next search. Never throws.
 */
export function claudeCodeHost(opts: {
  readonly config: AdapterConfig;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly route?: InstallRoute;
  readonly transpiled?: boolean;
  readonly store: MetaReader;
  readonly projectsDir: string;
}): (captured: readonly string[], aid?: HostAid) => TranscriptSource | null {
  return (captured, aid) => {
    try {
      const sw = hostTranscripts({
        config: opts.config,
        env: opts.env,
        ...(opts.route === undefined ? {} : { route: opts.route }),
        ...(opts.transpiled === undefined ? {} : { transpiled: opts.transpiled }),
        asked: opts.store.getMeta(TRANSCRIPTS_OFF_KEY),
      });
      if (!sw.on) return null;
      if ((opts.store.getMeta(TRANSCRIPTS_NOTICE_KEY) ?? "").length === 0) return null;
      const slugs = new Set(captured.map(projectSlug));
      return claudeCodeTranscripts({
        projectsDir: opts.projectsDir,
        wantDir: (dir) => slugs.has(dir),
        ...(aid === undefined ? {} : { allowCwd: aid.allowCwd, promptMarks: aid.promptMarks, readPauses: aid.readPauses, ...(aid.heads === undefined ? {} : { heads: aid.heads }) }),
      });
    } catch {
      return null;
    }
  };
}
