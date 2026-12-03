- **"Between" reads the whole range.** "Between Dec 01, 2025, and Mar 15, 2026" was read as
  December 1 alone: a comma before "and" broke the range. And months or years as ends ("between
  August 2025 and February 2026", "between March and May", "from March through May", "between
  2024 and 2025") were read as the first month alone. Both now run from the first day of the first
  end to the last day of the second, across a year end too. A month with no year takes the year
  a date alone would ("between March and May" asked in February is last year's).
