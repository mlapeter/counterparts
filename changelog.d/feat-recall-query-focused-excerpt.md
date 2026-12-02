- **A long memory's excerpt in a facts answer now also shows the part your question reached.** `recall`
  with `mode: "facts"` showed the first 300 characters of each long memory, so an answer that sat
  further down was on the page in name only (the OmniMemEval LoCoMo run found 26 of its 190 misses
  this way). When the question's less common words match a later part of the memory better than its
  opening, the excerpt keeps the opening sentence (up to 100 characters), then " … ", then the part
  that matched, usually from the start of its sentence. It is the same 300 characters. When the words
  match in the opening, or the later part adds only common words, or nothing matches, the excerpt is
  exactly what it was. A journal chapter's excerpt in a facts answer works the same way.
  `counterparts ask --json` shows where the match sits as a new `focus` field on such a result.
  Ambient recall and meaning mode are unchanged.
