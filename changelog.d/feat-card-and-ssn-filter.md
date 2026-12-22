- **Card numbers and Social Security numbers are taken out before a memory is saved.** This catches the usual
  ways of writing them, not every one. The filter that removes passwords and keys now removes payment card numbers
  (a known prefix and length and a valid check digit) and US Social Security numbers (3-2-4 with dashes; with spaces or unbroken when you call it one), everywhere it already ran.
  Tracking, order, IMEI and other numbers are left alone when the words beside them say what they are. Memories
  already saved are not changed.
- **`remember` and `session_end` say when they removed something.** The answer now carries one sentence, for a
  password or a key too: "A card number was removed before saving; the rest was kept." A card or Social Security number
  in a title is taken out of the title and the memory is kept.
- **Tightens the filter on the fields beside a memory's text**, for every kind of secret.
