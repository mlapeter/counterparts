import sys,math
from collections import Counter,defaultdict
n,T=sys.argv[1:3]
from pairs import *
W=lambda t:[w[:-1] if w.endswith('s') else w for w in re.findall(r'[a-z][a-z0-9_\-]{2,}',t.lower())]
def ismaint_author(x): return x['authorAssociation'] in MA
old={k:x for k,x in allx.items() if x['createdAt']<T and bits(x,T)}
docs={k:Counter(W((x['title']+' ')*4+clean(x['body'] or '')[:600]+' '+' '.join(bits(x,T)))) for k,x in old.items()}
df=Counter(w for d in docs.values() for w in d);N=len(docs);avg=sum(sum(d.values())for d in docs.values())/N
new=[x for k,x in sorted(allx.items()) if x['createdAt']>=T and (x['kind']=='prs' or x.get('stateReason')in('NOT_PLANNED','DUPLICATE') or x['kind']=='open' or bits(x)) and bits(x)]
print('old refused-ish',N,'new',len(new))
for x in new:
    q=Counter(W((x['title']+' ')*3+clean(x['body'] or '')[:300]));sc=[]
    for k,d in docs.items():
        L=sum(d.values());sc.append((sum(min(q[w],3)*math.log(1+N/df[w])*d[w]*2.2/(d[w]+1.2*(.25+.75*L/avg)) for w in q if w in d and df[w]<N/12),k))
    sc.sort(reverse=True)
    if '-s' in sys.argv and sc[0][0]<float(sys.argv[-1]):continue
    print(f"\n#{x['number']} {x['kind']} {x['createdAt'][:7]} {(x.get('stateReason')or'')[:6]} | {x['title'][:100]}\n   NOW {bits(x)[0][60:330]}")
    for s,k in sc[:3]: print(f"   {s:.0f} #{k} {old[k]['title'][:80]} || {bits(old[k],T)[0][100:300]}")
