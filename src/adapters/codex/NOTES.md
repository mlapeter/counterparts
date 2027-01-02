# `adapters/codex/` — what the build learned

## 2026-11-09 — CX2, the first build

- **Shapes copied from the probe, not the docs.** The 11-09 probe (CX1 §0b, a temp `CODEX_HOME`, Codex 0.167,
  `gpt-6.1-sol`) gave the rollout's record kinds and the provenance metadata the reader classifies by:
  `content_item_metadata[].provenance` is `{type: "user"}` for typed text, `{type: "harness", hook: true}` for a
  hook's context (developer role) or a Stop hook's reason coming home (user role, `<hook_prompt …>`), and
  `{type: "harness", hook: false}` for Codex's own blocks. Classifying by provenance, not by text, keeps the reader
  out of the frame-matching Claude Code's reader needed.
- **`session_meta.model` is null** on 0.167; `turn_context.model` and the hook payload's `model` carry it. CX1 §1's
  table implied the session meta would.
- **`originator`** reads `codex-tui` for the TUI and `codex_exec` for `codex exec`, so `exec` is the unattended
  session (no person to read a line).
- **Trust is positional**: `[hooks.state."<hooks.json>:<event_snake>:<group>:<handler>"] trusted_hash = …`. Hence
  "append last, update in place, remove only ours", and a disconnect that warns when a group sat after ours.
- **Codex's `additionalContextLimit` is in tokens** (codex-rs `protocol/src/hooks.rs`: "Unset uses 2,500 tokens;
  `0` disables spilling"), and is part of the trust hash, so changing it re-asks the person.
- **Stdout that looks like JSON and does not parse fails the hook** (codex-rs `hooks/src/events/common.rs`): the
  envelope prints one whole object or nothing, never a mix.
- **The plugin names itself "Claude Code"** at `initialize` (codex-plugin-cc `scripts/lib/app-server.mjs`,
  `DEFAULT_CLIENT_INFO`) and spawns `codex app-server` with `env: process.env`: hence the two stand-down signals.
  The TUI's managed daemon may not carry a spawning shell's environment, which is why the originator is the
  fallback; a daemon started from a shell inside Claude Code would stand every later session down (unmeasured).
- **The library/entry split.** The adapter (`adapter.ts`) imports only shared leaves; `bin/hook.ts` borrows Claude
  Code's config, scope and session-scope readers and its embedder, as `mcp/bin/serve.ts` already borrows Claude
  Code's doctor. Copying those readers would have been two rules for "which file, which directory".
- **Hermetic tests run the entry in-process** (`runCodexHook`, with an injected spawner so no real worker runs over a
  temp store) and once as a real process (SessionStart, which starts no worker).

## 2026-11-17 — folded, then unfolded the same day

- To fit the plugin bundle's file margins (core 490, the directory's hard 512), the modules here and `cli/codex.ts`
  were folded into `bin/hook.ts` and `cli/wire.ts` (00bb1d66). #844 then bundled the directory flavor's JavaScript
  (271 files), so the fold's reason went away and it was reverted: same modules, same behaviour, the hook at the
  same path. Core went to 498 and its margin to 510 (`test/plugin-bundle.test.ts`): core ships through our
  marketplace, which has no file limit.

## 2026-12-07 — a pause holds in capture (PC1)

Same rule as Claude Code (claude-code CONTRACT G22a, NOTES 2026-12-07): the prompt hook
writes an on-marker in an on folder, and the reader tags each `response_item` message
with provenance `user` as a typed prompt's start, keyed by `promptKey` of its text. That
the prompt hook's `prompt` equals the rollout's `input_text` was NOT measured; a
mismatch refuses an on turn and is counted as `refusedPrompts` on the boundary row.

## 2027-01-01 — the note in `AGENTS.md`

The first real Codex run (0.180, our 0.4.18, an invented person, a throwaway store) found that Codex saved nothing in
9 of 9 chats while the hooks waited for approval. Giving it the SessionStart wake as developer text changed nothing, and
neither did a better `CODEX_INSTRUCTIONS`: asked to quote them, Codex said it had been given none. The same words in `AGENTS.md`
worked at once. So `connect` writes a marked block there and `disconnect` takes it out.

- Two `recall`s, because "short, metric, no bullets" was saved and then not found by a question about garlic.
- Codex reads `AGENTS.override.md` alone when it has words in it, so the note follows it there.
- Measured with the file in the project folder, where Codex reads the same kind of file; not yet from `~/.codex`.
- Not measured: approved hooks. The Stop ask may save too, and then a chat may hold the same fact twice.
- The same with Codex's default permissions: it called `recall` and `remember` in a non-interactive run without asking.
- The review found that `readText` took any unreadable file for an absent one and wrote over it, and that the rename replaced a
  linked file with a plain one. Both were true of `hooks.json` and `config.toml` too; all four paths are now read exactly or refused.
