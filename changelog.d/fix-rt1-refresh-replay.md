- **Hosted: ChatGPT stays connected.** ChatGPT's connection to app.counterparts.ai could end
  on its own with "Your Counterparts connection has expired": when it sent the same sign-in
  renewal twice (a retry, or two at once), the server read it as a stolen token and ended the
  connection. ChatGPT's renewal token no longer changes on each use, so sending it again is
  harmless (it now lasts 30 days from connecting, then ChatGPT asks you to connect again), and
  for every app a renewal sent again within a minute is answered instead of ending the
  connection. After a minute, a reused renewal still ends it, as before.
