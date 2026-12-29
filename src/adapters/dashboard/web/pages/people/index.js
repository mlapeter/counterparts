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
import { dateWords } from "../../shared/dates.js";

const markup = `
    <h2 class="sp-title" id="people-lede"></h2>
    <div id="people-note"></div>
    <div id="people-list"></div>
  `;

/** The card the address asks for (`#people/<id>`): scrolled to once, lit until the address names another or none. */
let wanted = null;
let landed = false;

const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

/** Who said a fact, in the page's voice: "you" is the person reading, "I" is me. */
const SAID = { owner: "you said", self: "I said", inferred: "I worked out" };

/** How cards are switched on, as the console takes it. */
const SWITCH_ON = "counterparts dream --cards on";

export function lede(d) {
  const n = d.people.length;
  if (n === 0) return "People";
  const mine = d.people.some((p) => p.owner);
  return plural(n, "card", "cards") + ": " + (mine ? (n === 1 ? "you." : "you, and the people and AIs you've told me about.") : "the people and AIs you've told me about.");
}

/** The one line when there is nothing to list, or a quiet one when cards exist and no more are being written. */
export function noteHtml(d) {
  const run = "<code>" + esc(SWITCH_ON) + "</code>";
  if (d.people.length === 0) {
    return '<div class="empty">' + (d.writing === "on"
      ? "Nobody has a card yet. The first ones are written overnight."
      : "Cards about people are switched off. To start them, run " + run + "; the first ones are written overnight.") + "</div>";
  }
  return d.writing === "on" ? "" :
    '<p class="people-off">Cards about people are switched off: these stay, and no new ones are written. To start them again, run ' + run + ".</p>";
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
  const chips = (p.owner || p.kind === "ai" ? '<span class="subj-kind">' + (p.owner ? "you" : "an AI") + "</span>" : "") +
    (p.relation ? '<span class="subj-kind people-rel">' + esc(p.relation.replace(/-/g, " ")) + "</span>" : "");
  const page = p.subject
    ? '<a class="people-page" href="#subjects/' + encodeURIComponent(p.subject) + '">' + (p.owner ? "what I believe about you, and the memories that mention you" : "everything else about " + esc(p.name)) + " →</a>"
    : "";
  const facts = p.facts.map((f) => line(f.id, f.text, [SAID[f.saidBy] || "", dateWords(f.date) || ""].filter(Boolean).join(" · ")));
  const notes = p.notes.map((n) => line(n.id, n.text, dateWords(n.date) || ""));
  const best = p.best.map((b) => line(b.id, b.title, ""));
  return '<div class="card pad person" id="person-' + esc(p.id) + '">' +
    '<h2 class="people-name">' + esc(p.name) + " " + chips + page + "</h2>" +
    (p.top ? '<p class="people-top">' + esc(p.top) + "</p>" : "") +
    part("What I know", facts) + part("Told lately", notes) + part("Comes to mind first", best) + "</div>";
}

/** You first, then two groups under their own headings: people, then AIs. A group with nobody has no heading. */
export function listHtml(d) {
  const group = (title, rows) => rows.length === 0 ? "" :
    '<h2 class="people-group">' + esc(title) + ' <span class="people-count">' + rows.length + "</span></h2>" + rows.map(cardHtml).join("");
  const others = d.people.filter((p) => !p.owner);
  return d.people.filter((p) => p.owner).map(cardHtml).join("") +
    group("People", others.filter((p) => p.kind !== "ai")) +
    group("AIs", others.filter((p) => p.kind === "ai"));
}

/** Light the card the address names; scroll to it the first time only, so a live redraw leaves the reader where they are. */
function land() {
  for (const lit of document.querySelectorAll(".person.on")) lit.classList.remove("on");
  if (wanted === null) return false;
  const el = $("person-" + wanted);
  if (!el) return false;
  el.classList.add("on");
  if (landed) return false;
  landed = true;
  el.scrollIntoView({ block: "start" });
  return true;
}

function want(id) {
  if (id !== wanted) landed = false;
  wanted = id;
}

/** The card the address names: `#people/<id>` → id. */
function anchorOf() {
  const m = /^#people\/([^?]+)/.exec(location.hash || "");
  return m ? decodeURIComponent(m[1]) : null;
}

async function draw(force) {
  let d;
  try { d = await api("/api/people"); } catch (e) { if (force) fail("The people page", e); return; }
  const x = scrollX, y = scrollY;
  $("people-lede").textContent = lede(d);
  $("people-note").innerHTML = noteHtml(d);
  $("people-list").innerHTML = listHtml(d);
  if (!land() && !force && (scrollX !== x || scrollY !== y)) scrollTo(x, y);
}

export default {
  name: "people",
  mount(section) {
    section.innerHTML = markup;
    // A correction or a removal made on a memory's card: re-read now rather than on the next poll.
    addEventListener("counterparts:changed", () => { draw(false); });
  },
  render: () => { want(anchorOf()); return draw(true); },
  /** The store moved (the pulse): re-read what is on screen. */
  refresh: () => draw(false),
  /** Back on the tab: the address may name another card, or none. */
  show: () => { want(anchorOf()); land(); },
  /** `#people/<id>`: that person's card. */
  route({ anchor }) {
    want(anchor ? decodeURIComponent(anchor) : null);
    land();
  },
};
