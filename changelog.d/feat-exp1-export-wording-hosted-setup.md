- **Export no longer teaches the passphrase on the command line.** `counterparts help` says export makes an
  encrypted copy that asks for a passphrase, and the starter note on taking your memory with you says the same,
  naming `--passphrase-file` for scripts, so the passphrase stays out of shell history. An existing store gets
  the new note once on its next open, unless you changed that note yourself; the old words stay readable as a
  version.
