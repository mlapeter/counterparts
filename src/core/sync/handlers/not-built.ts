/** What a kind answers until its handler is written: kept, and tried again by the build that has one. */
import type { Outcome } from "../apply.js";

export function notBuilt(): Outcome {
  return { is: "aside", reason: "not-built", retry: true };
}
