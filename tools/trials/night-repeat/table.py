#!/usr/bin/env python3
"""The seven-day run's table. python3 table.py <NAG_ROOT>/night-run"""
import json,sys,os
R=sys.argv[1]
for t in('line','new'):
    print('==',t); g={}
    for p in('s1','s2','s3','s5','w1','w2','d1','d2','k1'):
        row='';saved=0;prev=None;grp=None;lost=0
        for d in range(0,8):
            f=f'{R}/week/{p}-{t}/day-{d}/chat.json'
            if not os.path.exists(f):
                if d: row+='?'
                continue
            c=json.load(open(f)); grp=c['group']
            dates=[x['date'] for x in c['state']['nights'] if x['state']=='journaled']
            if len(dates)!=len(set(dates)): lost+=1
            if d==0: continue
            day=f'2027-02-{2+d:02d}'
            row+='N' if day in dates else '.'
            calls=[json.loads(l) for l in open(f'{R}/week/{p}-{t}/day-{d}/calls.jsonl')]
            saved+=any(x['tool'] in('remember','session_end') and '"stored": true' in json.dumps(x['result'].get('structuredContent',x['result'])) for x in calls)
        g.setdefault(grp,[0,0]); g[grp][0]+=row.count('N'); g[grp][1]+=7-row.count('?')
        print(f'  {p} {grp:10} {row}  nights {row.count("N")}  chats with a save {saved}  two on one day {lost}')
    print('  ',g)
