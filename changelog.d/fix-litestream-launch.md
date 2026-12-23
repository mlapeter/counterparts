- **A hosted server stays up when its backup program can't be started.** A failed launch of Litestream ended the whole
  server. It now counts as an exit: tried again with growing waits, one log line when it begins and one when it's over,
  and `/readyz` says backups are down until it runs. A server still never starts without it. Hosted only.
