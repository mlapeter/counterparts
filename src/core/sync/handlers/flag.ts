/** Two memories that disagree, found on another computer (`flag`). One pair of memories is one question. Builder D. */
import type { Handler } from "../apply.js";

export const flag: Handler<"flag"> = ({ store, tables, payload, here, gone }) => {
  const [a, b] = [here(payload.a), here(payload.b)];
  if (gone.length > 0 || a === b) return { is: "already" };
  const out = store.flagContradiction({ id: payload.pair, x: a, y: b, source: payload.source, day: store.livedDay() });
  if (out.id !== payload.pair) tables.join(payload.pair, out.id, "same-pair", store.now());
  return { is: out.created ? "applied" : "already" };
};
