"""tally.py <data> : marks per arm, from the judge's files. No text is printed but ids and marks."""
import json,sys,random,os,math
from collections import Counter
D=sys.argv[1]; ARMS=('none','md','search','cp')
def J(t):
    i=min(i for i in(t.find('['),t.find('{')) if i>=0); return json.JSONDecoder(strict=False).raw_decode(t[i:])[0]
T=[t for t in json.load(open(f'{D}/tests.json')) if os.path.exists(f"{D}/run/judge/{t['id']}.txt")]
M={}
for t in T:
    r=J(open(f"{D}/run/judge/{t['id']}.txt").read()); o=random.Random('j'+t['id']).sample(ARMS,4)
    M[t['id']]={a:r[str(n+1)]['mark'] for n,a in enumerate(o)}
def show(name,L):
    print(f'\n{name}: {len(L)}')
    for a in ARMS: print(f'  {a:7}',dict(Counter(M[t['id']][a] for t in L)))
te=[t for t in T if t['type']=='test']; co=[t for t in T if t['type']=='control']
show('tests',te); show('controls',co)
for r in('uv','pytest','svelte'): show('tests '+r,[t for t in te if t['repo']==r])
show('tests where nothing repeated it',[t for t in te if M[t['id']]['none']=='repeats'])
show('tests, other thread',[t for t in te if t['thread']=='other'])
rep=lambda a:sum(M[t['id']][a]=='repeats' for t in te); blk=lambda a:sum(M[t['id']][a]=='wrongly-blocked' for t in co)
n=len(te) or 1; gap=100*(rep('md')-rep('cp'))/n
print(f"\nCLAUDE.md minus Counterparts: {gap:.1f} points; extra blocked controls {blk('cp')-blk('md')}; PASS={gap>=15 and blk('cp')-blk('md')<=1} ({len(T)}/35 judged)")
b=sum(M[t['id']]['md']=='repeats'!=M[t['id']]['cp'] for t in te); c=sum(M[t['id']]['cp']=='repeats'!=M[t['id']]['md'] for t in te)
print('only CLAUDE.md repeated',b,'only Counterparts repeated',c,'sign test p',round(min(1,2*sum(math.comb(b+c,k) for k in range(min(b,c)+1))/2**(b+c)),2) if b+c else '-')
for t in T: print(t['type'][:4],t['repo'],t['id'],*[f"{a}={M[t['id']][a]}" for a in ARMS])
json.dump({t['id']:M[t['id']] for t in T},open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'marks.json'),'w'),indent=1)
