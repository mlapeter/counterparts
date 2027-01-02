/**
 * ONE PLAIN SENTENCE IN JAPANESE, CHINESE, THAI OR KOREAN IS A MEMORY, and a
 * fragment in them is still refused (2027-01-01, `encode/words.ts#floorMeasure`).
 * Through the real doors: `remember`, `session_end` and the console's `note`.
 * Invented words; a fresh folder per test. `test/node-smoke.ts` has the same
 * sentences under Node, whose word breaks are its own.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openStaticEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { run } from "../src/adapters/cli/index.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { contentFloor } from "../src/core/encode/index.js";
import { resolveStaticWeights } from "../src/core/embed/static.js";
import type { Embedder } from "../src/core/store/index.js";

const SENTENCES = {
  Japanese: "母は京都に住んでいる。",
  "Chinese, simplified": "我妈妈住在北京。",
  "Chinese, traditional": "我媽媽住在台北市。",
  Thai: "แม่ของฉันอยู่ที่เชียงใหม่",
  Korean: "엄마는 부산에 사신다.",
  "Japanese and English": "Yukiは東京で働いている。",
  "Korean and English": "김민수는 Google에서 일한다.",
  "Thai and English": "น้องมิ้นท์ทำงานที่ Google",
  "Japanese and an emoji": "Samは毎朝コーヒーを飲む☕️",
};
/** Names, stubs, pleasantries, a clause with its verb missing. */
const FRAGMENTS = ["東京", "田中さん", "テスト", "プレースホルダー", "母は京都", "北京", "占位符", "谢谢你", "没有", "กรุงเทพ", "ทดสอบ", "ขอบคุณครับ", "서울", "김민수", "감사합니다", "네 알겠습니다", "東京 ☕️", "☕️☕️☕️", "ㅋㅋㅋ ㅎㅎㅎ ㅠㅠㅠ"];

let dir: string;
const open: { close(): void }[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-words-"));
});
afterEach(() => {
  for (const c of open.splice(0)) c.close();
  rmSync(dir, { recursive: true, force: true });
});
function server(embed?: Embedder): McpServer {
  const s = openServer({ dir, session: "sess_words", scope: "/scope/one", ...(embed === undefined ? {} : { embed }) });
  open.push(s.counterpart);
  return s;
}
const bodies = (s: McpServer): string[] => s.counterpart.store.list({ type: "memory" }).map((id) => s.counterpart.store.row(id)!.body);

describe("through the real doors", () => {
  test("`remember` keeps each sentence as it was said, and refuses each fragment", async () => {
    const s = server();
    for (const [what, text] of Object.entries(SENTENCES)) {
      const r = (await s.call("remember", { content: text, kind: "fact" })).structuredContent;
      expect([what, r["stored"]]).toEqual([what, true]);
      expect(s.counterpart.store.row(String(r["id"]))?.body).toBe(text);
    }
    const before = bodies(s).length;
    for (const text of FRAGMENTS) {
      const r = await s.call("remember", { content: text, kind: "fact" });
      expect([text, r.structuredContent["stored"] === true]).toEqual([text, false]);
      expect(JSON.stringify(r)).toMatch(/content-(too-short|too-few-words|empty)/);
    }
    expect(bodies(s)).toHaveLength(before);
  });

  test("`session_end` keeps the sentences and not the fragments sent with them", async () => {
    const s = server();
    const memories = [...Object.values(SENTENCES), "東京", "占位符", "ทดสอบ", "감사합니다"].map((content) => ({ content, kind: "fact" }));
    await s.call("session_end", { session: "sess_words", memories });
    expect(bodies(s).sort()).toEqual(Object.values(SENTENCES).sort());
  });

  test("the console's `note` too", async () => {
    server(); // A store to note into: the console makes none.
    const said: string[] = [];
    const io = { out: (l: string) => void said.push(l), err: (l: string) => void said.push(l) };
    const note = (text: string): Promise<number> => run(["note", text, "--dir", dir], { io, env: { HOME: dir } } as never);
    for (const text of Object.values(SENTENCES)) expect([text, await note(text)]).toEqual([text, 0]);
    for (const text of ["東京", "占位符", "ทดสอบ", "감사합니다"]) expect([text, (await note(text)) === 0]).toEqual([text, false]);
    expect(bodies(server()).sort()).toEqual(Object.values(SENTENCES).sort());
  });
});

describe("the measure", () => {
  test("a text typed in pieces (a Mac's file names are) measures as the same text whole", () => {
    for (const t of [SENTENCES.Japanese, SENTENCES.Korean, "ペンギンが大好きだと言っていた"]) {
      const { chars, words } = contentFloor(t);
      expect(contentFloor(t.normalize("NFD"))).toMatchObject({ ok: true, chars, words });
    }
  });

  test("English, and every alphabet with spaces, measures as it did: characters and the gaps between", () => {
    for (const [t, chars, words] of [
      ["Mike uses bun, not npm", 21, 5],
      ["Mom lives in Ohio", 17, 4],
      ["Sam is vegan now", 16, 4],
      ["I ❤️ NY", 4, 2],
      ["1️⃣ first 2️⃣ second", 16, 4],
      ["👩‍👩‍👧 family trip", 11, 2],
      ["café au lait", 12, 3],
      ["café au lait".normalize("NFD"), 12, 3],
      ["résumé updated".normalize("NFD"), 15, 3],
      ["Мама живёт в Киеве.", 18, 4],
    ] as const) {
      const f = contentFloor(t);
      expect([t, f.chars, f.words]).toEqual([t, chars, words]);
    }
  });
});

describe("the meaning table can't tell these words apart", () => {
  test.skipIf(resolveStaticWeights({ env: {} }) === null)("so a sentence about the father does not mark the one about the mother as out of date", async () => {
    const s = server(openStaticEmbedder({ env: {} }).embed);
    for (const d of ["2026-09-01", "2026-09-02"]) s.counterpart.store.advanceClock(d);
    await s.call("remember", { content: "私の母は京都に住んでいます。", kind: "fact" });
    const r = (await s.call("remember", { content: "私の父は京都に住んでいます。", kind: "fact" })).structuredContent;
    expect(r["stored"]).toBe(true);
    expect(r["slot"]).toBeUndefined();
  });

  test.skipIf(resolveStaticWeights({ env: {} }) === null)("and the nights leave both as they are, like two English sentences", async () => {
    const s = server(openStaticEmbedder({ env: {} }).embed);
    const c = s.counterpart;
    c.store.advanceClock("2026-09-01");
    const said = ["母は京都に住んでいる。", "父は京都に住んでいる。", "我妈妈住在北京。", "我爸爸住在北京。", "엄마는 부산에 사신다.", "아빠는 부산에 사신다.", "แม่ของฉันอยู่ที่เชียงใหม่", "พ่อของฉันอยู่ที่เชียงใหม่", "The ferry to the island leaves at seven.", "Odile keeps bees behind the greenhouse."];
    const ids: string[] = [];
    for (const content of said) ids.push(String((await s.call("remember", { content, kind: "fact" })).structuredContent["id"]));
    for (const date of ["2026-09-02", "2026-09-03", "2026-09-04"]) await c.sessionEnd({ date });
    const after = ids.map((id) => c.store.row(id)!);
    expect(after.map((r) => r.body)).toEqual(said);
    for (const r of after) expect([r.body, r.archived, r.superseded_by, r.fade]).toEqual([r.body, 0, null, 1]);
    const rows = (sql: string): number => c.store["ops"].get<{ n: number }>(sql)!.n;
    expect(rows("SELECT COUNT(*) AS n FROM contradictions")).toBe(0);
    expect(rows("SELECT COUNT(*) AS n FROM derivations")).toBe(0);
  });
});
