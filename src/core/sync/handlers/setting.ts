/** One of the few named answers that travel (`setting`): the last in the log stands. Any other name is refused here too. Builder D. */
import { settingTravels } from "../defaults.js";
import { saying, spokenOver } from "./order.js";
import type { Handler } from "../apply.js";

export const setting: Handler<"setting"> = (ctx) => {
  const { store, payload: p } = ctx;
  if (!settingTravels(p.key)) return { is: "aside", reason: "setting-stays-on-its-computer", retry: true };
  if (spokenOver(ctx, p.key, saying("key", p.key))) return { is: "already" };
  if ((store.getMeta(p.key) ?? null) === p.value) return { is: "already" };
  store.updateMeta(p.key, () => p.value);
  return { is: "applied" };
};
