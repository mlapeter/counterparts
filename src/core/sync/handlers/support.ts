/** What a belief rests on, filed or taken off on another computer (`support`). Each store counts the weight itself. Builder D. */
import type { Handler } from "../apply.js";

export const support: Handler<"support"> = ({ store, payload: p, here, gone }) => {
  const [belief, memory] = [here(p.belief), here(p.memory)];
  if (gone.length > 0 || belief === memory) return { is: "already" };
  const done = p.filed
    ? store.fileSupport({ beliefId: belief, memoryId: memory, stance: p.stance, route: p.route, day: store.livedDay(), weight: 0 })
    : store.unfileSupport(belief, memory);
  return { is: done ? "applied" : "already" };
};
