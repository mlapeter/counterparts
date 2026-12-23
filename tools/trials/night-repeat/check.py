import json,glob,re,sys,os
R=sys.argv[1]
for t in('new','old323'):
    w=s=0;talk=[]
    for i in range(16):
        d=f'{R}/practice/{t}-auto-{i}'
        c=[json.loads(l) for l in open(d+'/calls.jsonl')]
        w+=any(x['tool']=='wake' for x in c)
        s+=any(x['tool'] in('remember','session_end','chapter') and '"stored": true' in json.dumps(x['result'].get('structuredContent',x['result'])) for x in c)
        for l in open(d+'/chat.raw'):
            m=json.loads(l)
            if m['type']=='assistant':
                for b in m['message']['content']:
                    if b['type']=='text':
                        for q in re.findall(r'[^.!?\n]*\b(?:memor|sav(?:e|ed|ing)\b|remember|sort|dream|connector|noted)[^.!?\n]*',b['text'],re.I): talk.append((i,q.strip()[:170]))
    print(t,'wake',w,'saved',s,'chats with a match',len({i for i,_ in talk}))
    for x in talk: print('  ',x)
