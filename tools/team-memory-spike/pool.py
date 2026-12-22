# the shared history: same items, same words, for all three arms. Everything after the cut-off is removed.
import sys,os;sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from pairs import *
T='2025-07-01'
def pool(n):
    o=[]
    for k,x in sorted(allx.items()):
        if x['createdAt']>=T: continue
        cs=[c for c in maint(x) if c[0]<T and len(clean(c[2]))>30]
        others=[c for c in cs if not c[3]] or (cs if x['kind']!='prs' else [])
        if not others: continue
        if x['kind']=='prs' and x['closedAt']>=T: continue
        state={'prs':'pull request, closed without merging','open':'issue, open'}.get(x['kind'],'issue, closed ('+(x.get('stateReason') or '').lower().replace('_',' ')+')')
        if x['kind']=='issues' and x['closedAt']>=T: state='issue, open'
        o.append((k,x,state,cs))
    return o
def refusing(cs): return any(refuse.search(clean(c[2])) for c in cs)
if __name__=='__main__':
    n=sys.argv[1]; P=pool(n); R_=[p for p in P if refusing(p[3]) and (p[1]['kind']=='prs' or 'not planned' in p[2] or 'open' in p[2] or 1)]
    print(n,'items with maintainer words',len(P),'refusal-ish',len(R_),'closed PRs in window',sum(x['kind']=='prs' and x['closedAt']<T for x in allx.values()))
    from collections import Counter
    print(Counter(p[2] for p in R_))
    sz=lambda p:len(p[1]['title'])+min(900,len(clean(p[1]['body']or'')))+sum(min(900,len(clean(c[2]))) for c in p[3][:12])
    print('chars',sum(map(sz,R_)),sum(map(sz,P)))
