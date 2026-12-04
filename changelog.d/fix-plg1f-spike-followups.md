- **The cloud plugin's wake fits claude.ai's limit (a test, not released).** A hook's output over about 10,000
  characters reaches Claude only as a short preview, so hosted now fits the wake to 9,000 bytes: it trims the
  least important parts first and never refuses. The clock, today's reminders, the start of the self page and
  what's coming up stay longest. Anything it leaves out isn't marked as shown, and the plugin refuses an
  oversized answer itself. Tests show the plugin never sends the prompt, Claude's reply or the transcript.
