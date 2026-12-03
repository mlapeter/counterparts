- **The tool schemas are plain enough for Gemini.** Every field now has one type: a date, a
  repeat or "when it happened" is dropped on a revision with `"none"` instead of `null`, feelings,
  feelings-now and traits are lists of strings, and every list names what it holds. Gemini's
  function declarations refuse the old shapes, and one refused tool fails them all. `null` and the
  object form of a feeling or trait are still read from clients that send them.
