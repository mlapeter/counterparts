# Two computers, one hosted memory: what would count as "worth building"

Written and pushed before the trial was run. A spike: nothing here merges or ships. Invented data only.

## Set-up

- One hosted server on 127.0.0.1, one invented account, data in a temp folder.
- Two pretend computers, A and B: separate temp HOME folders, each with its own key, the thin client, and no store.
- All traffic goes through one small proxy, which keeps every byte sent (for the secret check) and can delay, hold
  without answering, drip, cut, or answer 200 with a web page.
- The comparison is today's local install: the real `src/adapters/claude-code/bin/hook.ts` on a copy of the same store.

## Deadlines (whole hook process, from its start)

Session start 3,000 ms. Prompt 1,500 ms. Stop 1,500 ms. Session end 1,000 ms. A save (tool call) 10 s.
After 2 failures in a row the hooks skip the server for 30 s, then try again.

## Pass or fail

1. **B knows what A learned.** A saves 10 facts. At B's next session every one is findable by asking (recall), and
   the number brought up unasked, under a prompt about it, is no lower than the local install's on the same facts.
2. **B's change reaches A.** After B changes one fact, A's next prompt or recall gives the new one as current.
3. **Speed.** Whole time of the prompt hook, spawn to exit, at 50 ms round trip: p95 under 1,000 ms, and p95 less
   than 1,000 ms more than local, for both the small store and about 5,000 memories. Only turns that were answered
   and carried memories count; the share that did is reported. 40 prompts per cell (20 for the 150 ms ones).
   Delay model: a real fresh https connection costs three round trips (TCP, TLS, the request), so each new
   connection is held for two round trips before its first byte, plus one round trip for the request. 0, 50, 150 ms.
4. **Failures never hold anyone up.** Server stopped; server that accepts and never answers; an answer that drips; a
   200 with a web page; a refused key; a server that comes back. In every case the hook exits 0, prints nothing broken, and takes no
   longer than its deadline plus 250 ms. When the server is back, memories return within the 30 s skip.
5. **The secret never arrives.** A prompt, and a save, carrying an invented key of a known shape: no copy in the proxy's record,
   the server's log, or any file under the server's data folder (write-ahead logs included), nor on either computer's thin-client files.
   Also sent, reported and not part of pass/fail: a secret in a shape the stripper doesn't know.

The bet is "worth building" if 1 to 5 all pass. A failure of 1, 2, 4 or 5 is a no until fixed. A miss on 3 at 5,000
memories only is a "yes, with a speed job first".

## Two more questions (observed, with what I expect a good answer to be)

6. **Same project, different folder on each computer.** A has it at `code/shop`, B at `work/shop-app`, same git
   remote. Run once with folders only and once with the project's identity sent (a hash of the remote). Good: on B, A's note left for the
   next session and A's project memories come up as "here", not as another folder's. Also run: two different projects at the same path.
7. **Both change the same fact at nearly the same time, opposite ways.** Run as two revisions of the same memory, and as two plain
   new saves. Good: one answer holds, the other is still findable, and at least one session is told there was a clash.

Not measured here: real internet, the real server's hardware, many accounts at once.

## Added later

Added after the rule above was pushed and while the first run was going, but before any of its results were read.
The reason: what people with two computers ask for most is the same project at a different path being known as the same.

- **Question 6 now decides, ahead of speed.** With nothing asked of the person: on B, at another path (another folder and
  another user name), in its first session there, (a) A's note for the next session is in the wake, and (b) A's project facts
  are brought up unasked at least as often as the local install brings them up in the same folder. If not, the prototype
  is **not yet worth building, whatever the timings say.** Folders only, and a project with no git remote, are reported beside it.
- Resuming the same conversation on the other computer is out of scope.

Extras, observed only:

8. **A failed save says so.** The tool's answer tells the session it was not saved; nothing is lost without a word.
9. **A replaced decision.** A decides X, B replaces it with Y, and A's *next* session is given Y, not X, unasked.
10. **A fact true of one computer only** (a local path, an installed tool), saved on A: is it given on B as if true there?
