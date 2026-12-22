- **A lab switch for a sourced self page, off by default.** A store that turns it on (`self.sourced_page`) wakes with
  each cited sentence of its page marked with its number, an uncited sentence that states a number, date, result or
  quote marked "[uncited]", and a sentence whose source changed after it was cited marked "since changed".
  `self_page` with `line: n` then opens that sentence's sources whole, and the night's writers are asked to cite or
  scope what is marked. Nothing changes with it off.
- **With the same switch, a pre-send check in Claude Code (opt-in wiring).** Before a message, email, post or gh
  comment goes out, a PreToolUse hook finds what memory says for the factual claims in it and adds those sources,
  word for word, to the model's context, capped at 1,600 bytes. It never holds the send. The `[n; since changed]`
  mark for an uncited sentence now matches on two shared distinctive words instead of three.
