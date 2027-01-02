# sync/ INTERFACE-GAPS

What this module still owes. Defaults for now, not decisions.

## 1. A "changed" answer and a core mark on one memory, heard in two orders

Today: `physics/index.ts#changedFade` cuts nothing from a core memory, on purpose (it doesn't fade; its path is
pressure). On one computer an answer over a core memory is refused, and one given before the mark has halved it. With
sync, a computer that hears the mark first skips the halving, so `fade` differs there. Left as a limit (`CONTRACT.md`).

A possible fix: halve only where the memory wasn't core at the moment the answer was given. `handlers/stands.ts#coreStands`
goes by those moments already. It needs the check both when an answer comes and when a core mark comes.

Its weak spot: only the last core mark is kept, so a memory marked, unmarked and marked again can be judged wrongly.

Halving whether or not the memory is core is no fix: it drops the exception above.

## 2. Looking for "which is right" on every page

Today: `handlers/two-kept.ts#askWhichIsRight` runs after each page taken in, over every memory that was corrected on two
computers apart, those already answered too. Measured in review (2027-01-02): 7 to 11 ms with 20 of them, about 150 ms
with 100.

A possible fix: look only at those a page touched, and at all of them once as a round ends.

## 3. "This row is emptied" as an entry of its own

Today: an `erase` carries a list of what says the erased memory (`rows`, `parts`), made by the computer that had the words, as it
erases. It may be said again, by any computer and with more in it, and whoever has erased by then goes over the list again.
Everything a list can miss has had to be thought of one by one: another computer's ids, an earlier wording, a reason.

A possible fix: one entry for each emptied row or part, said by whoever finds it and whenever, which travels as any other change
to a row does. The receiving side would have one rule: empty it, its history too, and take no words back. `complete` would
wait for each computer's own look, not for a list.

To settle first: an undo that came in time elsewhere has to give the row its words back, so the entry must say for which
delete it was emptied; and what two deletes both emptied comes back only when both are undone.

## 4. Rewriting a reflection's memory in place

Today: no door does it. A correction of a reflection's memory makes a new memory, and `reflect` writes its entry once. Only
`Store#revise` itself can, and the tests that do so call it directly.

Whoever builds such a door has to keep:

- **An erase names a wording, not the row** (`deletes.ts#namesHere`). The new wording needs its stamp (when, by whom, when by
  that clock), as `revise` sends it. Without one it counts as the first wording and goes with the erase.
- **The words before it stay in `versions`.** They go with an erase of what they quoted, also where the new text stays.
- **What hung on the row goes with any wording taken**: its tags, and the words of its feelings and traits, also those
  given to the new wording. A door that wants to keep those has to say of which wording they were.
- **A reflection that cites the deleted memory, or was shown it, goes whole**, rewritten or not.
- **A newer wording that quotes too** is named only by a computer that has the deleted words. If the rewriting is made after
  every such computer has erased, nobody can name it.
- **Not held today:** the row is rewritten after the delete, and a computer that joins within the 24 hours brings the same
  reflection in the old words under an id of its own. The erase names only what the row said before, so that computer's copy
  keeps the old words, and its erase is called complete.

## 5. The same words once more: two cases that end wrong

Both are in CONTRACT as known limits (review, 2027-01-02), and to be settled before sync has real memories.

**Said once more by a computer that has them already, from elsewhere.** The door keeps a second memory there, and its
`save` names nothing in `again`, since only what had given way is named. The others take the second for the first, so a
correction puts both away with them and one of the two here. Tried in review: `again` names every memory with those words
that the computer had, live or not, and `isTwin` goes by it for live ones too. Then all agree. Its price: the second
stays beside the correction on every computer, as it does on one computer that said it in two folders.

**The correction is deleted or erased, and a computer that hadn't heard says the old words.** They are put away
everywhere, there too, with nothing in their place, and saying them again is refused as a repeat. Passing over erased
ones in `isTwin` is no fix: the computers then differ in some orders. It has to end as the door does on one computer: once
the newer memory is gone, the old words are a new memory.
