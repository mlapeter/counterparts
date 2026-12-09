- **The dashboard no longer keeps a core busy while a tab is open.** On a 13,000-memory store with a
  session writing every 5 seconds, the dashboard server used about 89% of a core; now it uses about 10%.
  When the store moves, only the tab on screen is re-read, and other tabs catch up when you open them.
  Each view's reads and its answer are kept until the store changes, so a quiet poll does no work.
  `/api/health` is about a quarter of its old size.
