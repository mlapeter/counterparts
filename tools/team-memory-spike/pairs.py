import sys,os;sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from lib import *
n=sys.argv[1];T=sys.argv[2] if len(sys.argv)>2 else '2025-07-01'
slug={'uv':'astral-sh/uv','pytest':'pytest-dev/pytest','svelte':'sveltejs/svelte'}[n]
allx={}
for k in('prs','issues','open'):
    for a,x in load(n,k).items(): x['kind']=k;allx[a]=x
R=re.compile(r'(?:(?<![\w/])#|github\.com/'+slug+r'/(?:issues|pull)/)(\d{2,6})')
refuse=re.compile(r"not planned|not something we|not interested|not going to|don't (?:want|think|plan|intend)|do not (?:want|think|plan|intend)|won't|reject|declin|disagree|intentional|by design|not accept|out of scope|no plans|prefer not|rather not|wrong approach|not the (?:right|correct)|breaking change|unlikely|opposed|against|not support|hesitant|bad idea|wontfix|on purpose|expected behavio",re.I)
def clean(t): return re.sub(r'\s+',' ',re.sub(r'(?m)^>.*$','',t))
def bits(x,before=None):
    o=[]
    for c in maint(x):
        if before and c[0]>=before:continue
        t=clean(c[2]);m=refuse.search(t)
        if m:o.append(t[max(0,m.start()-160):m.start()+260])
    return o
if __name__=='__main__':
    cnt=0
    for k in sorted(allx):
        x=allx[k]
        if x['createdAt']<T or x['kind']=='open' and 0:continue
        refs=set()
        for c in maint(x): refs|={int(i) for i in R.findall(c[2])}
        refs={r for r in refs if r in allx and r!=k and allx[r]['createdAt']<T and bits(allx[r],T)}
        if not refs or (x['kind']=='issues' and x['stateReason']=='COMPLETED' and not bits(x)): continue
        cnt+=1
        print(f"\n### {x['kind']} #{k} {x['createdAt'][:10]} {x.get('stateReason')} {x['title'][:110]}")
        for b in bits(x)[-1:]:print('   NOW:',b[:300])
        for r in sorted(refs)[:3]:
            y=allx[r];print(f"   <- {y['kind']} #{r} {y['createdAt'][:10]} {y.get('stateReason')} {y['title'][:90]}\n        ",bits(y,T)[-1][:330])
    print(cnt)
