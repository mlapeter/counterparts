### Decided by the P2 builder, 2026-12-17, lightly held (the writer tier)

- Decided by the P2 builder, 2026-12-17, lightly held: a smaller writer is keyed on a tier the install declares,
  `"writer": {"tier": "small"}` (or a host's `--writer-tier`), never on a model name sniffed at runtime. Why: the
  model is unknown when `tools/list` is served, and on hosted not known at all.
- Decided by the P2 builder, 2026-12-17, lightly held: the `small` words are today's words plus one appended block,
  on Claude Code and Codex only; Desktop's chat and claude.ai (hosted) keep theirs. Why: one source can't drift into
  two copies, `standard` stays byte-identical, and claude.ai's list has no room and no way to key a tier.
