- **VS Code and other local apps start a chat with your memory.** An app that runs
  Counterparts as a local MCP server, other than Claude Code, Codex, Cursor and Claude
  Desktop, now gets the `wake` tool, and is told to call it first in every chat. Until now it
  got the memory tools and no start, so each chat began not knowing you. Its tools and
  answers no longer mention Claude.
- **What changes if you already used Counterparts in such an app:** what its chats save is
  now filed under one place shared by these apps (`local-app:`) instead of the open folder,
  and every tool takes the chat's session id. Memories already saved stay where they are, and
  a folder you turned off, paused or set to observer stays that way.
