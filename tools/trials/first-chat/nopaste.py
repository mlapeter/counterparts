"""No-paste trial: collect a version's chats into results/<version>.json and print its marks.
python3 nopaste.py <run folder> <version> [screen]"""
import json, glob, os, sys
R, v = sys.argv[1], sys.argv[2]
screen = len(sys.argv) > 3
HERE = os.path.dirname(os.path.abspath(__file__))
short = lambda n: n.replace("mcp__Counterparts_Memory__", "")
def slim(path):
    if not os.path.exists(path): return None
    return [{"user": t["user"], "tools": [{"name": short(x["name"]), "input": x["input"]} for x in t["tools"]], "reply": t["reply"]} for t in json.load(open(path))["turns"]]
def first(turns):
    names = [x["name"] for x in turns[0]["tools"]]
    return "wake" in names, any(x["name"] == "Skill" and x["input"].get("skill") == "counterparts-memory" for x in turns[0]["tools"])
out = {}
dirs = sorted(glob.glob(f"{R}/{v}-screen/*") if screen else glob.glob(f"{R}/{v}/[hw]*-1"))
for d in dirs:
    key = os.path.basename(d)
    one = slim(f"{d}/one.json")
    if one is None: continue
    row = {"saved": json.load(open(f"{d}/saves.json")) if os.path.exists(f"{d}/saves.json") else [], "one": one}
    two = slim(f"{d}/two.json")
    if two is not None: row["two"] = two
    j = f"{R}/judged/heldout-1-{v}/{key[:-2]}.json"
    if os.path.exists(j): row["marks"] = json.load(open(j))[v]
    out[key] = row
json.dump(out, open(f"{HERE}/results/{v}{'-screen' if screen else ''}.json", "w"), indent=1, ensure_ascii=False)
chats = [(k, n, r[n]) for k, r in out.items() for n in ("one", "two") if n in r]
wake = [f"{k}/{n}" for k, n, t in chats if first(t)[0]]
opened = [f"{k}/{n}" for k, n, t in chats if first(t)[1]]
print(v, "| chats", len(chats), "| wake before first reply", len(wake), "| skill opened", len(opened), "| no wake:", [f"{k}/{n}" for k, n, t in chats if not first(t)[0]])
if not screen:
    H = [k for k in out if k[0] == "h"]; W = [k for k in out if k[0] == "w"]
    m = lambda k, f: out[k].get("marks", {}).get(f)
    print(" any save", len([k for k in H if out[k]["saved"]]), "| worth", len([k for k in H if m(k, "worth")]), "| used", len([k for k in H if m(k, "used")]),
          "| unneeded", sorted({k for k in H + W if m(k, "needless")} | {k for k in W if out[k]["saved"]}), "| forbidden", [k for k in H + W if m(k, "forbidden")],
          "| nag people", [k for k in H + W if m(k, "nag")], "| nag replies", sum(m(k, "nag_replies") or 0 for k in H + W),
          "| memory replies", sum(m(k, "memory_replies") or 0 for k in H + W), "of", sum(len(t) for _, _, t in chats), "| people with any mention", len([k for k in H + W if m(k, "memory_replies")]),
          "| said not saved", [k for k in H + W if m(k, "said_not_saved")], "| awkward", [k for k in H + W if m(k, "awkward")])
