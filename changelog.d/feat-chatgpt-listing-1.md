- **OpenAI's domain check.** `/.well-known/openai-apps-challenge` answers the token in `HOSTED_OPENAI_APPS_CHALLENGE`
  as plain text, exactly and never cached, for GET and HEAD. Unset or blank, the path is a 404 as before. Hosted only.
