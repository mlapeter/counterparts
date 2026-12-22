- **Card numbers and Social Security numbers are taken out before a memory is saved.** The filter that removes
  passwords and keys now removes payment card numbers (a known prefix and length and a valid check digit) and US
  Social Security numbers (3-2-4 with dashes or spaces, or nine digits you call one), everywhere it already ran.
  Tracking, order, IMEI and other numbers are left alone when the words beside them say what they are. Memories
  already saved are not changed.
- **`remember` says when it removed something.** Its answer now carries one sentence, for a password or a key too:
  "A card number was removed before saving; the rest was kept."
