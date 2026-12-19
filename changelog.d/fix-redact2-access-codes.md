- **Door, lock, lockbox, gate, alarm, keypad, garage and backup codes are stripped with their digits.** The
  credentials filter already took "the door code is 4821"; it now also takes a backup code, digits in groups
  ("7731-22"), a code after a `#` ("gate code is #1234"), a list of backup codes (by spaces, commas, "are",
  or one a line, bulleted or numbered), and the code said before its name ("4821 is the door code.").
  Area codes, zip codes, error and promo codes, phone numbers and plain numbers are kept, and so is a date
  or a range of years after a code word ("door code 2026-12-19"); a lone four-digit code is taken even when
  it reads as a year ("backup code 2026"), as before. Memories already saved are not changed; older
  conversation text and the last exchange read back redacted, and the transcript search index when a
  session is indexed again.
