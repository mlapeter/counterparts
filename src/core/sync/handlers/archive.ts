/** A memory a person or a session took out of recall on another computer (`archive`). Builder D. */
import type { Handler } from "../apply.js";

export const archive: Handler<"archive"> = ({ store, action, payload, here }) => {
  const id = here(payload.id);
  // Out of recall already, whatever took it out: the first reason is its own.
  if (store.row(id)?.archived === 1) return { is: "already" };
  store.archive(id, payload.reason, { authoredAt: action.at });
  return { is: "applied" };
};
