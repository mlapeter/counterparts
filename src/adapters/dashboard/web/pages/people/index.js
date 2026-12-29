/* The people tab (2026-12-29, a first reading page): what I keep about each
   person, as a card: who they are to you, what to know first, a few standing
   facts, what you told me lately, and the memories that come to mind first.

   Everything on a card is an ordinary memory. Tapping a line opens that
   memory's card (the shared modal), which is where it is corrected or removed;
   this page adds no action of its own.

   Each thing is shown here and only here: a card links to that person's
   subject page for my beliefs about them and the memories that mention them,
   and repeats neither. `#people/<id>` lands on one person's card.

   LIVE. The pulse calls `refresh()` when the store moves, and a correction
   made in the modal (`counterparts:changed`) re-reads at once. */
import { api, fail } from "../../shared/api.js";
import { $, esc, openMemoryAttrs } from "../../shared/dom.js";
import { emptyBox } from "../../shared/absence.js";
import { dateWords } from "../../shared/dates.js";

const markup = `
    <h2 class="sp-title" id="people-lede"></h2>
    <div id="people-note"></div>
    <div id="people-list"></div>
  `;

/** The card the address asks for (`#people/<id>`), until it has been shown once. */
let wanted = null;

const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

/** Who said a fact, in the page's voice: "you" is the person reading, "I" is me. */
const SAID = { owner: "you said", self: "I said", inferred: "inferred" };

export function lede(d) {
  if (d.people.length === 0) return "People";
  return plural(d.people.length, "card", "cards") + " about the people in your life";
}

/** The one line when there is nothing to list, or a quiet one when cards exist and no more are being written. */
export function noteHtml(d) {
  if (d.people.length === 0) {
    return d.writing === "on"
      ? emptyBox("(none yet) — nobody has a card yet.", "The first ones are written overnight, about the people you talk about most.")
      : emptyBox("(none yet) — notes about people are switched off.",
        "Switched on, I keep a short card about each person you talk about. To switch them on, run: counterparts dream --cards on");
  }
  return d.writing === "on" ? "" :
    '<p class="people-off">Notes about people are switched off, so these cards are no longer added to.</p>';
}

function line(id, text, meta) {
  return '<div class="ref" role="button" tabindex="0" ' + openMemoryAttrs(esc(id)) + ">" +
    '<span class="people-text">' + esc(text) + "</span>" +
    (meta ? '<span class="people-meta">' + esc(meta) + "</span>" : "") + "</div>";
}

function part(title, rows) {
  return rows.length === 0 ? "" : '<h3 class="people-h">' + esc(title) + '</h3><div class="subj-refs">' + rows.join("") + "</div>";
}

export function cardHtml(p) {
  const chips = '<span class="subj-kind">' + (p.owner ? "you" : p.kind === "ai" ? "an AI" : "person") + "</span>" +
    (p.relation ? '<span class="subj-kind people-rel">' + esc(p.relation.replace(/-/g, " ")) + "</span>" : "");
  const page = p.subject
    ? '<a class="people-page" href="#subjects/' + encodeURIComponent(p.subject) + '">everything else about ' + esc(p.owner ? "you" : p.name) + " →</a>"
    : "";
  const facts = p.facts.map((f) => line(f.id, f.text, [SAID[f.saidBy] || "", dateWords(f.date) || ""].filter(Boolean).join(" · ")));
  const notes = p.notes.map((n) => line(n.id, n.text, dateWords(n.date) || ""));
  const best = p.best.map((b) => line(b.id, b.title, ""));
  return '<div class="card pad person" id="person-' + esc(p.id) + '">' +
    '<h2 class="people-name">' + esc(p.name) + " " + chips + page + "</h2>" +
    (p.top ? '<p class="people-top">' + esc(p.top) + "</p>" : "") +
    part("What I know", facts) + part("Told lately", notes) + part("Comes to mind first", best) + "</div>";
}

export function listHtml(d) {
  return d.people.map(cardHtml).join("");
}

function land() {
  if (wanted === null) return;
  const el = $("person-" + wanted);
  wanted = null;
  if (!el) return;
  el.scrollIntoView({ block: "start" });
  el.classList.add("on");
}

async function draw(force) {
  let d;
  try { d = await api("/api/people"); } catch (e) { if (force) fail("The people page", e); return; }
  const x = scrollX, y = scrollY;
  $("people-lede").textContent = lede(d);
  $("people-note").innerHTML = noteHtml(d);
  $("people-list").innerHTML = listHtml(d);
  if (wanted !== null) land();
  else if (!force && (scrollX !== x || scrollY !== y)) scrollTo(x, y);
}

export default {
  name: "people",
  mount(section) {
    section.innerHTML = markup;
    // A correction or a removal made on a memory's card: re-read now rather than on the next poll.
    addEventListener("counterparts:changed", () => { draw(false); });
  },
  render: () => draw(true),
  /** The store moved (the pulse): re-read what is on screen. */
  refresh: () => draw(false),
  /** `#people/<id>`: that person's card. */
  route({ anchor }) {
    if (!anchor) return;
    wanted = decodeURIComponent(anchor);
    land();
  },
};
