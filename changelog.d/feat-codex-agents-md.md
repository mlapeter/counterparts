- **Codex uses the memory from the first chat.** `counterparts connect --host codex` now also adds a short marked note to
  Codex's own instructions file (`~/.codex/AGENTS.md`), telling it to look things up at the start of a chat and to save
  what lasts. Before, Codex saved nothing in our tests until its hooks were approved. If you already connected Codex, run
  the command once more. `counterparts disconnect --host codex` takes the note out again, and `counterparts doctor` says if
  it is missing.
