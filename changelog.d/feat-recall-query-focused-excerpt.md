- **A long memory's excerpt in a facts answer now shows the part your question reached.** `recall`
  with `mode: "facts"` showed the first 300 characters of each long memory, so an answer that sat
  further down was on the page in name only (the OmniMemEval LoCoMo run found 26 of its 190 misses
  this way). When the question's words match a later part of the memory better than its opening,
  the excerpt now opens there, usually at the start of that sentence, with "…" on each side that
  was cut. It is the same 300 characters. When the words match in the opening, or match nothing,
  the excerpt is exactly what it was. A journal chapter's excerpt in a facts answer moves the same
  way. `counterparts ask --json` shows where the match sits as a new `focus` field on a moved
  result. Ambient recall and meaning mode are unchanged.
