/** Tags put on or taken off on another computer (`mark.tags`). Tags join; one this computer put on since is not taken off. Builder D. */
import { normalizeTag } from "../../store/wave2.js";
import { addTags } from "./birth.js";
import { ownAfter } from "./order.js";
import type { Handler } from "../apply.js";

export const markTags: Handler<"mark.tags"> = ({ store, tables, seq, payload: p, here }) => {
  const id = here(p.id);
  const mine = new Set(
    ownAfter(tables, "mark.tags", seq ?? 0)
      .map((a) => a.payload as { id: string; added: { tag: string }[] } | null)
      .flatMap((x) => (x !== null && x.id === id ? x.added.map((t) => normalizeTag(t.tag)) : [])),
  );
  const off = p.removed.filter((t) => !mine.has(normalizeTag(t)));
  const n = (off.length > 0 ? store.untagMemory(id, off) : 0) + addTags(store, id, p.added);
  return { is: n > 0 ? "applied" : "already" };
};
