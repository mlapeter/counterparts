/** The sentences a night loses with a deleted memory it only quotes (`core/cut-night.ts`). Invented words only. */
import { describe, expect, test } from "bun:test";

import { CUT_MARK, cutNight } from "../src/core/cut-night.js";
import { likenessTo } from "../src/core/likeness.js";
import { contentWords } from "../src/core/self/content-words.js";
import type { Store } from "../src/core/store/index.js";

const store = { list: () => [], docFrequency: () => new Map() } as unknown as Pick<Store, "list" | "docFrequency">;
/** What is left of `night` without its mark; null when it goes whole. */
function left(memory: string, night: string): string | null {
  const says = likenessTo(store, [memory]);
  const cut = cutNight(night, says, contentWords(memory));
  if (cut === null) return null;
  expect(cut.text.endsWith(`\n\n${CUT_MARK}`)).toBe(true);
  const text = cut.text.slice(0, -CUT_MARK.length).trimEnd();
  expect([night, says(text)]).toEqual([night, false]);
  return text;
}
const RING = "Ottilie sold her wedding ring to pay the vet and told only me.";

describe("a night that quotes a deleted memory", () => {
  test("loses the sentence and the one that refers straight back; the rest stays as it was, line for line", () => {
    expect(left(RING, "Rain on glass all evening. I heard that Ottilie sold her wedding ring to pay the vet. It made me want to sit still. The kettle sang.\n\nThen a hallway, long\nand blue. Somebody had left the boats out.")).toBe(
      "Rain on glass all evening. The kettle sang.\n\nThen a hallway, long\nand blue. Somebody had left the boats out.",
    );
  });

  test("loses a quotation that runs over two sentences, or over a line's end", () => {
    expect(left("She sold it. Nobody else was told.", "The lamp hummed. She sold it. Nobody else was told. I walked to the pier.")).toBe("The lamp hummed. I walked to the pier.");
    expect(left(RING, "Rain on glass. Ottilie sold her wedding\nring to pay the vet. The kettle sang\nand sang.")).toBe("Rain on glass. The kettle sang\nand sang.");
  });

  test("loses a short sentence made of its words too, wherever it stands", () => {
    expect(left("Ottilie sold her ring. She told only me and nobody else.", "Ottilie sold her ring.\n\nI walked to the pier. She told only me and nobody else. The boats were out.")).toBe("I walked to the pier. The boats were out.");
  });

  test("loses two entries that say it only together, among others without a full stop", () => {
    const memory = "Zebulon sold his old saddle, and with that money he paid the vet in Missoula.";
    expect(left(memory, "- the boats came in late\n- the kettle sang all evening\n- Zebulon sold saddle\n- paid vet Missoula\n- the mill wheel turned slowly\n- a lamp hummed over the yard")).toBe(
      "- the boats came in late\n- the kettle sang all evening\n- the mill wheel turned slowly\n- a lamp hummed over the yard",
    );
  });

  test("loses a list's entry with its mark, and a heading that names only what went", () => {
    expect(left("Jory drinks before noon every single day.", "## Jory's drinking\n\n- Jory drinks before noon every single day.\n\n## Swifts\n\n- The swifts came back.\n- The oven was cold.")).toBe("## Swifts\n\n- The swifts came back.\n- The oven was cold.");
  });

  test("loses the whole paragraph where it isn't plainly English", () => {
    expect(left("Ottilie hat ihren Ehering verkauft, um den Tierarzt zu bezahlen.", "Regen am Fenster. Ottilie hat ihren Ehering verkauft, um den Tierarzt zu bezahlen. Das blieb mir im Kopf.\n\nDanach ein langer Flur.")).toBe("Danach ein langer Flur.");
    expect(left("母は指輪を売って獣医に払った。", "雨が降っていた。母は指輪を売って獣医に払ったと聞いた。眠れなかった。\n\n青い廊下を歩いた。")).toBe("青い廊下を歩いた。");
  });

  test("goes whole when nothing would be left", () => {
    expect(left(RING, "Ottilie sold her wedding ring to pay the vet.")).toBeNull();
    expect(left(RING, "rain on glass and Ottilie sold her wedding ring to pay the vet and the kettle sang")).toBeNull();
  });

  test("is marked once, however often it is cut, and not at all when nothing matches", () => {
    const first = cutNight("Rain. Ottilie sold her wedding ring to pay the vet. The boats were out. The oven was cold.", likenessTo(store, [RING]))!.text;
    expect(cutNight(first, (t) => t.includes("boats"))!.text).toBe(`Rain. The oven was cold.\n\n${CUT_MARK}`);
    expect(cutNight(first, () => false)).toBeNull();
  });
});
