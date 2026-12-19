- **Door, gate, alarm, keypad, garage and backup codes are stripped with their digits.** The credentials
  filter already took "the door code is 4821"; it now also takes a backup code, digits in groups
  ("7731-22"), a code after a `#` ("gate code is #1234"), several backup codes in a row, and the code
  said before its name ("4821 is the door code"). Area codes, zip codes, error and promo codes, phone
  numbers, dates and plain numbers are kept as before. Memories already saved are not changed.
