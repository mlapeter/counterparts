/* Who is talking (round 4, 2026-09-28). The dashboard speaks as the AI, "I",
   and says who that is once. Its name lives HERE and nowhere else, so choosing
   another one later is a one-line change (Mike: "maybe later we can pick a name
   for you together"). */

/** The names "I" goes by, by the AI the hosted server says is connected (`<meta name="counterparts-ai">`). */
const AI_NAMES = { chatgpt: "ChatGPT", gemini: "Gemini" };

/** The name "I" goes by on the dashboard: Claude, unless the hosted server names ChatGPT or Gemini as the AI connected
 *  (GAUNTLET-R1, 2026-12-19: a ChatGPT-only account's Memories tab said "I'm Claude"). Read once, at import. */
export const MY_NAME = (() => {
  if (typeof document === "undefined") return "Claude";
  const m = document.querySelector('meta[name="counterparts-ai"]');
  const ai = m ? m.getAttribute("content") : null;
  return (ai && AI_NAMES[ai]) || "Claude";
})();

/** The owner as a possessive — "Mike's" — or "yours" when the store has no name for him. */
export function ownersWord(owner) {
  if (!owner) return "yours";
  return owner + (/s$/i.test(owner) ? "'" : "'s");
}

/** The owner by name, or "you" when the store has none. */
export function ownerOr(owner) {
  return owner || "you";
}
