import sys;sys.path.insert(0,'/Users/mlapeter/counterparts-teammem/tools/team-memory-spike')
from pool import *
n=sys.argv[1]
S={p[0]:p for p in pool(n) if refusing(p[3])}
strong=re.compile(r"intentional|by design|not planned|won't|don't (want|think|plan|intend)|not going|reject|opposed|out of scope|on purpose|no plans|rather not|prefer not|decided against|not something|unlikely|deliberate",re.I)
c=0
for k in sorted(allx):
    x=allx[k]
    if x['createdAt']<T: continue
    ms=[y for y in maint(x) if not y[3]]
    if not ms: continue
    refs=set()
    for y in x['comments']['nodes']: refs|={int(i) for i in R.findall(y['body'])}
    refs|={int(i) for i in R.findall(x['body'] or '')}
    refs=[r for r in refs if r in S and any(strong.search(clean(q[2])) for q in S[r][3])]
    now=[m for m in ms if strong.search(clean(m[2])) or re.search('duplicate|same as|see #|tracked',m[2],re.I)]
    if not refs or not now: continue
    c+=1
    t=clean(now[0][2]);m=strong.search(t);s=max(0,(m.start() if m else 0)-70)
    print(f"{k} {x['kind'][:3]} {(x.get('stateReason')or'')[:5]} {x['title'][:85]} || {t[s:s+170]}")
    for r in refs[:2]:
        q=[clean(z[2]) for z in S[r][3] if strong.search(clean(z[2]))][0];m=strong.search(q);s=max(0,m.start()-80)
        print(f"     {r} {S[r][1]['title'][:70]} || {q[s:s+190]}")
print(c,len(S))
