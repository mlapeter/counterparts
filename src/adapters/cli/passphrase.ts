/**
 * Where an export's passphrase comes from, for `export` and `import` alike
 * (PX1, 2026-12-03): `--passphrase-file <path>` for a script, or a no-echo
 * question at a terminal (asked twice when it is being SET, so a typo doesn't
 * make an archive nobody can open). `export --passphrase <value>` still works
 * and is read by the caller; it is discouraged, because a value on the command
 * line lands in shell history and in every `ps`.
 *
 * The value is returned and nowhere else: never printed, never put in an error.
 */
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

import { EXIT } from "./commands-shared.js";
import type { Io } from "./commands-shared.js";
import { askHidden, isInteractive, isPromptAborted } from "./ui.js";

export interface PassphraseAsk {
  /** What the passphrase is for, in the question: "for <file>" or "to encrypt this export". */
  readonly question: string;
  /** Said when nothing can be asked and no file was named. */
  readonly noSource: string;
  /** Ask a second time and require the same answer (setting one, not using one). */
  readonly confirm?: boolean;
}

/**
 * The passphrase, or the exit code of a refusal already said. `EXIT.ok` with
 * "Stopped" is an empty answer or Esc at the question.
 */
export async function passphraseFor(
  fileFlag: string | boolean | undefined,
  ask: PassphraseAsk,
  io: Io,
  env: Record<string, string | undefined>,
): Promise<string | number> {
  if (typeof fileFlag === "string") {
    const path = resolve(fileFlag);
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      io.err(`refused: there is no passphrase file to read at ${path}. Nothing has changed.`);
      return EXIT.refused;
    }
    // Loose-first: said, not refused. Windows has no modes to read.
    if (process.platform !== "win32") {
      const mode = statSync(path).mode & 0o777;
      if ((mode & 0o077) !== 0) {
        io.err(`note: ${path} can be read by other users of this machine (mode ${mode.toString(8)}); chmod 600 it.`);
      }
    }
    // One line ending, as `echo` and an editor leave it; nothing else is trimmed.
    const value = text.replace(/\r?\n$/, "");
    if (value.length === 0) {
      io.err(`refused: the passphrase file ${path} is empty. Nothing has changed.`);
      return EXIT.refused;
    }
    return value;
  }
  // The bin wires a no-echo reader even on a pipe: asking there would read
  // the script's stdin, or wait for it forever.
  if (!isInteractive(io, env)) {
    io.err(ask.noSource);
    return EXIT.refused;
  }
  try {
    const value = await askHidden(io, `Passphrase ${ask.question} (not shown as you type; Esc stops): `);
    if (value.length === 0) {
      io.out("Stopped. Nothing has changed.");
      return EXIT.ok;
    }
    if (ask.confirm === true) {
      const again = await askHidden(io, "The same passphrase again: ");
      if (again !== value) {
        io.err("refused: the two passphrases differ. Nothing has changed.");
        return EXIT.refused;
      }
    }
    return value;
  } catch (err) {
    if (!isPromptAborted(err)) throw err;
    io.err(`refused: the passphrase couldn't be read here (${err.message}). Pass --passphrase-file <path> instead. Nothing has changed.`);
    return EXIT.refused;
  }
}
