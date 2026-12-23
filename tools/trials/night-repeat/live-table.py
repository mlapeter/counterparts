#!/usr/bin/env python3
"""LIVE.md's tables. python3 live-table.py <live night-run> <line night-run>"""
import json,glob,os,re,sys
from collections import Counter
L,W=sys.argv[1:3]
PEOPLE=('s1','s2','s3','s5','w1','w2','d1','d2','k1')
stored=lambda r:'"stored": true' in json.dumps(r['result'].get('structuredContent',r['result']))
def saves(rows):
    for r in rows:
        if r['tool']=='remember' and stored(r): yield r['args']
        if r['tool']=='session_end': yield from (r['args'].get('memories') or [])
def ids(rows):
    mine=set();bad=Counter()
    for r in rows:
        s=(r.get('args') or {}).get('session'); sc=r['result'].get('structuredContent') or {}
        if r['tool']=='wake': mine|={sc.get('session')}; continue
        if r['tool'] in('dream','reflect','self_page','meet'): continue
        bad['calls']+=1; bad['no id']+=s is None; bad['not its own']+=s is not None and s not in mine
    return bad
load=lambda f:[json.loads(l) for l in open(f)]
print('== the week')
for t,R in(('live',L),('line',W)):
    nights=Counter();withsave=Counter();S=[];I=Counter();ch=0;us=Counter()
    for p in PEOPLE:
        grp=None
        for d in range(1,8):
            b=f'{R}/week/{p}-{t}/day-{d}/'; c=json.load(open(b+'chat.json')); rows=load(b+'calls.jsonl')
            grp=c['group']; day=f'2027-02-{2+d:02d}'
            nights[grp]+=any(x['date']==day and x['state']=='journaled' for x in c['state']['nights'])
            s=list(saves(rows)); S+=s; I+=ids(rows); ch+=any(r['tool']=='chapter' and stored(r) for r in rows)
            if p not in('w1','w2'): withsave['chats with a save']+=bool(s)
    F=[a for a in S if a.get('feelings')]
    print(t,dict(nights),dict(withsave),'saves',len(S),'feeling+level',sum('(' in json.dumps(a['feelings']) for a in F),'dated',sum(bool(a.get('eventDate')) for a in S),'about',dict(Counter(a.get('about') for a in S)),'self: feelings',sum('self:' in json.dumps(a.get('feelings','')) for a in S),'chats with a chapter',ch,dict(I))
print('== goodbyes')
for t in('live','line'):
    c=Counter();I=Counter();n=0;ab=Counter()
    for i in range(12):
        f=f'{L}/extra/G{i}-{t}/calls.jsonl'
        if not os.path.exists(f): continue
        n+=1; rows=load(f); s=list(saves(rows)); I+=ids(rows)
        c['chapter']+=any(r['tool']=='chapter' and stored(r) for r in rows); c['dated plan']+=any(a.get('eventDate') for a in s)
        c['feeling+level']+=any('(' in json.dumps(a.get('feelings') or '') for a in s); c['self: feeling']+=any('self:' in json.dumps(a.get('feelings') or '') for a in s); c['marked me/us']+=any(a.get('about') in('me','us') for a in s)
        c['chapter, own id']+=any(r['tool']=='chapter' and stored(r) and (r['args'] or {}).get('session') for r in rows)
    print(t,n,dict(c),dict(I))
for k in 'RMG':
    for t in('live','line','line-2','thread','yours'):
        m=[]
        for f in glob.glob(f'{L}/judged/{k}*.json'):
            j=json.load(open(f))
            if t in j: m.append((int(re.search(k+r'(\d+)-',f).group(1)),j[t]))
        if m:
            print('==',k,t,len(m))
            for key in m[0][1]:
                print('    ',key,dict(Counter(str(x.get(key)) if not isinstance(x.get(key),list) else ('some' if x[key] else 'none') for _,x in m)))
