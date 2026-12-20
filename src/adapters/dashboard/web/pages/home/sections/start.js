/* THE TOP OF THE HOSTED HOME (WARM3, 2026-12-03; Mike: "most people won't read much; one clear next step").
   In plain words, how much the person's AI remembers, the newest few things (each opens its card), and ONE button:
   "Connect your AI" while nothing is connected, else "Open Claude" (or ChatGPT, Gemini) with one hint line under it.
   On a browser's first visit once connected, "Welcome! Your memory is connected." sits above the same words (WARM2's
   one-time line, folded in here).

   Which AI is the server's word (`<meta name="counterparts-ai">`, hosted/src/dashboard.ts#aiFor): its known client,
   never a label. No tag (the server couldn't read the connections) shows no button rather than a wrong one.

   MV1 (12-14): `<meta name="counterparts-connect" content="first">` (hosted/src/dashboard.ts: nothing connected, and
   nothing says anything ever was) makes the line under a count a first connect, not a reconnect: a memory moved in
   from a computer (UP1) has memories before any AI was ever connected here.

   FIN1 (12-11): `<meta name="counterparts-setup" content="unfinished">` (hosted/src/dashboard.ts: an AI is connected and no
   tool call has come yet) adds one line above the block, "A few steps left to finish setup →", linking to /account, where
   the steps stay until the first call. No step count: it differs by AI.

   Hosted only (`HOST.warmHome`): the local dashboard has no account to connect and keeps its own headline
   (`hero.js`). `startWords` is DOM-free, so the hosted tests call it with the real served tag and the real
   `/api/overview` payload.

   Data: `/api/overview`'s `hero.memories` (starter notes not counted, S1) and `newest` (`views/today.ts#newestWritten`);
   with no store yet (a 409: connected, never chatted, or not connected at all) the count is 0. */

const NAMES = { claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini" };
const OPEN = { claude: "https://claude.ai/new", chatgpt: "https://chatgpt.com/", gemini: "https://gemini.google.com/" };

/**
 * The block's words, from fixed strings: nothing of the person in them but the count.
 *   ai:    "none" | "claude" | "chatgpt" | "gemini" | "other" | null (no tag)
 *   hello: the first-visit tag was there
 *   count: memories (starter notes not counted)
 *   setup: the setup tag said "unfinished" (only counts while connected)
 *   first: the connect tag said "first" (nothing was ever connected here; only counts while nothing is)
 *   called: the called tag said "yes" (the AI has made a tool call: GAUNTLET-R1, 12-19); with no memories, the
 *           words say it is connected and nothing is kept yet, not "say hi" to someone who already talked
 *   already: the arrival tag said "signed-in" (a plain sign-up found this browser signed in: GAUNTLET-R1); the top line says so
 */
export function startWords({ ai, hello, count, setup, first, called, already }) {
  const n = Math.max(0, Number(count) || 0);
  const connected = ai !== "none";
  const name = NAMES[ai] || "Your AI";
  let heading;
  if (n > 0) heading = name + " remembers " + n.toLocaleString("en-US") + " " + (n === 1 ? "thing" : "things") + " about you";
  else if (!connected) heading = "Your memory is ready";
  else if (called === true) heading = name + " is connected";
  else heading = name + " is ready to remember you";
  const button = !connected
    ? { label: "Connect your AI", href: "/account" }
    : OPEN[ai] ? { label: "Open " + name, href: OPEN[ai] } : null;
  // "Again" only for someone who was connected before: memories moved in (MV1) are no sign of that.
  const line = !connected ? (n > 0 ? (first === true ? "Connect it to keep going." : "Connect it again to keep going.") : "Connect it to your AI to start.") : null;
  // No button, no hint (WARM3b): "try asking…" goes with "Open Claude", and never hangs alone (an AI we don't
  // know, or no tag at all).
  // DIR1 (12-20): a call with the steps still open (a wake, nothing kept) reads the same; the finish line says the rest.
  const talked = called === true;
  const hint = !connected || button === null ? null : n > 0 ? "Try asking: “What do you remember about me?”" : talked ? "Nothing kept yet. Tell it something about you, or say “remember this”." : "Say hi, and tell it something about you.";
  const finish = connected && setup === true ? { label: "A few steps left to finish setup \u2192", href: "/account" } : null;
  const eyebrow = hello && connected ? "Welcome! Your memory is connected." : already === true ? "You're already signed in, so this is your account." : null;
  return { eyebrow, heading, line, button, hint, finish };
}

/** Which AI the server named (`counterparts-ai`), or null with no tag. */
export function aiTag() {
  return meta("counterparts-ai");
}

function meta(name) {
  const m = document.querySelector('meta[name="' + name + '"]');
  return m ? m.getAttribute("content") : null;
}

export const markup = `
    <section class="warm-start" id="warm-start" aria-labelledby="ws-head">
      <p class="ws-finish" id="ws-finish" hidden><a id="ws-finish-link" href="/account"></a></p>
      <p class="ws-eyebrow" id="ws-eyebrow" hidden></p>
      <h2 class="ws-head" id="ws-head"></h2>
      <p class="ws-line" id="ws-line" hidden></p>
      <ul class="ws-newest" id="ws-newest" hidden></ul>
      <a class="ws-all" id="ws-all" href="#memories" hidden></a>
      <p class="ws-go" id="ws-go" hidden><a class="ws-button" id="ws-button"></a></p>
      <p class="ws-hint" id="ws-hint" hidden></p>
    </section>`;

const byId = (id) => document.getElementById(id);

function text(id, words) {
  const el = byId(id);
  el.textContent = words || "";
  el.hidden = !words;
}

export function mount() {
  byId("ws-newest").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-id]");
    if (b && typeof window.openMemory === "function") window.openMemory(b.dataset.id);
  });
}

/** Draw the block: `count` and `newest` from `/api/overview` (or 0 and none with no store yet). */
export function paint({ count, newest }) {
  const ai = meta("counterparts-ai");
  const w = startWords({ ai, hello: meta("counterparts-welcome") === "hello", count, setup: meta("counterparts-setup") === "unfinished", first: meta("counterparts-connect") === "first", called: meta("counterparts-called") === "yes", already: meta("counterparts-arrival") === "signed-in" });
  byId("ws-finish-link").textContent = w.finish ? w.finish.label : "";
  byId("ws-finish").hidden = !w.finish;
  text("ws-eyebrow", w.eyebrow);
  text("ws-head", w.heading);
  text("ws-line", w.line);
  const list = byId("ws-newest");
  const shown = Array.isArray(newest) ? newest : [];
  list.replaceChildren(...shown.map((m) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ws-memory";
    b.dataset.id = m.id;
    b.textContent = m.text;
    li.append(b);
    return li;
  }));
  list.hidden = shown.length === 0;
  const n = Math.max(0, Number(count) || 0);
  const all = byId("ws-all");
  all.textContent = "See all " + n.toLocaleString("en-US") + " →";
  all.hidden = n <= shown.length;
  const go = byId("ws-go");
  const a = byId("ws-button");
  if (w.button) {
    a.textContent = w.button.label;
    a.href = w.button.href;
    if (/^https:/.test(w.button.href)) { a.target = "_blank"; a.rel = "noopener"; }
    else { a.removeAttribute("target"); a.removeAttribute("rel"); }
  }
  go.hidden = !w.button;
  text("ws-hint", w.hint);
}

/* A few numbers as cards, the way the living-journal app's insights show its days and counts: a big number with one
   short line under it, under the top block. A card shows only when it says something the top doesn't: the day from
   the second on, and "new today" only when not every memory is new today (the top's count said it). No cards, no
   row. Data: `/api/overview`'s `hero` (`day`, `newToday`, `memories`).

   THE DAY (MV1, 12-14) is the lived day as is (`Store#livedDay`): days of use (0 until the first boundary moves the
   clock, which makes the first day 1), the same number the
   wake ("day 29") and the self page ("Day 29 · Who I am") say. It was shown plus one, on a belief that the first
   day is 0, so Home ran a day ahead of both. Days of use, not calendar days: a week away doesn't count, and a
   memory moved in keeps the count it had. `newToday` counts only memories written today on the calendar (`today.ts#writtenToday`). */
export const statsMarkup = `
    <section class="warm-stats" id="warm-stats" aria-label="In numbers" hidden></section>`;

/** The cards to show, as [big, small] pairs. DOM-free, for the tests. `day` is the lived day (days of use). */
export function statCards(hero) {
  const out = [];
  if (hero.day >= 2) out.push(["Day " + hero.day.toLocaleString("en-US"), "of use"]);
  if (hero.newToday > 0 && hero.newToday < hero.memories) out.push([hero.newToday.toLocaleString("en-US") + " new today", "remembered since this morning"]);
  return out;
}

export function paintStats(d) {
  const cards = statCards(d.hero);
  const el = byId("warm-stats");
  el.replaceChildren(...cards.map(([big, small]) => {
    const c = document.createElement("div");
    c.className = "ws-card";
    const b = document.createElement("p");
    b.className = "ws-big";
    b.textContent = big + ".";
    const s = document.createElement("p");
    s.className = "ws-small";
    s.textContent = small;
    c.append(b, s);
    return c;
  }));
  el.hidden = cards.length === 0;
}
