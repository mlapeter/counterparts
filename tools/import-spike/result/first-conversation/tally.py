import json,glob
S="SCRATCH"
h=json.load(open(S+"/judgemap.json")); notes=json.load(open(S+"/hidden2/notes.json"))
J=[json.load(open(f"{S}/judge/j{i}.json")) for i in (1,2,3)]
for j in J:
    for m in h: assert sorted(j[m][l]["rank"] for l in "ABCD")==[1,2,3,4],m
arms=["memory","summary","chats","nothing"]; first=dict.fromkeys(arms,0); tot=dict.fromkeys(arms,0); votes=dict.fromkeys(arms,0); hh=0
print("moment trap | rank sums | firsts by judge | creepy/wrong marks")
for m in h:
    inv={a:l for l,a in h[m].items()}
    s={a:sum(j[m][inv[a]]["rank"] for j in J) for a in arms}
    for a in arms:
        tot[a]+=s[a]; votes[a]+=sum(j[m][inv[a]]["rank"]==1 for j in J)
    lo=min(s.values()); w=[a for a in arms if s[a]==lo]
    if len(w)==1: first[w[0]]+=1
    hh+=s["memory"]<s["summary"]
    c={a:(sum(j[m][inv[a]]["creepy"] for j in J),sum(j[m][inv[a]]["wrong"] for j in J),sum(j[m][inv[a]]["creepy"] or j[m][inv[a]]["wrong"] for j in J)) for a in arms}
    print(m,notes[m]["trap"],s,"FIRST",w,[h[m][min("ABCD",key=lambda l:j[m][l]["rank"])] for j in J],c)
print("firsts",first,"votes of 24",votes,"mean rank",{a:round(tot[a]/24,2) for a in arms},"memory ahead of summary",hh)
