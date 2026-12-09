/* ───────────────────────────────────────────────────────────────────────────
   The dashboard's one entry module. No dependencies, no bundler, no network
   beyond this origin. Every panel is a pure function of one JSON view; nothing
   is cached between loads, because the whole point of render-time resolution
   is that a memory removed a minute ago stops resolving on the next request.

   Where things live: `README.md` beside this file.
   ─────────────────────────────────────────────────────────────────────────── */
import { api, fail } from "./shared/api.js";
import { $ } from "./shared/dom.js";
import { HOST, showsTab } from "./shared/host.js";
import { mountModal } from "./shared/modal.js";
import { live, tabs } from "./shared/state.js";
import { PAGE, PAGES, TABS } from "./shell/pages.js";
import { poll, refreshShown } from "./shell/pulse.js";
import { mountNav, showTab } from "./shell/tabs.js";
import { aiTag, paintEmptyHome } from "./pages/home/index.js";

/* THE FIRST CHAT, WITH THIS PAGE OPEN (WARM3b): with no store yet the page asks again, gently, whether one exists
   now: when the tab comes back into view or the window gets focus (a person back from their chat), and on the
   host's slow pulse while it's shown; never while hidden. A store that answers means the first chat happened: the
   page loads again, as the home (and with the AI's tag read again). `/api/meta` with no store is a file check on the
   server, nothing opened: `{ empty: true }` (WALK3), or a 409 from an older server. */
function untilTheFirstChat() {
  let asking = false;
  const ask = async () => {
    if (asking || document.hidden) return;
    asking = true;
    try {
      const meta = await api("/api/meta");
      if (meta && meta.empty !== true) location.reload();
    } catch (e) {
      /* still nothing: the next look asks again */
    } finally {
      asking = false;
    }
  };
  addEventListener("focus", () => void ask());
  addEventListener("visibilitychange", () => void ask());
  setInterval(() => void ask(), HOST.pulseMs);
}

// On hosted, one quiet line at the foot: who sees this page. (WARM3: the welcome and what to do next are the home's
// top block, pages/home/sections/start.js; the account's settings are the nav's Settings.)
if (HOST.name === "hosted") {
  const note = document.createElement("p");
  note.className = "host-note";
  note.textContent = "Only you see this page: it is read from your memory each time you open it.";
  document.querySelector(".wrap").append(note);
  // WALK3 (2026-12-03): the name at the top is the way to the site, as on the account pages.
  const mark = document.querySelector(".wrap > header h1");
  if (mark) {
    const a = document.createElement("a");
    a.href = "https://counterparts.ai";
    a.textContent = "Counterparts"; // WALK4 (1): the account page's wordmark, the same case
    a.style.color = "inherit";
    a.style.textDecoration = "none";
    mark.replaceChildren(a);
  }
}

// Each page writes its own markup into its section and wires its listeners.
// A tab this host doesn't show is a one-line stub (shell/pages.js).
for (const page of PAGES) page.mount($("tab-" + page.name));
mountNav();
mountModal();

let resizeTimer = null;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const page = PAGE[tabs.current];
    if (page && page.resize) page.resize();
  }, 120);
});

/* A memory with no store yet (nothing connected, or connected and never chatted): the home's top block alone, at
   nothing remembered, with its one button (WARM3); the other tabs say so in one line, and nothing is fetched or
   polled. Hosted's `meta` says so as `{ empty: true }` (WALK3: a 200, so the console shows no failed call); a 409
   is still understood. */
function noStoreYet() {
  for (const t of TABS) {
    tabs.loaded[t] = true;
    // A page hosted doesn't show keeps its own line (shell/pages.js).
    if (t !== "home" && showsTab(t)) $("tab-" + t).innerHTML = '<p class="not-here">Nothing here yet: it fills up as you talk with your AI.</p>';
  }
  // WARM3b: nothing connected, so the one step is Connect: Memories and More are hidden (each would only say
  // "Nothing here yet"); Home and Settings stay. Connected and waiting for a first chat, they stay.
  const asked = location.hash.slice(1) || "home";
  let route = asked;
  if (aiTag() === "none") {
    for (const id of ["nav-memories", "nav-more"]) { const el = $(id); if (el) el.hidden = true; }
    route = "home";
  }
  paintEmptyHome();
  showTab(route, route !== asked);
  document.documentElement.dataset.loaded = "1";
  untilTheFirstChat();
}

(async function boot() {
  try {
    // The store's shape, for the pulse's "did anything move" (round 4,
    // 2026-09-28: the header's store and day chips went — the day is in the
    // home tab's headline, the store's path on the health tab).
    const meta = await api("/api/meta");
    if (HOST.warmHome && meta && meta.empty === true) {
      noStoreYet();
      return;
    }
    live.fingerprint = { rows: meta.rows, day: meta.day };
    // The pulse starts from the log's newest event, not from 0 (WARM3b: else its first tick took every event as
    // news and re-read the home on a store that hadn't moved). The flow tab sets the same number when it draws.
    if (typeof meta.lastSeq === "number") live.lastSeq = Math.max(live.lastSeq, meta.lastSeq);
  } catch (e) {
    // On hosted a store a look can't read (never connected yet, set to be
    // deleted, being restored) says why in its one sentence, and nothing else
    // is drawn or polled: every panel would only say the same thing again.
    if (HOST.name === "hosted") {
      if (e && e.status === 409 && HOST.warmHome) {
        noStoreYet();
        return;
      }
      for (const s of document.querySelectorAll("section.tab")) s.hidden = true;
      $("nav").hidden = true;
      const p = document.createElement("p");
      p.className = "not-here";
      p.textContent = e && e.message ? e.message : String(e);
      $("err").before(p);
      document.documentElement.dataset.loaded = "1";
      return;
    }
    fail("The header", e);
  }
  showTab(location.hash.slice(1) || "home", false);
  // Every tab is built once, up front: a screenshot of any of them should never
  // be waiting on a fetch, and the flow diagram needs its data before it can be
  // drawn at all.
  await Promise.all(TABS.filter((t) => !tabs.loaded[t]).map((t) => { tabs.loaded[t] = true; return PAGE[t].render(); }));
  // A canvas draws with whatever face is loaded at that moment; once the
  // self-hosted faces have arrived, the tab on screen is redrawn with them.
  try { await document.fonts.ready; } catch { /* no FontFaceSet: the fallback face stands */ }
  const current = PAGE[tabs.current];
  if (current.redraw) current.redraw();
  // The pulse: every 4 s locally; on hosted slower, and never while the tab is
  // hidden (each poll opens the person's store on the server), with one look
  // as soon as it is shown again (shared/host.js).
  setInterval(() => { if (HOST.pulseWhenHidden || !document.hidden) void poll(); }, HOST.pulseMs);
  if (!HOST.pulseWhenHidden) addEventListener("visibilitychange", () => { if (!document.hidden) void poll(); });
  // A page in a hidden browser tab is not re-read while hidden (DB3): looked at again, the tab on screen catches up.
  else addEventListener("visibilitychange", () => { if (!document.hidden) void refreshShown(); });
  document.documentElement.dataset.loaded = "1";
})();
