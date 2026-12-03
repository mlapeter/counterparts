- **Hosted: the operator hears about errors.** Sign-in errors and server errors are counted by kind only (what
  failed and where, never who or what was sent), with no third-party service. With `HOSTED_ALERT_EMAIL` set, one
  digest email goes each day that had errors, and an email goes at once when one kind of error happens 20 times
  within an hour (`HOSTED_ERROR_ALERT_PER_HOUR` changes that).
