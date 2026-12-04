/**
 * THE CLOUD PLUGIN'S PER-PERSON DOWNLOAD (PLG1, 2026-12-03): `hosted/plugin/counterparts-cloud/` zipped with a
 * new hooks key and this server's address inside, for the person to upload to claude.ai (Customize > Plugins).
 *
 * BEHIND ITS OWN SWITCH, OFF by default: an uploaded plugin syncs to every device on that claude.ai account, so
 * the key travels with it. `AppOptions.hooksPluginDownload` (with the hooks door's own `hooksDoor`), set by the
 * entry point from `HOSTED_HOOKS_PLUGIN_DOWNLOAD=1` (everyone) or `HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY` (only the
 * accounts it names, `pluginAllowlist`). Mike said yes on 12-04 (PLG1-Q1), and since then the image copies
 * `hosted/plugin` (`Dockerfile`); before, it didn't, a second gate.
 *
 * Each download makes a NEW key (labelled "plugin download"), counted against the five; the key is in the zip
 * and nowhere else (the hash in `hooks_keys`). The zip is made in the data root's scratch folder and removed
 * before the answer is sent.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeEmail } from "./accounts.js";
import { zipDirectory } from "./zip.js";

/** The plugin's files, beside this package's `src/`. */
export const CLOUD_PLUGIN_DIR = fileURLToPath(new URL("../plugin/counterparts-cloud/", import.meta.url));
export const CLOUD_PLUGIN_NAME = "counterparts-cloud";

/** Is the plugin here to zip (a checkout, and the image since PLG1-Q1)? */
export function cloudPluginPresent(): boolean {
  return existsSync(join(CLOUD_PLUGIN_DIR, ".claude-plugin", "plugin.json"));
}

/** The plugin, zipped with `key` and `url` inside (each a one-line file the hook reads). */
export function cloudPluginZip(opts: { key: string; url: string; scratchRoot: string }): Buffer {
  mkdirSync(opts.scratchRoot, { recursive: true, mode: 0o700 });
  const scratch = mkdtempSync(join(opts.scratchRoot, "plugin-"));
  try {
    const dir = join(scratch, CLOUD_PLUGIN_NAME);
    cpSync(CLOUD_PLUGIN_DIR, dir, { recursive: true });
    writeFileSync(join(dir, "key"), `${opts.key}\n`, { mode: 0o600 });
    writeFileSync(join(dir, "url"), `${opts.url}\n`, { mode: 0o600 });
    const out = join(scratch, `${CLOUD_PLUGIN_NAME}.zip`);
    zipDirectory(dir, out, CLOUD_PLUGIN_NAME);
    return readFileSync(out);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * PLG1-Q1: who is offered the download. `entries` absent: everyone. Otherwise only an account whose person id is
 * one of them, or whose email is (an entry with an `@`, compared after `normalizeEmail` on both sides, so case
 * never matters). An entry that isn't a plausible email, an empty list, or an account with no email matches
 * nothing: it fails closed.
 */
export function pluginAllowlist(entries: readonly string[] | undefined, emailOf: (personId: string) => string | null): (personId: string) => boolean {
  if (entries === undefined) return () => true;
  const { ids, emails } = allowlistEntries(entries);
  return (personId) => {
    if (ids.has(personId)) return true;
    const email = normalizeEmail(emailOf(personId));
    return email !== null && emails.has(email);
  };
}

/** The allowlist's entries sorted into person ids (32 hex, `accounts.ts#id128`) and normalized emails; anything else is dropped. */
export function allowlistEntries(entries: readonly string[]): { ids: Set<string>; emails: Set<string> } {
  const ids = new Set<string>();
  const emails = new Set<string>();
  for (const raw of entries) {
    const entry = raw.trim();
    if (entry === "") continue;
    if (entry.includes("@")) {
      const email = normalizeEmail(entry);
      if (email !== null) emails.add(email);
    } else if (/^[0-9a-f]{32}$/i.test(entry)) ids.add(entry.toLowerCase());
  }
  return { ids, emails };
}
