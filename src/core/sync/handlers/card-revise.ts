/** A card changed on another computer (`card.revise`). Other names are joined; the rest is the later change (`land.ts`). Builder D. */
import { landFields } from "./land.js";
import type { Handler } from "../apply.js";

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
    { stamp: [action.at, action.computer], saw: p.saw, model: p.model, reason: p.reason },
  );
  const kind = p.subjectKind !== undefined && (store.row(id)?.subject_kind ?? null) !== p.subjectKind;
  if (kind) store.setSubjectKind(id, p.subjectKind ?? null);
  return { is: landed.changed || kind ? "applied" : "already", ...(landed.contested ? { clash: { what: "two-corrections", stands: id } } : {}) };
};
