- **The /try/ demo says what a change does.** After you change something, it no longer says the old version is gone: that
  stays on file, marked replaced, until you ask it to forget.
- **Undoing a forget in the /try/ demo brings back everything it took.** Forgetting a memory also forgets its earlier
  versions; undo now brings those back with it, still marked replaced or corrected. Forget it again and they all go.
- **Online, a memory setting that can't be read is said in plain words.** The `scope` tool no longer names a file on our
  server or a console command, and we get a line in our log.
- **Online, a plan saved twice takes one place in "Coming up".** The briefing names the next plan instead; both are still
  counted, and `recall "coming up"` lists both.
