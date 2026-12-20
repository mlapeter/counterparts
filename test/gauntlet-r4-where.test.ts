/**
 * GAUNTLET-R4 item A (2026-12-20): `claude-ai:` is not said as a place. Every AI on a hosted account files under that
 * one scope, so "learned … in claude-ai:" told a reader nothing, and ChatGPT read it as "Claude wrote this". A folder
 * and `claude-desktop:` are said as before; the row's scope is unchanged. A temp store per test; invented words.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { provenanceOf, provenanceParts, shownTitle } from "../src/adapters/mcp/deliberate.js";

let dir: string;
let c: Counterpart;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cp-r4-where-"));
  c = Counterpart.open({ dir });
});
afterEach(() => {
  c.close();
  rmSync(dir, { recursive: true, force: true });
});

function put(body: string, scope: string): string {
  const day = c.store.livedDay();
  return c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 }, physics: { birthDay: day, lastUsedDay: day }, origin: { session: "11111111-1111-4111-8111-111111111111", scope } });
}

describe("GAUNTLET-R4 A: where a memory was written", () => {
  test("claude-ai: is not said; a folder (home as ~) and claude-desktop: are", () => {
    const hosted = put("The kettle whistles twice before it boils.", "claude-ai:");
    const desktop = put("The porch light flickers in the wind.", "claude-desktop:");
    const folder = put("The garden plan lives in a notebook.", `${homedir()}/projects/garden`);
    expect(provenanceParts(c.store, hosted)?.where).toBeNull();
    expect(provenanceOf(c.store, hosted) ?? "").not.toContain("claude-ai");
    expect(provenanceParts(c.store, desktop)?.where).toBe("claude-desktop:");
    expect(provenanceParts(c.store, folder)?.where).toBe("~/projects/garden");
    expect(provenanceOf(c.store, folder) ?? "").toContain("~/projects/garden");
    // The row keeps its place key.
    expect(c.store.row(hosted)?.origin_scope).toBe("claude-ai:");
  });

  test("a hosted handoff's title is shown as Handoff; Desktop's and a folder's keep their place", () => {
    expect(shownTitle("Handoff — claude-ai:")).toBe("Handoff");
    expect(shownTitle("Handoff — claude-desktop:")).toBe("Handoff — claude-desktop:");
    expect(shownTitle("Handoff — /home/robin/garden")).toBe("Handoff — /home/robin/garden");
    expect(shownTitle(null)).toBeNull();
  });
});
