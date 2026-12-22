- **Card numbers and Social Security numbers are taken out before a memory is saved.** The filter that removes
  passwords and keys now removes payment card numbers (a known prefix and length and a valid check digit) and US
  Social Security numbers (3-2-4 with dashes; with spaces or unbroken when you call it one), everywhere it already ran.
  Tracking, order, IMEI and other numbers are left alone when the words beside them say what they are. Memories
  already saved are not changed.
- **`remember` and `session_end` say when they removed something.** The answer now carries one sentence, for a
  password or a key too: "A card number was removed before saving; the rest was kept." A card or Social Security number
  in a title is taken out of the title and the memory is kept.
- **The filter reaches fields it missed, for every kind of secret:** what would settle an open item, the title of a
  chapter, dream or reflection, the reason given for a self page change, and why a core memory was kept or retired.
  Long dreams and reflections are filtered before they are cut to length, so no part of a number is left at the end.
