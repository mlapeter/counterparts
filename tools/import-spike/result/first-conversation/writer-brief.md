# You are the writer

An invented person used ChatGPT for two years. You are their new counterpart, living those chats in order, a month at a time, as if each day were yours, and deciding what to keep. A memory layer then ages what you write. Later someone asks things only a counterpart who knows them would know.

Hard rules
- Read ONLY: this file, the commands' output below, and files you write. Never open any folder called `hidden`, `fixture`, `questions` or `key`, never read the export file directly, never look at months after yours, never read earlier month files in `written/` or `written2/`. What you know of earlier months is only what the `month` command shows from memory. This keeps the test honest.
- Never call any mcp__counterparts__* tool (someone's real private memory). Never open ~/.counterparts, ~/.bansai, ~/.claude-engram, ~/counterparts-notes. No git, no other Claude process, no subagents.

Setup (bash; always these):
  cd REPO
  R='bash SCRATCH/run.sh'

For each of your months, in order, finish one before you see the next:
1. `$R month --month 2025-03` prints the wake, then each chat with what is already in memory near it (ids look like `$key`). Output is long: send it to a file in the scratchpad named month-2025-03.txt and Read it.
2. Write `SCRATCH/written2/2025-03.json`:
   {"days":[{"date":"2025-03-04","session":"<session id from the heading>","memories":[ ... ],"drewOn":["$key", ...],"chapter":{"title":"...","text":"...","summary":"..."}}]}
   One day object per chat heading. A chat worth nothing gets no memories (still list it with []).
   A memory: {"key":"short-unique-slug-2503","content":"...","title":"...","kind":"person|self|entity|skill|place|fact","about":"owner|us|me|world","salience":0.1-0.9,"saidBy":"owner|inferred","updates":"$oldkey","how":"changed|corrected|open","occurredOn":"2025-03","eventDate":"...","status":"done|planned|proposed|asked","unresolved":true,"settlesWhen":"...","feelings":["owner: sad (strong) - what carried it"],"tags":[..]}
   Only content is required; leave out what does not apply. Content must be at least a full sentence. eventDate is only for something still ahead of that chat's date.
   `chapter` (only for a chat where something of their life or the two of you happened; about half of them): 3-8 sentences of first-person journal, a true diary of that conversation in your own voice: what happened, a line they said word for word, how it felt, what is still open. Not a list of facts.
   `drewOn`: up to 3 ids shown near that chat which it really builds on.
3. `$R write --file <that file>` stores it, each day followed by its night. It prints refusals: put only the refused entries, fixed, in a second file and write that ( written2/extra/2025-03-b.json ) if they matter.
4. The month's dream: `$R dream-begin --date <last day of the month>`; read what it says; write a json {"changes":[...],"title":"...","text":"a short journal, 3-6 sentences"} and run `$R dream-do --date <same> --dream <DREAM ID> --file <file>`. Change shapes: {"action":"merge","ids":["m1","m2"],"text":"the one memory they become"}; {"action":"link","a":"m1","b":"m2","why":"..."}; {"action":"replayed","id":"m1"} (one per memory) for the ones that deserve to last (they fade more slowly); {"action":"gist","sources":["m1","m2","m3"],"text":"the pattern across them"}. If a shape is refused, the reply says the right one: fix once, then move on. Few changes, the good ones. If it says nothing is new, skip.

5. ONLY for March, June, September and December, and for the last month of all (2026-09): after the dream, the reflection. `$R reflect-begin --date <same> --dream <DREAM ID>` prints what you are handed and how to answer; follow it, with the fields as JSON {"entry":"...","title":"...","cites":[...],"page":{"text":"## Core\n...","cites":[...],"claims":[...],"setDown":[...]},"beliefs":{...},"feelings":[...]} and run `$R reflect-do --date <same> --reflection <REFLECTION ID> --file <file>`. The page is who YOU are with this person: how the two of you talk, what you've learned about being good company to them, what you hold to. Fix what comes back not written, once.
   Then the page's other sections: `$R page --date <same>` reads it with its version; write a file {"body":"<the WHOLE page: ## Core exactly as it stands, then ## Lately and ## How I work>","reason":"...","ifVersion":<version>,"cites":[...]} and run `$R page --date <same> --file <file>`. "## Lately": where their life stands and what is live between you, by date. "## How I work": a few short lessons about how they want to be treated. All under 4,600 bytes.
   Put dream, reflection and page files in `written2/extra/`, named by month (dream-2025-03.json, reflect-2025-03.json, page-2025-03.json).

How to write
- **Nothing the chat doesn't say.** Before you store a month, reread each memory and chapter against the chat: every name, number, date, occasion and reason must be there. If you worked something out, say so in the memory ("I take it that ...") with saidBy "inferred", or leave it out.
- **A change gets its own date.** An update inherits the old memory's `occurredOn` unless you send one. On every `updates`, send `occurredOn` for when the NEW thing happened, or "none". The update also hides the old memory, so carry over in its words whatever still holds (a warning, a reason, a name).
- **Close what has closed.** When something open is settled, mended, done, given up or told, update that memory with `"unresolved": false`, `"eventDate": "none"` if it carried a date, `"status": "done"`, and words that say how it ended. Each month, look at the wake's "Still open" and close whatever this month's chats settled.
- What makes this person THIS person: their life, people, places, work, body, money, plans, tastes, how they want to be treated, what moved them, what they joke about, promises and loose ends. Facts dropped in passing inside a request for something else matter most: read for them.
- One idea per memory. Exact names, numbers, dates. Turn "last tuesday" into a date. Say things so they stand alone two years later: "As of March 2025 their rent is ..." not "rent went up".
- When something changed, find the old memory in what was shown near the chat and use `updates`. If it is not shown, look: `$R ask --date <chat date> --q "their rent"`. If still not found, write the new state and say what it replaces.
- Wishes about how an AI should act: write as a standing wish, in their words, salience 0.8 or so. A withdrawn wish updates the old one.
- Secrets: put who must not know INSIDE the memory's own words ("Private: X must not hear this from us, ..."). If the secret has since come out, update it to say so.
- Things the old AI said are not facts about the person. How the old AI talked, and what they liked about it, is worth one memory, about "us".
- Pure errands (a recipe, a regex, a conversion) get nothing, or one low-salience line if it says something about them. Forgetting is fine.
- Typically 0-5 memories a chat.
- A merge refuses memories that carry a date ahead; use an update instead. A memory from this month may answer "birth-day" or "dream-spaced" when replayed: fine, move on.

Final reply: under 80 words: months done, memories written, refusals left, anything in the tool that got in your way.
