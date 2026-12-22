- **A change to something your counterpart already knows is kept as its own memory.** When a plan is called off,
  news is taken back or a problem gets fixed, the write tools and the end-of-session ask (on claude.ai, `remember`)
  now say that the change is worth saving on its own, with its own title, linked to the earlier memory with
  `updates` when its id is at hand. The `updates` field itself now says to name a memory about only that one thing,
  and that a problem fixed is `how: resolved`. Before, a one-line change in a busy day was often never saved, so the earlier
  memory kept reading as if it still held. A change written without a title no longer takes the earlier memory's
  title; a reminder moved to another day keeps its own.
- **A fix stands beside the problem it fixed.** A new `how: "resolved"` (on `remember`, `session_end` and a
  settle) links a fix or an answer to what it resolves without weakening or hiding it: the earlier memory keeps its
  strength, every topic in it stays findable, and recall shows "Since then: <the fix>" in front of it. Its feelings
  stay its own: they are not copied onto the fix. A plan called off is still `changed`, which marks the plan as
  earlier.
- **The night links a fix to the problem it fixed.** When a newer memory answers what an earlier one about that
  one thing left standing, the dream settles them: `resolved` for a fix, `changed` for a plan dropped. When a
  change is then folded into a summary of its week, that summary's line names the earlier memory, so it no longer
  drops out of view without a trace.
- **Going back to 0.4.8 after this release** loses nothing, but older builds read a resolution as an ordinary
  `changed` pair. They label the earlier memory "Earlier (now …)" and hide it in ambient recall beside the fix. Its
  strength is not cut, and it reads as before once this release is back.
