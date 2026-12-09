/* The nav strip and tab switching. A tab is built once, on first show (or at
   boot — see `app.js`); coming back to it only redraws what is laid out by
   width. */
import { $ } from "../shared/dom.js";
import { HOST } from "../shared/host.js";
import { tabs } from "../shared/state.js";
import { PAGE, TABS } from "./pages.js";
import { refreshShown } from "./pulse.js";

/* Old hashes still land: a bookmark to `#overview` or `#mind` (and the
   `/brain` page's links) open the tab under its new name, and the address bar
   is corrected to it. */
const RENAMED = { overview: "home", mind: "self" };

/**
 * A hash is `<tab>`, optionally with an anchor (`#self/settling`) or a query
 * (`#memories?state=archived`): the tab opens and its page's `route(r)`, if it
 * has one, is handed `{ anchor, params }` once the page is drawn.
 */
export function parseRoute(hash) {
  const m = /^([^/?]*)(?:\/([^?]*))?(?:\?(.*))?$/.exec(hash || "");
  return { name: (m && m[1]) || "", anchor: (m && m[2]) || null, params: new URLSearchParams((m && m[3]) || "") };
}

export function showTab(hash, push) {
  const route = parseRoute(hash);
  let name = route.name;
  let rest = hash && hash.length > name.length ? hash.slice(name.length) : "";
  if (RENAMED[name]) { name = RENAMED[name]; push = true; }
  if (!TABS.includes(name)) { name = "home"; rest = ""; }
  tabs.current = name;
  for (const t of TABS) {
    $("tab-" + t).hidden = t !== name;
    const link = $("nav-" + t);
    if (link) link.classList.toggle("on", t === name);
  }
  const more = $("nav-more");
  if (more) more.classList.toggle("on", more.querySelector("a.on") !== null);
  if (push) history.replaceState(null, "", "#" + name + rest);
  const page = PAGE[name];
  let drawn;
  if (!tabs.loaded[name]) { tabs.loaded[name] = true; drawn = page.render(); }
  else {
    if (page.show) drawn = page.show();
    // The store moved while this tab was hidden: re-read it now (DB3, `shell/pulse.js`).
    if (tabs.stale[name]) void refreshShown();
  }
  if (page.route && (route.anchor || [...route.params].length)) {
    Promise.resolve(drawn).then(() => page.route({ anchor: route.anchor, params: route.params }));
  }
}

/* WARM3 (2026-12-03), hosted: Home · Memories · Settings (the account page), and the rest under More, in plain
   case: Subjects, Self, Flow, Health (WARM3b: every other page, as the WARM3 brief has it; one hosted doesn't show
   yet says so in its one line, shell/pages.js). The `nav-<tab>` ids stay, so switching marks the same links. */
const PRIMARY = ["home", "memories"];
const LABEL = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/* WALK4 (1): the account page is "Set up" while nothing is connected (the server's `counterparts-ai` tag says
   `none`; no tag keeps "Settings"), as the account page's own header says. */
function setUp() {
  const m = document.querySelector('meta[name="counterparts-ai"]');
  return m !== null && m.getAttribute("content") === "none";
}

function warmNav() {
  const link = (t) => '<a id="nav-' + t + '" href="#' + t + '">' + LABEL(t) + "</a>";
  const more = TABS.filter((t) => !PRIMARY.includes(t));
  return PRIMARY.filter((t) => TABS.includes(t)).map(link).join("") +
    '<a id="nav-settings" href="/account">' + (setUp() ? "Set up" : "Settings") + "</a>" +
    (more.length === 0 ? "" : '<details class="nav-more" id="nav-more"><summary>More</summary><div class="nav-more-list">' + more.map(link).join("") + "</div></details>");
}

export function mountNav() {
  $("nav").innerHTML = HOST.warmHome ? warmNav() : TABS.map((t) => '<a id="nav-' + t + '" href="#' + t + '">' + t + "</a>").join("");
  for (const t of TABS) {
    const a = $("nav-" + t);
    if (!a) continue;
    a.onclick = (e) => {
      e.preventDefault();
      const more = $("nav-more");
      if (more) more.open = false;
      showTab(t, true);
    };
  }
  // More closes on a click elsewhere, as a menu does.
  document.addEventListener("click", (e) => {
    const more = $("nav-more");
    if (more && more.open && !more.contains(e.target)) more.open = false;
  });
  addEventListener("hashchange", () => showTab(location.hash.slice(1), false));
}
