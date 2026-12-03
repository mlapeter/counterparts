/* ───────────────────────────────────────────────────────────────────────────
   The dashboard's one entry module. No dependencies, no bundler, no network
   beyond this origin. Every panel is a pure function of one JSON view; nothing
   is cached between loads, because the whole point of render-time resolution
   is that a memory removed a minute ago stops resolving on the next request.

   Where things live: `README.md` beside this file.
   ─────────────────────────────────────────────────────────────────────────── */
import { api, fail } from "./shared/api.js";
import { $ } from "./shared/dom.js";
import { HOST } from "./shared/host.js";
import { mountModal } from "./shared/modal.js";
import { live, tabs } from "./shared/state.js";
import { PAGE, PAGES, TABS } from "./shell/pages.js";
import { poll } from "./shell/pulse.js";
import { mountNav, showTab } from "./shell/tabs.js";

// On hosted, one line under the header: who sees this page, and the way to the
// account's settings (WARM2: sign-in lands here once an AI is connected).
let helloShown = false;
if (HOST.name === "hosted") {
  const note = document.createElement("p");
  note.className = "host-note";
  note.innerHTML = 'Only you see this page: it is read from your memory each time you open it. <a href="/account">Account settings</a>';
  $("err").before(note);
  // WARM2: the welcome line, when the server's meta tag asks for one (hosted/src/dashboard.ts#welcomeFor):
  // what to do next, one link. Fixed words here; nothing of the person in the tag.
  const kind = document.querySelector('meta[name="counterparts-welcome"]')?.getAttribute("content");
  const WELCOME = {
    "connect": ["Your memory is ready. Connect it to your AI to start.", "/account", "Connect your AI"],
    "hello-claude": ["Welcome! Your memory is connected.", "https://claude.ai/new", "Open Claude and say hi"],
    "hello-chatgpt": ["Welcome! Your memory is connected.", "https://chatgpt.com/", "Open ChatGPT and say hi"],
    "hello-gemini": ["Welcome! Your memory is connected.", "https://gemini.google.com/", "Open Gemini and say hi"],
  };
  const w = kind ? WELCOME[kind] : undefined;
  if (w) {
    const line = document.createElement("p");
    line.className = "host-welcome";
    line.append(w[0] + " ");
    const a = document.createElement("a");
    a.href = w[1];
    a.textContent = w[2];
    line.append(a);
    note.before(line);
    helloShown = kind.startsWith("hello-");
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

(async function boot() {
  try {
    // The store's shape, for the pulse's "did anything move" (round 4,
    // 2026-09-28: the header's store and day chips went — the day is in the
    // home tab's headline, the store's path on the health tab).
    const meta = await api("/api/meta");
    live.fingerprint = { rows: meta.rows, day: meta.day };
  } catch (e) {
    // On hosted a store a look can't read (never connected yet, set to be
    // deleted, being restored) says why in its one sentence, and nothing else
    // is drawn or polled: every panel would only say the same thing again.
    if (HOST.name === "hosted") {
      // A memory still empty (409) says "start a chat with your AI": while the welcome's hello says the same
      // thing with its link, the sentence is left out (WARM2 review of #916).
      const quiet = helloShown && e && e.status === 409;
      for (const s of document.querySelectorAll("section.tab")) s.hidden = true;
      $("nav").hidden = true;
      if (!quiet) {
        const p = document.createElement("p");
        p.className = "not-here";
        p.textContent = e && e.message ? e.message : String(e);
        $("err").before(p);
      }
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
  document.documentElement.dataset.loaded = "1";
})();
