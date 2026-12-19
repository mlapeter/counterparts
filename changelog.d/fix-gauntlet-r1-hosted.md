- **Wake names the AI that called it.** On ChatGPT, wake told the model its host was `claude-ai` (the hosted door's own
  name for the one place every AI on an account shares), and ChatGPT repeated it to the person. Wake's `host` now says
  `chatgpt` for ChatGPT's sign-in (or its `openai-mcp` client), `gemini` for Gemini, `claude-ai` otherwise; the scope,
  the sessions and the nights are unchanged. Hosted only.
- **The account page notices the connection.** The setup page, left open while the person clicked Allow in ChatGPT
  (or claude.ai, Gemini), said "No AI is connected right now" through every later step: "Done, next" only moves the
  wizard, and nothing re-read the page. It now asks `/account/connected` when the tab comes back into view, on "Done,
  next", and every 5 seconds while in view (30 minutes at most), and reloads once to FIN1's "Connected to ChatGPT ✓"
  page. Home, once the AI has made a tool call and nothing is kept yet, says "ChatGPT is connected" and "Nothing kept
  yet…" instead of "say hi". Hosted only.
- **The ChatGPT steps match ChatGPT's screens.** Step 1 names ChatGPT's **Add** button (the "+" signs on that page add
  other plugins), says in one calm sentence what the red "Custom MCP servers introduce risk" box is, and names the
  "Continue to Counterparts" window. Step 2 gives the whole way to Custom instructions (your name, Settings >
  Personalization, scroll, Edit), says to paste below what's already there, and says above the block that it is
  written for ChatGPT, not for you. The claude.ai steps are unchanged. Hosted only.
- **A ChatGPT account reads ChatGPT, not Claude.** On an account whose only AI is ChatGPT (or Gemini), the account
  page's delete words name it where they named Claude, and claude.ai's plugin offer sits in a closed "Use claude.ai
  too?" fold. The beta privacy note is unchanged. Hosted's starter note on built-in memory names no one AI, for new
  accounts (an account that exists keeps its words). Claude accounts read as before.
- **The dashboard's "I" is your counterpart.** The Memories tab said "I'm Claude" on every account, ChatGPT's included;
  it now says "I'm your counterpart" everywhere, one counterpart across every AI, until a name is picked together.
- **Already signed in.** Someone already signed in who clicks Sign up lands on their account page (or Home) with a
  line saying so (the account page also names the email). Mid-connect sign-ins go on as before.
