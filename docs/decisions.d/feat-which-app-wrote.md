### Decided by the which-app-wrote builder, 2026-12-26, lightly held

- Which app wrote a dream, a reflection or the self page is kept as a `wrote.<when>.<what>.<id>` meta row
  (`mcp/wrote.ts`), as the build log is, not as an event. An event would be swept or need a latch, and 0.4.12, after a
  rollback, would list it in its activity feed under a raw name. A meta row is permanent and in no feed or count of
  either build.
- It is written by the memory server, the one place that knows the app's name, at the end of the call, from the core's
  own events, so every road to a write is covered. The `counterparts` command leaves none.
