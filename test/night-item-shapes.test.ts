/**
 * S1 (2026-11-30): the night writers' list and object fields publish their
 * item shapes on every host. Trim PR 2 (#822) left them bare, and on 0.4.0
 * the page writer's `setDown` reached the engine on 1 of 6 writes. Pure: reads
 * the published tool definitions only, no store.
 */
import { describe, expect, test } from "bun:test";

import { toolDefinitions } from "../src/adapters/mcp/tools.js";
import { CLAUDE_AI_HOST, DESKTOP_HOST } from "../src/adapters/hosts.js";

type Schema = Record<string, unknown>;
const props = (s: unknown): Record<string, Schema> => ((s as Schema)["properties"] ?? {}) as Record<string, Schema>;
const itemKeys = (s: Schema | undefined): string[] => Object.keys(props((s?.["items"] ?? {}) as Schema)).sort();

for (const [label, host] of [["Claude Code", false], ["Desktop", DESKTOP_HOST], ["claude.ai", CLAUDE_AI_HOST]] as const) {
  describe(`S1: the night's item shapes, as ${label} is served them`, () => {
    const defs = toolDefinitions(host) as Schema[];
    const input = (name: string): Record<string, Schema> => {
      const d = defs.find((x) => x["name"] === name);
      if (d === undefined) throw new Error(`no ${name}`);
      return props(d["inputSchema"]);
    };

    test("self_page: setDown items are { line, why, skill } with line and why required; claims items { text, cites }", () => {
      const p = input("self_page");
      expect(itemKeys(p["setDown"])).toEqual(["line", "skill", "why"]);
      expect((p["setDown"]?.["items"] as Schema)["required"]).toEqual(["line", "why"]);
      expect(itemKeys(p["claims"])).toEqual(["cites", "text"]);
    });

    test("reflect: page carries text, cites, short, claims and setDown with their item shapes; every finish list has its items", () => {
      const r = input("reflect");
      const page = props(r["page"]);
      expect(Object.keys(page).sort()).toEqual(["cites", "claims", "setDown", "short", "text"]);
      expect(itemKeys(page["setDown"])).toEqual(["line", "skill", "why"]);
      expect(itemKeys(page["claims"])).toEqual(["cites", "text"]);
      expect(Object.keys(props(r["share"])).sort()).toEqual(["cites", "text"]);
      expect(Object.keys(props(r["beliefs"])).sort()).toEqual(["adopt", "births", "filings", "retire"]);
      expect(itemKeys(r["feelings"])).toEqual(["carried_by", "core", "emotion", "id", "strength"]);
      expect(itemKeys(r["about"])).toEqual(["about", "id", "why"]);
      expect(itemKeys(r["core"])).toEqual(["decision", "id", "why"]);
      expect(itemKeys(r["traits"])).toEqual(["axis", "carried_by", "id", "strength", "toward"]);
      expect(itemKeys(r["closeNow"])).toEqual(["id", "shows", "why"]);
    });

    test("dream: the tagging child's answers have item shapes where they are served", () => {
      const d = input("dream");
      if (host === CLAUDE_AI_HOST) {
        expect(d["tagged"]).toBeUndefined();
        return;
      }
      expect(itemKeys(d["tagged"])).toEqual(["id", "tags"]);
      expect(itemKeys(d["merges"])).toEqual(["a", "b", "same"]);
      expect(itemKeys(d["kinds"])).toEqual(["id", "kind"]);
    });

    test("no night field is published bare", () => {
      const bare = (s: Schema): boolean => (s["type"] === "array" && s["items"] === undefined) || (s["type"] === "object" && s["properties"] === undefined);
      for (const name of ["self_page", "reflect", "dream"]) {
        const found = Object.entries(input(name)).filter(([, s]) => bare(s)).map(([k]) => k);
        expect(`${name}: ${found.join(",")}`).toBe(`${name}: `);
      }
    });
  });
}
