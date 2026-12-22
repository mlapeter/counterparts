- **OpenAI's domain check.** `/.well-known/openai-apps-challenge` answers the token in `HOSTED_OPENAI_APPS_CHALLENGE`
  as plain text, exactly and never cached, for GET and HEAD. Unset or blank, the path is a 404 as before. Hosted only.
- **Signing in with a code, while connecting an AI, is in view.** The folded "Have an invite code?" is now a box named
  "Password or invite code" with its own "Continue", below "Email me a link", which stays first and is all most people
  need. The plain sign-in page is unchanged. Hosted only.
