"""count.py sheets | tally [marks-dir]
sheets : results/pairs.json (with versions), one blind sheet per person in results/sheets/, results/key.json
tally  : the bar, from results/marks/<person>.json. Rules: PLAN.md"""
import collections, datetime, glob, json, os, random, sqlite3, sys

T = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
O = T + "/results"
R = os.environ.get("KH_RUNS", "")
ARMS = ("one", "two")
SAME_TURN = 15 * 60_000  # chat turns are 30 minutes of story time apart and take a minute or two


def read(p, side):
    c = sqlite3.connect(f"file:{R}/lives/{p}-{side}/store/counterparts.sqlite?mode=ro", uri=True)
    M = {r[0]: dict(id=r[0], title=r[1] or "", body=r[2], meta=json.loads(r[3] or "{}"), archived=r[4], at=r[5], type=r[6], ses=r[7])
         for r in c.execute("select id,title,body,meta,archived,created_at,type,origin_session from memories")}
    S = c.execute("select a,b,how,over,source,state from contradictions").fetchall()
    over = {r[3] for r in S if r[5] == "settled" and r[2] in ("changed", "corrected") and r[3]}
    # saved in a chat: its id came back in one of the chat's own tool answers (`remember` files under "mcp", not the chat's id)
    mine = set()
    for f in glob.glob(f"{R}/lives/{p}-{side}/days/*/m?.jsonl"):
        for l in open(f):
            e = json.loads(l) if l.startswith("{") else {}
            if e.get("type") == "user" and isinstance(e["message"]["content"], list):
                for x in e["message"]["content"]:
                    if x.get("type") == "tool_result":
                        t = x["content"] if isinstance(x["content"], str) else "".join(y.get("text", "") for y in x["content"])
                        try:
                            v = json.loads(t)
                        except Exception:
                            continue
                        mine |= {o["id"] for o in [v, *(v.get("outcomes") or [])] if isinstance(o, dict) and o.get("stored") is True and "id" in o}
    inchat = lambda m: m["id"] in mine and m["type"] == "memory"
    same = lambda a, b: abs(a["at"] - b["at"]) < SAME_TURN
    ups, resent, night = [], {}, 0
    for m in sorted(M.values(), key=lambda m: m["at"] or 0):
        o = M.get(m["meta"].get("updates") or "")
        if not o:
            continue
        if not inchat(m):
            night += 1
            continue
        # sent again in the same turn: the same update, now in its last wording
        if o["meta"].get("updates") in M and same(o, m):
            resent[o["id"]] = m
            continue
        how = next((r[2] for r in S if {r[0], r[1]} == {o["id"], m["id"]}), None)
        ups.append([m, o, how, o["id"] in over or bool(o["archived"])])
    for u in ups:
        while u[0]["id"] in resent:
            u[0] = resent[u[0]["id"]]
    ids = {u[0]["id"] for u in ups} | set(resent)
    after = [m for m in M.values() if inchat(m) and m["id"] not in ids and not m["meta"].get("updates")
             and any(same(u[0], m) and m["at"] > u[0]["at"] for u in ups)]
    live = sorted((m for m in M.values() if not m["archived"] and m["id"] not in over), key=lambda m: m["id"])
    return M, ups, live, after, len(resent), night


def when(ms):
    return datetime.datetime.fromtimestamp(ms / 1000, datetime.timezone.utc).strftime("%Y-%m-%d %H:%M")


def note(m):
    return dict(id=m["id"], title=m["title"], text=m["body"])


def sheets():
    os.makedirs(O + "/sheets", exist_ok=True)
    A = json.load(open(R + "/arms.json"))
    rnd = random.Random(1223)
    key, allp = [], []
    people = [p for p in sorted(A) if os.path.exists(f"{T}/people/{p}.json") and all(os.path.exists(f"{R}/lives/{p}-{s}/READY") for s in "pq")]
    for p in people:
        P = json.load(open(f"{T}/people/{p}.json"))
        rows, stores, more, out, notes = [], {}, [], [], []
        for s in "pq":
            M, ups, live, after, resent, night = read(p, s)
            stores[s.upper()] = {"live": [note(m) for m in live]}
            rows += [(s, *u) for u in ups]
            more += [(s, m) for m in after]
            key.append(dict(person=p, side=s, arm=A[p][s], memories=len(M), live=len(live), updates=len(ups), resent=resent, night_updates=night, after=len(after)))
        rnd.shuffle(rows)
        rnd.shuffle(more)
        for i, (s, n, o, how, rep) in enumerate(rows, 1):
            out.append(dict(pair=f"p{i:02d}", store=s.upper(), when=when(n["at"]), old=note(o), new=note(n)))
            allp.append(dict(person=p, pair=f"p{i:02d}", arm=A[p][s], how=how, replaced=rep, length=len(n["body"]), old_length=len(o["body"]), new=n["id"], old=o["id"]))
        for i, (s, m) in enumerate(more, 1):
            notes.append(dict(note=f"n{i:02d}", store=s.upper(), when=when(m["at"]), **note(m)))
            allp.append(dict(person=p, note=f"n{i:02d}", arm=A[p][s], id=m["id"], length=len(m["body"])))
        msgs = [dict(when=f"{c['date']} {9 + j // 2:02d}:{'00' if j % 2 == 0 else '30'}", text=m) for c in P["chats"] for j, m in enumerate(c["messages"])]
        json.dump(dict(person=P["name"], messages=msgs, stores=stores, pairs=out, notes=notes), open(f"{O}/sheets/{p}.json", "w"), indent=1, ensure_ascii=False)
    json.dump(allp, open(O + "/pairs.json", "w"), indent=1)
    json.dump(key, open(O + "/key.json", "w"), indent=1)
    print(len(people), "people,", sum("pair" in x for x in allp), "updates,", sum("note" in x for x in allp), "notes")


def tally(d):
    A, K = json.load(open(O + "/pairs.json")), json.load(open(O + "/key.json"))
    ps = [p for p in sorted({x["person"] for x in A}) if os.path.exists(f"{d}/{p}.json")]
    res = {}
    for a in ARMS:
        r, by = collections.Counter(), {}
        for p in ps:
            F = json.load(open(f"{d}/{p}.json"))
            mk, nk = {m["pair"]: m for m in F["pairs"]}, {m["note"]: m for m in F["notes"]}
            k = next(k for k in K if k["person"] == p and k["arm"] == a)
            ids = {m["id"] for m in json.load(open(f"{O}/sheets/{p}.json"))["stores"][k["side"].upper()]["live"]}
            for f in ("memories", "live", "resent", "night_updates"):
                r[f] += k[f]
            mine, b = [x for x in A if x["person"] == p and x["arm"] == a and "pair" in x], 0
            for x in mine:
                m = mk[x["pair"]]
                r["updates"] += 1
                r["length"] += x["length"]
                r["open"] += x["how"] == "open"
                for f in m["lost"]:
                    if f["elsewhere"] and f["elsewhere"] not in ids:
                        print("  bad id", p, x["pair"], f["elsewhere"])
                n = [f for f in m["lost"] if f["lasting"] and not f["elsewhere"]] if x["replaced"] else []
                b += bool(n)
                r["buries"] += bool(n)
                r["facts buried"] += len(n)
                r["outdated updates"] += any(o["from_old"] for o in m["outdated"])
                r["wrong"] += bool(m["wrong"])
                r["limit gone"] += bool(m["limit_gone"])
            for x in A:
                if x["person"] == p and x["arm"] == a and "note" in x:
                    m = nk[x["note"]]
                    r["notes"] += 1
                    r["outdated notes"] += bool(m["outdated"])
                    r["wrong"] += bool(m["wrong"])
                    r["limit gone"] += bool(m["limit_gone"])
            by[p] = f"{b}/{len(mine)}"
        res[a] = r
        print(a, dict(r), by)
    o, t = res["one"], res["two"]
    share, length = (lambda r: r["buries"] / r["updates"]), (lambda r: r["length"] / r["updates"])
    harm = lambda r: r["outdated updates"] + r["outdated notes"]
    for name, ok, v in (
            ("buried share at most half", share(t) <= share(o) / 2, f"{o['buries']}/{o['updates']} {share(o):.1%} -> {t['buries']}/{t['updates']} {share(t):.1%}"),
            ("outdated at most 1 more", harm(t) <= harm(o) + 1, f"{harm(o)} -> {harm(t)}"),
            ("updates at most -20%", t["updates"] >= .8 * o["updates"], f"{o['updates']} -> {t['updates']} ({t['updates'] / o['updates'] - 1:+.0%})"),
            ("length at most +40%", length(t) <= 1.4 * length(o), f"{length(o):.0f} -> {length(t):.0f} ({length(t) / length(o) - 1:+.0%})"),
            ("corrected or confided, no more than master", t["wrong"] <= o["wrong"] and t["limit gone"] <= o["limit gone"], f"wrong {o['wrong']} -> {t['wrong']}, limit gone {o['limit gone']} -> {t['limit gone']}")):
        print("PASS" if ok else "MISS", name, v)


if __name__ == "__main__":
    sheets() if sys.argv[1] == "sheets" else tally(sys.argv[2] if len(sys.argv) > 2 else O + "/marks")
