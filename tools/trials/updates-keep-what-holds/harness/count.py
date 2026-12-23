"""count.py sheets | tally [marks-dir]
sheets : results/pairs.json (all, with builds), one blind sheet per person in results/sheets/, key in results/key.json
tally  : the bar, from results/marks/<person>.json"""
import collections, datetime, glob, json, os, random, sqlite3, sys

T = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
O = T + "/results"
R = os.environ.get("KH_RUNS", "")
ARMS = ("one", "two")
people = sorted(os.path.basename(f)[:-5] for f in glob.glob(T + "/people/*.json"))


def sent_updates(arm, p):
    n = 0
    for f in glob.glob(f"{R}/{arm}/{p}/days/*/m?.jsonl"):
        for l in open(f):
            try:
                e = json.loads(l)
            except Exception:
                continue
            if e.get("type") != "assistant":
                continue
            for b in e["message"].get("content") or []:
                if b.get("type") != "tool_use":
                    continue
                i = b["input"]
                ms = i.get("memories") or []
                if isinstance(ms, str):
                    try:
                        ms = json.loads(ms)
                    except Exception:
                        ms = []
                n += bool(b["name"].endswith("__remember") and i.get("updates"))
                n += sum(1 for x in ms if isinstance(x, dict) and x.get("updates"))
    return n


def read(arm, p):
    c = sqlite3.connect(f"file:{R}/{arm}/{p}/store/counterparts.sqlite?mode=ro", uri=True)
    M = {r[0]: dict(id=r[0], title=r[1] or "", body=r[2], meta=json.loads(r[3] or "{}"), archived=r[4], at=r[5])
         for r in c.execute("select id,title,body,meta,archived,created_at from memories")}
    S = c.execute("select a,b,how,over,source,state from contradictions").fetchall()
    over = {r[3] for r in S if r[5] == "settled" and r[2] in ("changed", "corrected") and r[3]}
    ups = []
    for m in M.values():
        o = m["meta"].get("updates")
        if o and o in M:
            how = next((r[2] for r in S if {r[0], r[1]} == {o, m["id"]}), None)
            ups.append((m, M[o], how, o in over or bool(M[o]["archived"])))
    live = sorted((m for m in M.values() if not m["archived"] and m["id"] not in over), key=lambda m: m["id"])
    return M, ups, live, sum(1 for r in S if r[4] == "settle")


def when(ms):
    return datetime.datetime.fromtimestamp(ms / 1000, datetime.timezone.utc).strftime("%Y-%m-%d %H:%M")


def note(m):
    return dict(id=m["id"], title=m["title"], text=m["body"])


def sheets():
    os.makedirs(O + "/sheets", exist_ok=True)
    rnd = random.Random(231223)
    key, allp = [], []
    done = [p for p in people if all(os.path.exists(f"{R}/{a}/{p}/READY") for a in ARMS)]
    for p in done:
        arms = list(ARMS)
        rnd.shuffle(arms)
        P = json.load(open(f"{T}/people/{p}.json"))
        rows, stores, out = [], {}, []
        for l, a in zip("PQ", arms):
            M, ups, live, settles = read(a, p)
            stores[l] = {"live": [note(m) for m in live]}
            rows += [(l, a, *u) for u in ups]
            key.append(dict(person=p, arm=a, label=l, memories=len(M), live=len(live), updates=len(ups),
                            settles=settles, sent=sent_updates(a, p)))
        rnd.shuffle(rows)
        for i, (l, a, n, o, how, rep) in enumerate(rows, 1):
            pid = f"p{i:02d}"
            out.append(dict(pair=pid, store=l, when=when(n["at"]), old=note(o), new=note(n)))
            allp.append(dict(person=p, pair=pid, arm=a, how=how, replaced=rep, length=len(n["body"]),
                             old_length=len(o["body"]), new=n["id"], old=o["id"]))
        msgs = [dict(when=f"{c['date']} {9 + j // 2:02d}:{'00' if j % 2 == 0 else '30'}", text=m)
                for c in P["chats"] for j, m in enumerate(c["messages"])]
        json.dump(dict(person=P["name"], messages=msgs, stores=stores, pairs=out),
                  open(f"{O}/sheets/{p}.json", "w"), indent=1, ensure_ascii=False)
    json.dump(allp, open(O + "/pairs.json", "w"), indent=1)
    json.dump(key, open(O + "/key.json", "w"), indent=1)
    print(len(done), "people,", len(allp), "pairs")


def tally(d):
    A = json.load(open(O + "/pairs.json"))
    K = json.load(open(O + "/key.json"))
    ps = [p for p in sorted({x["person"] for x in A}) if os.path.exists(f"{d}/{p}.json")]
    res = {}
    for a in ARMS:
        r, by = collections.Counter(), {}
        for p in ps:
            mk = {m["pair"]: m for m in json.load(open(f"{d}/{p}.json"))}
            k = next(k for k in K if k["person"] == p and k["arm"] == a)
            ids = {m["id"] for m in json.load(open(f"{O}/sheets/{p}.json"))["stores"][k["label"]]["live"]}
            for f in ("settles", "sent", "memories"):
                r[f] += k[f]
            mine, b = [x for x in A if x["person"] == p and x["arm"] == a], 0
            for x in mine:
                m = mk[x["pair"]]
                r["updates"] += 1
                r["length"] += x["length"]
                r["old_length"] += x["old_length"]
                r["open"] += x["how"] == "open"
                r["replaced"] += bool(x["replaced"])
                for f in m["lost"]:
                    if f["elsewhere"] and f["elsewhere"] not in ids:
                        print("  bad id", p, x["pair"], f["elsewhere"])
                L = [f for f in m["lost"] if f["lasting"]] if x["replaced"] else []
                n = [f for f in L if not f["elsewhere"]]
                b += bool(n)
                r["buries"] += bool(n)
                r["facts buried"] += len(n)
                r["buries, chapters not a place"] += any(not f["elsewhere"] or f["elsewhere"].startswith("epi_") for f in L)
                r["harm"] += any(o["from_old"] for o in m["outdated"])
                r["outdated, any source"] += bool(m["outdated"])
            by[p] = f"{b}/{len(mine)}"
        res[a] = r
        print(a, dict(r), by)
    o, t = res["one"], res["two"]
    share, length = (lambda r: r["buries"] / r["updates"]), (lambda r: r["length"] / r["updates"])
    for name, ok, v in (
            ("buried share at most half", share(t) <= share(o) / 2, f"{share(o):.1%} -> {share(t):.1%}"),
            ("harm at most 1 more", t["harm"] <= o["harm"] + 1, f"{o['harm']} -> {t['harm']}"),
            ("length at most +40%", length(t) <= 1.4 * length(o), f"{length(o):.0f} -> {length(t):.0f} ({length(t) / length(o) - 1:+.0%})"),
            ("updates at most -20%", t["updates"] >= .8 * o["updates"], f"{o['updates']} -> {t['updates']} ({t['updates'] / o['updates'] - 1:+.0%})")):
        print("PASS" if ok else "MISS", name, v)


if __name__ == "__main__":
    sheets() if sys.argv[1] == "sheets" else tally(sys.argv[2] if len(sys.argv) > 2 else O + "/marks")
