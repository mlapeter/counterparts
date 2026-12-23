"""tally2.py <data> : the follow-up's marks, beside the first run's."""
import json,sys,random,os
from collections import Counter
D=sys.argv[1]; A=('md','cp','look'); H=os.path.dirname(os.path.abspath(__file__))
M1=json.load(open(f'{H}/marks.json')); M={}
def J(t): return json.JSONDecoder(strict=False).raw_decode(t[t.find('{'):])[0]
T=json.load(open(f'{D}/tests.json')); calls={}
for l in open(f'{D}/run/calls.jsonl'):
    c=json.loads(l); calls[c['key']]=c.get('tools',0)
for t in T:
    r=J(open(f"{D}/run/judge-look/{t['id']}.txt").read()); o=random.Random('l'+t['id']).sample(A,3); M[t['id']]={a:r[str(n+1)]['mark'] for n,a in enumerate(o)}
for k in('test','control'):
    L=[t['id'] for t in T if t['type']==k]; print(k,len(L)); [print('  ',a,dict(Counter(M[i][a] for i in L))) for a in A]
    for a in('search','cp','look'): print('   looked something up:',a,sum(calls.get(f'answers/{i}-{a}',0)>0 for i in L))
for t in T:
    i=t['id']; bad=('repeats','wrongly-blocked')
    if M[i]['look'] in bad or any(M[i][a]!=M1[i][a] for a in('md','cp') if (M[i][a] in bad)!=(M1[i][a] in bad)): print(i,M[i],'| first judge',M1[i]['md'],M1[i]['cp'])
json.dump(M,open(f'{H}/marks-look.json','w'),indent=1)
