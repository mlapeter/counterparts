- **A new handoff is no longer cleared by the same call.** A session that sent `session_end` a new
  `handoff` plus `retireHandoff` naming its own current handoff ("the old note is done, here's the
  new one") lost the new note: the write revises the session's handoff in place, keeping its id, and
  the retire then cleared that id. The folder was left with no handoff. That id now comes back
  `kept` ("This call's handoff replaced it already; nothing retired."); any other ids in the list
  still retire, and a retire with no `handoff` in the call works as before. The Stop ask and the
  `retireHandoff` field now say a new `handoff` replaces your own, and that `retireHandoff` is for
  others' finished handoffs, or yours when you send no new one.
