- **`COUNTERPARTS_OBSERVER=1` makes the hooks observers too.** The variable stood the memory
  server down and the hooks did not read it, so a folder that set only the variable still had
  its sessions captured and credited. Now the wake arrives and nothing is recorded, as with an
  observer configuration or `counterparts scope --observer`. Codex's hooks read it the same way.
  `counterparts scope <dir>` says when the variable in that shell is what makes a folder observer.
