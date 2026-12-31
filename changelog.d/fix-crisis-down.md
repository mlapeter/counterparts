- **The /try/ demo notices when its crisis check fails.** A check that errors or times out used to look like a clean
  "nothing to flag". Now it is recorded as failed, logged as an error and counted in the operator's error digest. The
  operator gets an email when it fails three times in a row or keeps failing for five minutes. The visitor is still
  answered, but saving pauses in that conversation until three of their messages pass with a working check. Hosted only.
