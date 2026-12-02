- **Hosted: ChatGPT's sign-in finishes.** Pressing Allow for ChatGPT sent you to a fresh Allow page,
  over and over: it asks for `openid` as well as `memory`, and the server waited for an answer about
  `openid` that the page never gave. Allow now grants `memory` and declines anything else asked for,
  so ChatGPT gets its code and connects, with `memory` access and nothing more. If an app ever asks
  for something Allow still can't settle, you see a page saying it can't connect instead of a loop.
