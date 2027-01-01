/** What was added at the end of a session's journal (`journal.append`). One session writes it, so one computer. Builder D. */
import { hashText } from "../../store/prose.js";
import { metaHere, some } from "./birth.js";
import type { Handler } from "../apply.js";

export const journalAppend: Handler<"journal.append"> = ({ store, action, payload, here }) => {
  const id = here(payload.id);
  const body = store.readProse(id).body;
  const inOrder = hashText(body) === payload.before;
  if (payload.added === "" || (!inOrder && body.endsWith(payload.added))) return { is: "already" };
  store.appendBody(id, { body: body + payload.added, meta: metaHere(payload.meta, here), ...some("model", payload.model), authoredAt: action.at });
  // Not the words it was added to: an earlier part was set aside, or cut by a delete. These are kept, at the end.
  return inOrder ? { is: "applied" } : { is: "applied", clash: { what: "journal-out-of-order", stands: id } };
};
