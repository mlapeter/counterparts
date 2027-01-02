- **A folder you turned off stays off however its path is written.** On Windows, and on a Mac where Counterparts runs on
  Node rather than Bun, the setting was looked up letter for letter. Windows and most Macs take `c:\work` and `C:\Work`
  for one folder, so if a session gave the path in other letters than the setting did, a folder set to off, paused or
  observer was treated as on: what was said there was recorded and could become memories. Editors often write a small
  drive letter, so on Windows this could happen without typing anything unusual. It also held for a folder on a network
  share on Windows (`\\server\...`): its setting was saved and then not read. Your settings need no change; where
  one folder has two entries from before, the more private one holds. If you turned a folder off on one of these, look for memories from it:
  `counterparts ask "since 2026-12-01" --full` lists them with the folder each was learned in (pick your own date; `--page 2`
  for more), and `counterparts remove <id>` deletes one. Linux wasn't affected.
