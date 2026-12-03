- **Ending a repeat on a rescheduled reminder now says so.** When a repeating reminder had
  been moved to a new date, and a later change sent `recurring: "none"` to the id from before
  the move, the repeat ended but the reply didn't mention it. Now the reply says which repeat
  ended and how to keep it, the same as when the change uses the newest id.
