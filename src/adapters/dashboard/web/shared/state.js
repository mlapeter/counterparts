/* The little state more than one module reads. Nothing is cached between
   loads: every panel is a pure function of one JSON view, because the whole
   point of render-time resolution is that a memory removed a minute ago stops
   resolving on the next request. */

/** Which tab is showing, which have been built once, and which the store has
 *  moved under since they were last drawn (DB3: only the tab on screen is
 *  re-read when the store moves; another is re-read when it is shown). */
export const tabs = { current: "home", loaded: {}, stale: {} };

/** The pulse's bookkeeping: the newest event seen, and the cheap shape of the
 *  store (`/api/meta`'s rows + day) so a poll can notice a deposit that left no
 *  trace in the event log. `fingerprint` is null until `/api/meta` answers. */
export const live = { lastSeq: 0, fingerprint: null };
