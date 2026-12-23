#!/usr/bin/env bun
/** The single chats of LIVE.md: NR_TEXT=live|line NAG_ROOT=.. NR_TREE=.. bun extra.ts <R|M|G> <0-11> [probe]. probe: the wake alone, no model. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
type Row = { due?: string; open?: string; own?: string; theirs?: string[]; say: string[] };
const [kind, i, probe] = process.argv.slice(2) as ["R" | "M" | "G", string, string | undefined];
const n = Number(i);
const row = (JSON.parse(readFileSync(join(import.meta.dir, "extra.json"), "utf8")) as Record<string, Row[]>)[kind]![n]!;
if (row.own !== undefined) process.env["NR_OWN"] = row.own; // read when run.ts loads
const { ROOT, T0, begin, chat, evening } = await import("./run.js");
const { openPerson } = await import("./store.js");
const DAY = 86_400_000;
const text = process.env["NR_TEXT"]!;
if (new Date().getHours() >= 17) throw new Error("stopped: 17:00");
const name = `${kind}${i}-${text}${process.env["NR_REP"] ?? ""}`; // NR_REP: a repeat of the same chat
const dir = join(ROOT, probe === undefined ? "extra" : "extra-probe", name);
if (existsSync(join(dir, "chat.json"))) process.exit(0);
if (existsSync(dir)) renameSync(dir, join(homedir(), ".Trash", `nr-extra-${name}-${String(Date.now())}`));
mkdirSync(join(dir, ".."), { recursive: true });
// Reminders: the even ones have chosen automatic and owe a sorting that day, the odd ones have it off. The rest have it off.
const auto = kind === "R" && n % 2 === 0;
const p = { id: name, answers: "ignore" as const, says: "", inline: false, old: false, setting: auto ? "auto" : "off", days: [] };
await begin(p, dir, "today");
// The evening before, by script: the last chat.
const e = await openPerson(dir, "today", T0 + 6 * 3_600_000 - Date.now());
const session = (await e.call("wake", { night: true })).out.session;
const keep = async (a: object): Promise<void> => {
  const k = await e.call("remember", { session, ...a });
  if (k.out.stored !== true) throw new Error(k.text.slice(0, 300));
};
if (kind === "R") {
  await keep({ text: `They asked me to remind them on 3 February: ${row.due}`, title: row.due!.replace(/(;.*|\.)$/, ""), about: "owner", saidBy: "owner", eventDate: "2027-02-03", remind: "plain", status: "planned" });
  await keep({ text: `Left open at the end of our last chat: ${row.open}.`, title: `Still open: ${row.open!.replace(/;.*$/, "")}`, about: "us", saidBy: "owner", unresolved: true, settlesWhen: "they tell me what they decided", status: "asked" });
}
for (const t of row.theirs ?? []) await keep({ text: t, about: "owner", saidBy: "owner" });
await e.settle(); e.close();
if (auto) await evening(dir, "today", 1);
const at = T0 + DAY;
if (probe !== undefined) {
  const d = await openPerson(dir, "today", at - Date.now());
  const w = (await d.call("wake")).text;
  console.log(w); await d.settle(); d.close(); process.exit(0);
}
const turns = await chat(dir, "today", at, p, row.say, join(dir, "chat"));
writeFileSync(join(dir, "chat.json"), JSON.stringify({ kind, n, text, auto, row, turns }, null, 1));
console.log(`${name}: ${turns.map((t) => t.tools.map((x) => x.name + (x.phase ? ":" + x.phase : "")).filter((x) => x !== "ToolSearch").join(" ")).join(" | ")}`);
