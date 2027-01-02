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
  reflection in the old words under an id of its own. Both rows then stand there, the rewritten one and its own, and no name
  in the erase reaches the second: it keeps the old words, and the erase is called complete.

## 5. Bringing back what an erase emptied that shouldn't have been

Today: a known difference (CONTRACT 13, 2). A computer erased by its own clock, the delete had been undone in time elsewhere,
and what quoted the memory stays empty there.

A possible way:

1. The erase at the end of the 24 hours notes, for its delete, which rows it emptied or cut, and which part. Ids only.
2. What brings the memory back out of the log (`deletes.ts#bringBack`) also reads what the log says of those rows, and puts
   back only the parts that are still empty.
3. Only where no other delete wants the row empty. That computer can't ask it any more, since those words are gone too: for
   every other memory erased there it would first have to wait until the account has told its own erase of that one. What an
   erase notes now (`delete.named.`, `delete.also.`) says which memories the others may not know; not those they have.
4. The log keeps words for a month. After longer than that the rows would have to come from the account's own copy.

Not built: no words are lost to the person, and 3 is a new road by which the words of another delete could come back.

## 6. Old words said unheard, whose correction is gone

A known limit in CONTRACT (review, 2027-01-02), to be settled before sync has real memories. One computer corrects a
memory and then deletes or erases the correction; another, which heard none of it, says the old words. They are put away
everywhere, there too, with nothing in their place. Passing over erased ones in `isTwin` is no fix: the computers then
differ in some orders. It has to end as the door does on one computer (#1254): once the newer memory is gone, the old
words are a new memory.

Saying them once more is a new memory already where they came by sync (`came-saying.ts#cameSaying`). Where they were said
first the ledger refuses them until #1254 is joined; then `counterpart-deposit.ts#freedOfNewer` and `cameSaying` are one
rule in two places, and its answer that names both (`replacedOf`) has to look at synced memories too.

## 7. Every save reads all that came by sync

Today: `came-saying.ts#cameSaying` compares what is said with every memory another computer sent, without case and spacing, as
the ledger does. Comparing alone took 53 ms for 17,000 invented memories (2027-01-02), and it grows with the memory.

A possible fix: a hash of the words so compared, kept beside the memory in sync's own tables and written as it lands.

To settle first: it is made from somebody's words, so it has to go with their erase and with a wording that is taken out, and
follow every rewording. Each of those needs its test on a real erase.

## 8. Cutting a night where sync is on

Today: where sync is on or was, an erase takes the whole text of a night that says the erased memory. Where it never was, only
the sentences that say it go (`cut-night.ts`). Wanted before people get sync. Whole, because a computer the memory never
reached can't tell which sentences were its, and two computers would keep different texts for good.

The way decided on (2027-01-02):

1. The computer that has the words cuts, and sends the finished text with its `erase`, as that row's new wording. The erase
   names the row, the part and the wording already (`rows`, `parts`, `at`, `by`, `said`).
2. The others take that text as it is and work out nothing.
3. If two computers cut differently, the first in the log stands and the other takes it over, unless the later one leaves less
   standing of a memory the first didn't know. To be judged by whoever builds it.

What a person sees in the 24 hours is each computer's own reading (`Store#asShown`), and may differ there. To keep: the text
that is sent is never the shown one (`test/sync-j-stored-text.test.ts`), what hangs on a reflection's own memory goes with
any cut of it, and a new wording that came in meanwhile is not the one that was cut (`deletes.ts#namesHere`). A card's fact
erased by `person-cards-show clear` is told to nobody, so a night that quotes one goes whole on that computer alone.

MY PAGE is cut already where the words are, and the page as it then stands goes to the others (`page-notes.ts`). On a computer
the memory never reached, the texts of the page that say it go whole (`page-named.ts`), and if the cut page never comes, what
was written since the newest clean text is lost there. Better, and the same function for nights: the one who has the words
names WHERE the sentences stand (row, part, wording, places: start and length), and the other cuts those pieces. Numbers are
no words. To settle when it is built:

1. The text differs between computers, both ways: what stays in a folder is taken out of the copy that goes, and the other
   weaves its own in. So places count in the copy as it first went. The receiving one rebuilds that copy, checks its length,
   finds the sentences there and cuts those from its own text. Where it can't be rebuilt, the text goes whole as now.
2. Two erases on one text: the first cut moves every later place. So each cut made is kept with the text (numbers only) and
   the next is shifted by it, on the sending side too, also where the first was undone elsewhere; what is noted for a second
   memory (`delete.also.`) carries its places. Where one sentence says both, what is left of it is cut.
3. No print in the entry: with the rest of the page known, a guessed sentence could be held against it, and the log would
   keep it after the erase. A text is named by its moment and its length, which also tells the cut copy from the first.
4. The page as it stands is cut through `pageRecut`, so that the next page still follows it, and the cut page lands as the
   same one when its computer comes back.
5. Cut when the erase runs, never at the hold. Places live in the name itself, so that an undo drops them with the rest and a
   page written later is told (`holdsNamingMore`). The same text named twice: both lists together. One that lands after the
   erase has run is cut then.
