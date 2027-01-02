/** A text as words, for comparing two (`unnamed-sources.ts`, `handed.ts`). */

/** Said everywhere, so a word two memories share by chance. A small night has too few others to show that. */
export const COMMON: ReadonlySet<string> = new Set(
  (
    "the and for with that this from have has had was were are been being its his him her hers their theirs they them she you your yours our ours who what when where which while " +
    "about into onto over under after before between during again also just very more most some any all each every both either neither other another than then there here these those not but can could " +
    "would should will shall did does doing done one two three new old now still only same such per via upon out off too how why may might must never ever always nothing something everything anything " +
    "since because until although though through without within make makes made say says said tell tells told ask asks asked want wants wanted keep keeps kept get gets got give gives gave take takes took " +
    "way thing things time times day days week weeks month months year years know knows knew think thinks thought feel feels felt much many few little long good well back even once dreamed memory memories " +
    "der die das und ein eine einen dem den des mit auch aber nach bei von vom zum zur ist sind hat haben hatte war wird noch nicht sich sie ihr ihre ihrer wir uns als auf aus für dass weil wenn oder " +
    "les des une est pas pour dans avec que qui sur son ses los las una por para con del como"
  ).split(" "),
);

export const tokens = (text: string): string[] =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\b[a-z]{3}_[0-9a-f]{8,}\b/g, " ")
    .replace(/['’]s\b/g, "")
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
