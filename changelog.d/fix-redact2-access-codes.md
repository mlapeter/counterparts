- **Door, lock, lockbox, gate, alarm, keypad, garage and backup codes are stripped with their digits.** The
  credentials filter already took "the door code is 4821"; it now also takes a backup code, digits in groups
  ("7731-22"), a code after a `#` ("gate code is #1234"), the code said before its name ("4821 is the door
  code."), and a list of codes after a plural "codes" or a colon and a line break (by spaces, commas, "are",
  or one a line, bulleted or numbered; codes of one shape, up to 64 codes or lines, and a longer list keeps
  the rest). A singular code takes its one code: "door code 4821, 1500 people came" keeps the 1500. Area
  codes, zip codes, error and promo codes are kept, and so are a date or a range of years after a code word
  ("door code 2026-12-19"), and a number or phone number that is not the code. A lone four-digit code is
  taken even when it reads as a year ("backup code 2026"), as before. Memories already saved are not
  changed; older conversation text and the last exchange read back redacted, and the transcript search
  index when a session is indexed again.
