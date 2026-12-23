"""Print chats for reading: python3 read.py <run folder> <text> <try> [ids]"""
import json,sys,os
R,v,t=sys.argv[1:4]; ids=sys.argv[4].split(',') if len(sys.argv)>4 else sorted(x.rsplit('-',1)[0] for x in os.listdir(f'{R}/{v}') if x.endswith('-'+t))
for i in ids:
    print(f'\n######## {v} {i}')
    for n in('one','two','three'):
        f=f'{R}/{v}/{i}-{t}/{n}.json'
        if not os.path.exists(f): continue
        for u in json.load(open(f))['turns']:
            r=u['reply']; print(f"[{n}] Q: {u['user']}\n   {' > '.join(u['order'])}\n   A: {r if len(r)<700 else r[:420]+' [...] '+r[-260:]}")
            for k in u['tucked']: print('   TUCKED:',k)
        for s in json.load(open(f'{R}/{v}/{i}-{t}/{n}.saves.json')): print('   SAVED',s['tool'],'|',s['title'],'|',s['text'][:300])
