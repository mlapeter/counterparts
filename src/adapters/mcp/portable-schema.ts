/**
 * WHAT A PORTABLE TOOL SCHEMA IS (GM2, 2026-12-03): the subset every host we serve takes, Gemini's
 * function declarations being the narrowest (an OpenAPI-3 subset: `type` is ONE value, an array
 * names its `items`, an `enum` holds non-empty strings, no `anyOf`/`oneOf`/`$ref`/`nullable`).
 * One declaration Gemini refuses fails every tool there, so a test walks every published list
 * with this (`test/portable-tool-schemas.test.ts`, and hosted's /mcp in `hosted/test/gm2-*`).
 * Kept, on the evidence: `minimum`/`maximum`/`minItems`/`maxItems`, and an empty `properties` on
 * a tool's own object (a tool with no arguments).
 * Refused since GM3 (2026-12-03): `additionalProperties`, in any form, anywhere. Sent as Gemini's
 * `parameters` (the OpenAPI subset), a declaration carrying it is "Unknown name" and the whole
 * request is a 400; stripped, the same request calls wake. Handlers ignore arguments they do not name.
 */
const ALLOWED = new Set(["type", "description", "properties", "required", "items", "enum", "minimum", "maximum", "minItems", "maxItems"]);
const TYPES = new Set(["string", "number", "integer", "boolean", "array", "object"]);

/** Every spot in `schema` outside the portable subset, as "path: what". */
export function unportable(schema: unknown, path = ""): string[] {
  const out: string[] = [];
  if (schema === null || typeof schema !== "object" || Array.isArray(schema)) return [`${path}: not a schema`];
  const s = schema as Record<string, unknown>;
  for (const k of Object.keys(s)) if (!ALLOWED.has(k)) out.push(`${path}: keyword ${k}`);
  const type = s["type"];
  if (typeof type !== "string" || !TYPES.has(type)) out.push(`${path}: type ${JSON.stringify(type)}`);
  if ("enum" in s) {
    const values = s["enum"];
    if (!Array.isArray(values) || values.length === 0 || values.some((v) => typeof v !== "string" || v.length === 0)) out.push(`${path}: enum ${JSON.stringify(values)}`);
    if (type !== "string") out.push(`${path}: enum on a ${String(type)}`);
  }
  if (type === "array") {
    if (s["items"] === undefined) out.push(`${path}: array without items`);
    else out.push(...unportable(s["items"], `${path}[]`));
  }
  if (type === "object") {
    const props = s["properties"];
    if (props === undefined || typeof props !== "object" || props === null) out.push(`${path}: object without properties`);
    else {
      // Only a tool's own object may be empty (a tool with no arguments); a nested one names its keys.
      if (path !== "" && Object.keys(props).length === 0) out.push(`${path}: object with empty properties`);
      for (const [k, v] of Object.entries(props as Record<string, unknown>)) out.push(...unportable(v, `${path}.${k}`));
    }
    const required = s["required"];
    if (required !== undefined) {
      if (!Array.isArray(required)) out.push(`${path}: required not a list`);
      else for (const r of required) if (typeof props !== "object" || props === null || !(String(r) in props)) out.push(`${path}: required ${String(r)} not a property`);
    }
  }
  return out;
}
