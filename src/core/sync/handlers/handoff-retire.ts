/** A handoff finished with on another computer (`handoff.retire`). Builder D. */
import type { Handler } from "../apply.js";

export const handoffRetire: Handler<"handoff.retire"> = ({ store, action, payload, here }) => {
  const id = here(payload.id);
  if (store.row(id)?.archived === 1) return { is: "already" };
  store.archive(id, payload.reason, { authoredAt: action.at });
  return { is: "applied" };
};
