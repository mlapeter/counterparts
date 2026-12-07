### Decided by the P8 lane S builder, 2026-12-06, lightly held (transcript search)

- Decided by the P8 lane S builder, 2026-12-06, lightly held: Claude Code's own transcripts are read only after the
  one-time notice has been shown to the person (a store meta key); before that only Counterparts' own spans are
  indexed. Why: "on by default, with a notice" should not index months of logs nobody was told about.
- Decided by the P8 lane S builder, 2026-12-06, lightly held: a folder counts as "captured" when the span buffer's
  legend (`spans/scopes.json`, which only grows) names it, matched on the canonical path; Claude Code's folder
  directories are opened only when their name is a captured folder's slug, then the file's own `cwd` is checked.
  Why: the legend outlives retention (the session registry and spans do not), and a folder never captured is
  never even opened (a different folder whose slug collides with a captured one has its files' heads read for their `cwd`, and is then refused).
- Decided by the P8 lane S builder, 2026-12-06, lightly held: the plugin builds (the directory's transpiled tree,
  and any copy `runningAsPlugin` names, or a copy launched beside another plugin root) never read Claude Code's
  transcripts, behind one constant, `transcripts-switch.ts#PLUGIN_READS_HOST_TRANSCRIPTS`. Why: rule 1F is open with Mike.
- Decided by the P8 lane S builder, 2026-12-06, lightly held: a session Claude Code's file holds is indexed from it
  only, not also from the spans (the file is fuller); a search question written as words is searched as an OR of
  its terms ranked by bm25, and FTS5 syntax is tried as written first.
- Decided by the P8 lane S builder, 2026-12-06, lightly held: Claude Code's file is read only for a session
  that left a boundary record in this store, as well as the folder rule. Why: a folder captured once and
  later run under observer stance or a project's own configuration would otherwise be read; boundary
  records outlive retention. Cost: history from before the install is not searchable.
- Decided by the P8 lane S builder, 2026-12-06, lightly held: the one-time notice is said only at a prompt
  in a folder Claude Code keeps transcripts for (its directory exists), and claimed once per store.
- Decided by the P8 lane S builder after the review of #961, 2026-12-06, lightly held: an owner's strike excludes
  the stretch of time each struck span held (its session's previous capture to it) from every source, and
  `delete conversation-text` excludes everything said before it; retention's strikes exclude nothing from
  Claude Code's copies, which age out on `transcripts.maxDays` (90). Why: the owner's word must hold where the
  same words live twice; how long Claude Code's copies stay searchable is Mike's call (the 09-23 ruling).
- Decided by the P8 lane S builder after the review of #961, 2026-12-06, lightly held: "this folder" is the
  session's folder exactly, not its subfolders.
