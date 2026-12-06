- **Export no longer teaches the passphrase on the command line.** `counterparts help` says export makes an
  encrypted copy that asks for a passphrase, and the starter note on taking your memory with you says the same,
  naming `--passphrase-file` for scripts, so the passphrase stays out of shell history. An existing store gets
  the new note once on its next open, unless you changed that note yourself; the old words stay readable as a
  version.
- **Hosted: the claude.ai instructions block is the site's newer one.** When you say "my memory" or ask what
  Claude remembers, it checks Counterparts as well as its built-in memory and says which one an answer came from.
- **Hosted: Gemini's steps say where to allow the tools.** A new step sends you to Gemini's connectors page to set
  each Counterparts tool to Always allow (except Delete a memory), and "Say hi" mentions @Counterparts, since
  Gemini doesn't reach for it on its own yet.
