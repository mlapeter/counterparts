/** CARDS and what rests on them. */
import { meetCard } from "../merge/meet.js";
import { asItStands, bear, byAnyName } from "./birth.js";
import { bornThere, landFields } from "./land.js";
import type { Handler } from "../apply.js";

/** Somebody's card made on another computer (`card.save`): one that is here already, by id or by name (`merge/meet.ts`), or a new one. Builder D. */
export const cardSave: Handler<"card.save"> = (sent) => {
  const ctx = asItStands(sent);
  bornThere(ctx);
  return byAnyName(ctx, () => meetCard(ctx) ?? bear(ctx, ctx.payload.memory, { earlier: ctx.payload.earlier, strength: ctx.payload.strength, archived: ctx.payload.archived, changed: ctx.payload.changed }));
};

/** A card changed on another computer (`card.revise`). Other names are joined; the rest is the later change (`land.ts`). Builder D. */
export const cardRevise: Handler<"card.revise"> = (ctx) => {
  const { store, action, payload: p, here } = ctx;
  const id = here(p.id);
  const had = store.readProse(id).meta["aliases"];
  const known = Array.isArray(had) ? had.filter((x): x is string => typeof x === "string") : [];
  // Made apart, both lists are true of the card. Made after reading this one, the list is what its author left.
  const saw = p.saw === store.row(id)?.content_hash;
  const aliases = p.aliases === undefined ? undefined : saw ? [...p.aliases] : [...new Set([...known, ...p.aliases])];
  const landed = landFields(
    ctx,
    id,
    { ...(p.title === undefined ? {} : { title: p.title }), ...(p.body === undefined ? {} : { body: p.body }), ...(aliases === undefined ? {} : { meta: { aliases } }) },
    { stamp: [action.at, action.computer], after: p.after, saw: p.saw, model: p.model, reason: p.reason },
  );
  const kind = p.subjectKind !== undefined && (store.row(id)?.subject_kind ?? null) !== p.subjectKind;
  if (kind) store.setSubjectKind(id, p.subjectKind ?? null);
  return { is: landed.changed || kind ? "applied" : "already", ...(landed.contested ? { clash: { what: "two-corrections", stands: id } } : {}) };
};

/** What a belief rests on, filed or taken off on another computer (`support`). Each store counts the weight itself. Builder D. */
export const support: Handler<"support"> = ({ store, payload: p, here, gone }) => {
  const [belief, memory] = [here(p.belief), here(p.memory)];
  if (gone.length > 0 || belief === memory) return { is: "already" };
  const done = p.filed
    ? store.fileSupport({ beliefId: belief, memoryId: memory, stance: p.stance, route: p.route, day: store.livedDay(), weight: 0 })
    : store.unfileSupport(belief, memory);
  return { is: done ? "applied" : "already" };
};
