/** Two tellings of one thing (`same`). A pair linked either way round is left as it is. Builder D. */
import type { Handler } from "../apply.js";

export const same: Handler<"same"> = ({ store, payload, here, gone }) => {
  if (gone.length > 0) return { is: "already" };
  return { is: store.linkSame(here(payload.later), here(payload.earlier), payload.via) ? "applied" : "already" };
};
