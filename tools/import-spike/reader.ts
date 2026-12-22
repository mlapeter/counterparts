/**
 * Reads a ChatGPT data export (`conversations.json`, or a folder of
 * `conversations-NNN.json` shards) into dated sittings: one conversation on one
 * local day. There is no published schema; the shape here is from third-party
 * readers. Only the branch the person ended on is read (`current_node` back to
 * the root); edited and regenerated branches are left out.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export interface Turn { readonly at: number; readonly who: "person" | "ai"; readonly text: string }
export interface Sitting { readonly id: string; readonly title: string; readonly date: string; readonly resumed: boolean; readonly turns: Turn[] }

type Obj = Record<string, any>;

export function localDate(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

function textOf(content: Obj | undefined): string {
  if (content?.["content_type"] !== "text" && content?.["content_type"] !== "multimodal_text") return "";
  return ((content["parts"] as unknown[]) ?? []).map((p) => (typeof p === "string" ? p : "[image or file]")).join("\n").trim();
}

export function readExport(path: string, timeZone: string): Sitting[] {
  const files = statSync(path).isDirectory()
    ? readdirSync(path).filter((f) => /^conversations(-\d+)?\.json$/.test(f)).sort().map((f) => join(path, f))
    : [path];
  const out: Sitting[] = [];
  for (const conv of files.flatMap((f) => JSON.parse(readFileSync(f, "utf8")) as Obj[])) {
    const chain: Obj[] = [];
    const seen = new Set<string>();
    for (let id: string | null = conv["current_node"]; id && !seen.has(id); id = conv["mapping"][id]?.parent ?? null) {
      seen.add(id);
      const m = conv["mapping"][id]?.message;
      if (m) chain.unshift(m);
    }
    let last = Number(conv["create_time"]) * 1000;
    const byDay = new Map<string, Turn[]>();
    for (const m of chain) {
      if (typeof m["create_time"] === "number") last = m["create_time"] * 1000;
      const role = m["author"]?.role;
      const text = textOf(m["content"]);
      if (role !== "user" && role !== "assistant") continue;
      if (text === "" || (m["recipient"] ?? "all") !== "all" || m["metadata"]?.is_visually_hidden_from_conversation) continue;
      const day = localDate(last, timeZone);
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day)!.push({ at: last, who: role === "user" ? "person" : "ai", text });
    }
    let n = 0;
    const cid = String(conv["conversation_id"] ?? conv["id"]).slice(0, 8);
    for (const [date, turns] of byDay) out.push({ id: `${cid}-${date}`, title: String(conv["title"] ?? ""), date, resumed: n++ > 0, turns });
  }
  return out.sort((a, b) => a.turns[0]!.at - b.turns[0]!.at);
}
