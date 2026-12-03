- **An encrypted export can be read back.** `counterparts import` now takes a
  `counterparts export --passphrase` copy (the folder, or the .cpx file in it, known by its
  first bytes rather than its name), asks for the passphrase without showing it, and puts the
  memory in place as any import does. A script passes `--passphrase-file <path>`; the
  passphrase is never taken on the command line. A wrong passphrase is refused in one sentence
  (exit 1) with nothing changed, and nothing decrypted is left on disk.
- **Export asks for its passphrase too.** At a terminal, `counterparts export --out <dir>` asks
  for a passphrase twice without showing it; a script passes `--passphrase-file <path>`.
  `--passphrase <value>` still works but is discouraged, since it stays in shell history.
