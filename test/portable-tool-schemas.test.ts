/**
 * PORTABLE TOOL SCHEMAS (GM2, 2026-12-03). Gemini connected to the hosted server, listed all twelve
 * tools, and failed every chat that used them before calling one. Gemini's function declarations
 * take an OpenAPI-3 subset (`Schema` in the Gemini API reference): `type` is ONE value, an array
 * names its `items`, an `enum` holds strings, and one declaration it refuses fails them all.
 * Sources: https://ai.google.dev/api/caching#Schema (one `type`), the "Proto field is not
 * repeating, cannot start list" reports (discuss.ai.google.dev, type arrays), google/adk-python#3086
 * ("items: missing field"), and gemini-cli's own `["X","null"]` rewrite (google-gemini/gemini-cli#27228).
 *
 * This walks every tool's `inputSchema` on every list a server offers (Claude Code's and any other
 * host's, Desktop's, claude.ai's, which hosted serves to every connector) and fails on anything
 * outside that subset, so a `["string", "null"]` cannot come back. Kept, on the evidence:
 * `minimum`/`maximum`/`maxItems` (in Gemini's Schema), an empty `properties` on a tool's own object
 * (Phone's check_messages has one and works).
 * GM3 (2026-12-03): `additionalProperties` is refused too, anywhere. GM2 kept it on the word that
 * Phone serves it; Mike's Gemini API key showed otherwise: sent as `parameters` (the OpenAPI
 * subset Gemini's app evidently uses), six of our tools carrying it made the whole request a 400
 * ("Unknown name"), and the same request stripped of it called wake.
 */
import { describe, expect, test } from "bun:test";

import { toolDefinitions } from "../src/adapters/mcp/index.js";
import { CLAUDE_AI_HOST, DESKTOP_HOST } from "../src/adapters/hosts.js";
import { unportable } from "../src/adapters/mcp/portable-schema.js";

describe("every published tool schema is portable (Gemini's OpenAPI subset)", () => {
  const LISTS: [string, boolean | string][] = [
    ["Claude Code and other hosts", false],
    ["Desktop", DESKTOP_HOST],
    ["claude.ai and hosted connectors", CLAUDE_AI_HOST],
  ];
  for (const [label, host] of LISTS) {
    test(`${label}: no type arrays, null enums, bare arrays or unknown keywords`, () => {
      const tools = toolDefinitions(host);
      expect(tools.length).toBeGreaterThan(0);
      const found = tools.flatMap((t) => unportable(t["inputSchema"]).map((spot) => `${String(t["name"])}${spot}`));
      expect(found).toEqual([]);
    });
  }

  test("the walker itself catches what GM2 found", () => {
    expect(unportable({ type: "object", properties: { d: { type: ["string", "null"] } } })).toEqual(['.d: type ["string","null"]']);
    expect(unportable({ type: "object", properties: { f: { type: "array", items: { type: ["string", "object"] } } } })).toEqual(['.f[]: type ["string","object"]']);
    expect(unportable({ type: "object", properties: { r: { type: "string", enum: ["daily", null] } } })).toEqual(['.r: enum ["daily",null]']);
    expect(unportable({ type: "object", properties: { b: { type: "array" } } })).toEqual([".b: array without items"]);
    expect(unportable({ type: "object", properties: { a: { anyOf: [{ type: "string" }] } } })).toEqual([".a: keyword anyOf", ".a: type undefined"]);
    expect(unportable({ type: "object", properties: {} })).toEqual([]);
  });

  test("GM3: additionalProperties is refused in any form, at the top or nested", () => {
    expect(unportable({ type: "object", properties: {}, additionalProperties: false })).toEqual([": keyword additionalProperties"]);
    expect(unportable({ type: "object", properties: {}, additionalProperties: true })).toEqual([": keyword additionalProperties"]);
    expect(unportable({ type: "object", properties: { o: { type: "object", properties: { k: { type: "string" } }, additionalProperties: { type: "string" } } } })).toEqual([".o: keyword additionalProperties"]);
    expect(unportable({ type: "object", properties: { l: { type: "array", items: { type: "object", properties: { k: { type: "string" } }, additionalProperties: false } } } })).toEqual([".l[]: keyword additionalProperties"]);
  });

  test("GM3: no served list says additionalProperties anywhere, as text either", () => {
    for (const host of [false, DESKTOP_HOST, CLAUDE_AI_HOST] as const) {
      expect(JSON.stringify(toolDefinitions(host).map((t) => t["inputSchema"]))).not.toContain("additionalProperties");
    }
  });
});
