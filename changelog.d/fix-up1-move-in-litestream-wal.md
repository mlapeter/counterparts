- **Hosted: moving a local memory online works with backups on.** The upload used to fail with "Something went
  wrong taking this in" whenever backups were running, because the backup process keeps the online memory's file
  open. The move now waits until backups have let go of the file. Every failure of the move also leaves one line
  in the server's log saying at which step it failed.
