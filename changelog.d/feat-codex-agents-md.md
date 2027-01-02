- **Codex is told to use the memory from the first chat.** `counterparts connect --host codex` now also adds a short marked note to
  Codex's own instructions file (`~/.codex/AGENTS.md`), telling it to look things up at the start of a chat and to save
  what lasts. Before, Codex saved nothing in our tests while its hooks weren't approved. If you already connected Codex, run
  the command once more. `counterparts disconnect --host codex` takes the note out again, and `counterparts doctor` says if
  it is missing.
- **`connect --host codex` leaves Codex's files alone when it can't read one.** It could write a new file over one it had no
  permission to read, and it replaced a linked file with a plain copy. It now stops and says which file, and edits the file
  behind a link.
