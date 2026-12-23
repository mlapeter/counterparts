- **Person cards, shown when you name someone (an experiment, off by default).** With
  `counterparts person-cards-show named`, the first time a session's prompt names someone who has a
  card, the model is given up to three facts about them (the nearest to what you just said first) and
  up to three memories to open, about 500 bytes a person and two people a turn. Once a session per
  person, only on prompts a person typed, and only in room nothing else used. Nothing told in
  confidence or with a condition is shown, and being shown doesn't strengthen a memory. Claude Code
  and Codex; the claude.ai connector has no per-prompt moment, so nothing shows there.
- **A card's facts are on the card and nowhere else.** Whatever the switch says, ordinary recall, the
  recall tool's searches and the start of a session leave them out; the memories they were written
  from are found as always. Opening one by its id asks what the card asks, so a fact hidden by a
  later confidence isn't found by its id either.
