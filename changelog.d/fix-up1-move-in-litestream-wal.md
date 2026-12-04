- **Hosted: moving a local memory online works with backups on.** If your online memory had already been
  opened, for example by a chat that connected first, the upload failed with "Something went wrong taking this in".
  The backup process keeps that memory's file open, and the move now waits until backups have let go of it.
  Every failure of the move also leaves one line in the server's log saying at which step it failed.
