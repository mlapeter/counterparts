import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "..", "hooks", "sidebar");
const text = (rel: string): string => readFileSync(join(DIR, rel), "utf8");
const DECLARE = "declare module 'claude-code'";

test("the sidebar's shapes are the same in its contract and in the file its hooks import", () => {
  const contract = text("types/index.d.ts");
  const at = contract.indexOf(DECLARE);
  expect(at).toBeGreaterThan(0);
  const shapes = text("types/shapes.d.ts");
  expect(shapes.slice(shapes.indexOf("export type")).trim()).toBe(contract.slice(contract.indexOf("export type"), at).trim());
  expect(shapes).not.toContain(DECLARE);
});

test("no sidebar hook imports the contract itself (the directory refuses a `declare` there)", () => {
  const hooks = readdirSync(join(DIR, "hooks")).filter((f) => /\.tsx?$/.test(f));
  expect(hooks.length).toBeGreaterThan(5);
  for (const f of hooks) expect(text(`hooks/${f}`)).not.toMatch(/from ['"]\.\.\/types(?:\/index)?['"]/);
});
