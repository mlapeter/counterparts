- **Hosted: ChatGPT's sign-in finishes.** Pressing Allow for ChatGPT sent you to a fresh Allow page,
  over and over: it asks for `openid` as well as `memory`, and the server waited for an answer about
  `openid` that the page never gave. Allow now grants `memory` and declines anything else asked for,
  so ChatGPT gets its code and connects, with `memory` access and nothing more. A later token refresh
  that asks for `openid` again gets `memory` rather than an error, so the connection doesn't drop an
  hour in. If an app ever asks for something Allow still can't settle, the sign-in ends and the app is told
  so, instead of a loop.
