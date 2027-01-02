/** WHAT IS PUT ON A MEMORY: who it is about, tags, feelings, nudges, the core; a use; a tag joined into another; a setting. */
import { normalizeTag } from "../../store/wave2.js";
import { landTags } from "../tag-words.js";
import { settingTravels } from "../defaults.js";
import { coreWord, momentOf, nameOf, noteCame, noteCoreWord } from "../named.js";
import { aboutSaid, noLater, noteAboutGiven } from "./about.js";
import { addFeelings, addTags, addTraits } from "./birth.js";
import { stillFelt } from "./night-undone.js";
import { coreStands } from "./stands.js";
import { TAKEN_BACK, needing, ownTagsAfter, saying, spokenOver } from "./order.js";
import type { Handler } from "../apply.js";

/** What a memory is about, marked on another computer (`mark.about`): the last in the log stands. Builder D. */
export const markAbout: Handler<"mark.about"> = (ctx) => {
  const { store, payload: p } = ctx;
  const id = ctx.here(p.id);
  if (spokenOver(ctx, id, (a) => needing(id)(a) || needing(p.id)(a))) return { is: "already" };
  const row = store.row(id);
  const at = noLater(ctx.action.at, ctx.receivedAt);
  if (row?.about === p.about && row.about_by === p.by) return aboutSaid(store, ctx.tables, id, at), { is: "already" };
  store.setAbout(id, p.about, { by: p.by, why: p.why });
  noteAboutGiven(ctx.tables, id, at);
  return { is: "applied" };
};

/** Tags put on or taken off on another computer (`mark.tags`). Tags join; what this computer did with one since stands. Builder D. */
export const markTags: Handler<"mark.tags"> = ({ store, tables, seq, payload: p, here }) => {
  const id = here(p.id);
  const mine = ownTagsAfter(tables, id, seq ?? 0);
  const off = p.removed.filter((t) => mine(t) !== "on");
  const n = (off.length > 0 ? store.untagMemory(id, off) : 0) + addTags(store, id, p.added.filter((t) => mine(t.tag) !== "off"));
  return { is: n > 0 ? "applied" : "already" };
};

/** Feelings recorded on another computer after the save (`mark.feelings`). Builder D. */
export const markFeelings: Handler<"mark.feelings"> = ({ store, tables, action, payload, here }) => {
  const feelings = stillFelt(tables, action.computer, payload.feelings);
  if (feelings.length === 0 && payload.feelings.length > 0) return { is: "already", why: TAKEN_BACK };
  return { is: addFeelings(store, here(payload.id), feelings) > 0 ? "applied" : "already" };
};

/** Nudges recorded on another computer after the save (`mark.traits`). Builder D. */
export const markTraits: Handler<"mark.traits"> = ({ store, payload, here }) => ({
  is: addTraits(store, here(payload.id), payload.traits) > 0 ? "applied" : "already",
});

/**
 * A memory kept in the core, or let go, on another computer (`mark.core`): the
 * last in the log stands. Each store promotes by its own count, so one that is
 * not in the core here is put in by a keep, and a let-go is remembered even
 * where there was nothing to take out. Builder D.
 */
export const markCore: Handler<"mark.core"> = (ctx) => {
  const { store, payload: p } = ctx;
  const id = ctx.here(p.id);
  const row = store.row(id);
  if (row === undefined) return { is: "waiting", reason: "not-here-yet" };
  const word = nameOf(ctx.action);
  noteCame(ctx.tables, word, ctx.receivedAt);
  noteCoreWord(ctx.tables, ctx.action, ctx.seq ?? 0);
  if (coreWord(ctx.tables, id)?.id !== ctx.action.id) return { is: "already" };
  const was = row.promoted_identity === 1;
  const event = { memoryId: id, day: store.livedDay(), reason: p.reason, actor: p.actor };
  coreStands(store, ctx.tables, id);
  const seqs = p.action === "reaffirmed" && !was && store.row(id)?.promoted_identity === 1 ? [store.appendCoreEvent({ ...event, action: "promoted", lane: "restored" })] : [];
  seqs.push(store.appendCoreEvent({ ...event, action: p.action }));
  // When it was said, not when it came: read again from here as a row, it is no later than it was.
  for (const seq of seqs) ctx.tables.db.run("UPDATE core_events SET at = ? WHERE seq = ?", momentOf(ctx.tables, word), seq);
  return { is: "applied" };
};

/** Two tags read as one, or not any more, on another computer (`tag.merge`): what stands is `../tag-words.ts`'s. Builders C and D. */
export const tagMerge: Handler<"tag.merge"> = ({ store, tables, action, payload: p, seq, receivedAt }) => {
  noteCame(tables, nameOf(action), receivedAt);
  const payload = { ...p, alias: normalizeTag(p.alias), tag: normalizeTag(p.tag) };
  return { is: landTags(store, tables, { ...action, payload }, seq ?? 0) ? "applied" : "already" };
};

/** A memory used on another computer (`use`). The mark is shared; what it comes to is this store's arithmetic (`Store#creditMark`). Builder D. */
export const use: Handler<"use"> = ({ store, action, payload: p, here }) => {
  const out = store.creditMark({ memoryId: here(p.id), date: p.on, tier: p.tier, at: action.at, computer: action.computer, session: p.session, cued: p.cued, ...(p.onDisplay === undefined ? {} : { onDisplay: p.onDisplay }) });
  return { is: out.changed ? "applied" : "already" };
};

/** One of the few named answers that travel (`setting`): the last in the log stands. Any other name is refused here too. Builder D. */
export const setting: Handler<"setting"> = (ctx) => {
  const { store, payload: p } = ctx;
  if (!settingTravels(p.key)) return { is: "aside", reason: "setting-stays-on-its-computer", retry: true };
  if (spokenOver(ctx, p.key, saying("key", p.key))) return { is: "already" };
  if ((store.getMeta(p.key) ?? null) === p.value) return { is: "already" };
  store.updateMeta(p.key, () => p.value);
  return { is: "applied" };
};
