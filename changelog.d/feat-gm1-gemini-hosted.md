- **Hosted: Gemini can connect.** Adding `https://app.counterparts.ai/mcp` as a custom app in Gemini
  (or in Gemini's Developer Mode, or gemini-cli) should now get through sign-in: after you press Allow, the
  page hands you back to the app in a way Chrome doesn't block when Google's sign-in relay passes you on,
  an app that asks only for sign-in details (`openid profile email`) or for nothing is offered your memory
  on the Allow page, and an app that registers asking for a client secret is registered without one, as every
  app here is. Not yet tried with Gemini itself; ChatGPT, claude.ai and Claude Code sign in as before.
