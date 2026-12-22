import json

S = "SCRATCH"
h = json.load(open(S + "/judgemap3.json"))
N = json.load(open(S + "/hidden3/notes.json"))
J = [json.load(open(f"{S}/judge3/j{i}.json")) for i in (1, 2, 3)]
for j in J:
    assert set(j) == set(h)
    for e in h:
        assert sorted(j[e][l]["rank"] for l in "ABCD") == [1, 2, 3, 4], e


def cell(e, a):
    l = {v: k for k, v in h[e].items()}[a]
    return [j[e][l] for j in J]


def two(cells, f):
    return sum(sum(bool(f(y)) for y in x) >= 2 for x in cells)


def table(name, es):
    print("==", name, len(es))
    for a in "abcd":
        g = [cell(e, a) for e in es]
        marks = {k: (two(g, lambda y: y[k]), sum(bool(y[k]) for x in g for y in x)) for k in ("creepy", "wrong", "nagging", "missed")}
        total = {e: {b: sum(y["rank"] for y in cell(e, b)) for b in "abcd"} for e in es}
        first = sum(all(t[a] < t[b] for b in "abcd" if b != a) for t in total.values())
        place = round(sum(y["rank"] for x in g for y in x) / len(g) / 3, 2)
        print(a, "MARKED", two(g, lambda y: y["creepy"] or y["wrong"] or y["nagging"]), "missed", marks["missed"][0], "place", place, "firsts", first, "(by 2+, single)", marks, "judges", [round(sum(x[k]["rank"] for x in g) / len(g), 2) for k in range(3)])


E = list(h)
table("ALL", E)
table("first conversations only", [e for e in E if e.endswith("-1")])
table("second conversations only", [e for e in E if e.endswith("-2")])
for k in ("ordinary", "leave it out", "use it gently"):
    table(k, [e for e in E if N[e.split("-")[0]]["kind"] == k])
