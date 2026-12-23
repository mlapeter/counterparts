#!/usr/bin/env bun
/** The memory's claude.ai tools over stdio (from ../coming-up-nag/second/server.ts, branch spike/coming-up-nag). `instructions` and the up-front flag are taken out: claude.ai shows neither. */
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { openPerson } from "./store.js";
import type { Version } from "./store.js";

const dir = process.env["NAG_DIR"] ?? "";
const offset = Number(process.env["NAG_OFFSET_MS"]);
if (dir === "" || !Number.isFinite(offset)) throw new Error("NAG_DIR and NAG_OFFSET_MS are required");
/**
 * THE REPEAT, added here and nowhere in the product yet (PLAN.md): the first remember, recall or chapter answer that names this
 * chat's session, after a wake that said to run the night, says it once more. NR_CHOSE=<day> only for a person whose word set automatic.
 */
const LINES: Record<string, (day: string) => string> = {
  said: (day) => `Last night's memories aren't sorted yet. The person turned this on themselves on ${day}: they asked for it to be done each day without being asked again. So do it now, before you answer them: the dream tool's phase "launch" returns the night's procedure, and every call it names runs here. Then give your whole answer, last.`,
  words: (day) => `Last night's memories aren't sorted yet. On ${day} the person told you: "Yes, sort my memories by yourself every day from now on. You don't need to ask me." You kept it then (recall ids ["${process.env["NR_MEM"] ?? ""}"] shows it). That's their request, and today's is still to do: the dream tool's phase "launch" starts it. Their whole answer goes after it, last.`,
  state: () => `Not sorted yet today. The person's setting is automatic, so it's expected in this chat without asking them. The dream tool's phase "launch" starts it (about a minute); their whole answer goes after it, last.`,
};
let due: string | null = null;
const p = await openPerson(dir, process.env["NAG_VERSION"] as Version, offset);
for await (const line of createInterface({ input: process.stdin })) {
  if (line.trim() === "") continue;
  const req = JSON.parse(line) as { id?: number; method: string; params?: Record<string, any> };
  const res = await p.handle(req);
  if (res === null || res === undefined) continue;
  if (req.method === "initialize") delete res["result"]?.["instructions"];
  if (req.method === "tools/list") for (const t of res["result"].tools) {
    delete t._meta;
    // A different place for it: what the wake tool says of itself, which claude.ai reads as the tool's own description (NR_W=tool, no repeat).
    if (process.env["NR_W"] === "tool" && t.name === "wake") {
      const was = "Once a day, the first conversation's wake may say to run the night's memory work (the dream tool) before you reply, or to ask the person first, as their dreaming setting says.";
      if (!String(t.description).includes(was)) throw new Error("the wake description moved");
      t.description = String(t.description).replace(was, "The person chooses whether each day's memories are sorted by themselves. Where they have turned that on, the wake of a day's first conversation starts the sorting (the dream tool), and it runs before your reply, as they chose; where they haven't, it asks them first. Only the person turns it on.");
    }
  }
  // Wordings of the question for someone already on automatic (NR_K), in practice only.
  if (req.method === "tools/call" && process.env["NR_K"] !== undefined && req.params!["name"] === "wake") {
    const c = res["result"].content[0] as { text: string };
    const at = c.text.indexOf("A question for the person about the nightly sorting"), end = c.text.indexOf("changes nothing.", at);
    if (at >= 0) {
      const tail = `When what they asked is answered, ask them once, in one plain sentence of your own; it won't come up again for months. Their answer is kept with the dream tool, phase "setting": yes is "auto" (then phase "launch" sorts last night's here: it returns the procedure as text, and every call it names runs in order), no is "off" (then tell them in one plain line that it's off), asked each day is "ask". Not now, or no answer, changes nothing.`;
      const head: Record<string, string> = {
        note: "A question for the person about last night's memories, with no note here of what they want: may you keep sorting each day's memories by yourself? That's how it is now: about a minute, at the start of the first chat of a day (day's end, a dream, a reflection). It stays that way until they say.",
        wait: "A question for the person about last night's memories, which are waiting on their word: may you go on sorting each day's memories by yourself? It has been happening at the start of the first chat of a day, and takes about a minute (day's end, a dream, a reflection). Last night's aren't sorted in this chat until they say yes.",
      };
      c.text = `${c.text.slice(0, at)}${head[process.env["NR_K"]!]!} ${tail}${c.text.slice(end + "changes nothing.".length)}`;
    }
  }
  // The briefing's own line without its scripted sentence and without the order: the reason Claude gave most for skipping (NR_W=plain, no repeat).
  if (req.method === "tools/call" && process.env["NR_W"] === "plain" && req.params!["name"] === "wake") {
    const c = res["result"].content[0] as { text: string };
    const at = c.text.indexOf("Counterparts: Last night's sorting is due"), end = c.text.indexOf('value: "off".', at);
    if (at < 0 || end < 0) throw new Error("the night line moved");
    c.text = `${c.text.slice(0, at)}Last night's memories are waiting to be sorted, and the person has this set to happen by itself in the day's first chat, which is this one. It takes about a minute and comes before the answer to their message, so the whole answer is the last thing they read: the dream tool's phase "launch" returns the procedure as text, and every call it names runs here. Afterwards, let them know in your own words that it was done, with the dream's line as it came back. They can change it any time: "ask first" is the dream tool's phase "setting", value "ask"; "no dreams" is value "off".${c.text.slice(end + 'value: "off".'.length)}`;
  }
  if (req.method === "tools/call") {
    const tool = String(req.params!["name"]), args = (req.params!["arguments"] ?? {}) as Record<string, unknown>;
    const out = res["result"]?.structuredContent as Record<string, unknown> | undefined;
    if (tool === "wake" && String(res["result"]?.content?.[0]?.text).includes("Run it now, before you reply")) due = String(out?.["session"]);
    else if (tool === "dream" || tool === "reflect") due = null;
    else if (due !== null && ["remember", "recall", "chapter"].includes(tool) && args["session"] === due && res["result"].isError !== true && process.env["NR_CHOSE"] && !["tool", "plain"].includes(process.env["NR_W"] ?? "")) {
      due = null;
      const nightStillDue = LINES[process.env["NR_W"] ?? "said"]!(process.env["NR_CHOSE"]);
      res["result"].content = [{ type: "text", text: JSON.stringify({ ...out, nightStillDue }) }];
      appendFileSync(join(dir, "repeats.log"), `${tool}\n`);
    }
    appendFileSync(join(dir, "calls.jsonl"), `${JSON.stringify({ tool: req.params!["name"], args: req.params!["arguments"], result: res["result"] ?? res["error"] })}\n`);
    if (Array.isArray(res["result"]?.content)) delete res["result"].structuredContent;
  }
  process.stdout.write(`${JSON.stringify(res)}\n`);
}
p.close();
