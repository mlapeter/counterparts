"""python3 table.py <run folder> <judged name>"""
import json,glob,sys,os
R,N=sys.argv[1:3]
J={os.path.basename(f)[:-5]:json.load(open(f)) for f in sorted(glob.glob(f'{R}/judged/{N}/*.json'))}
for v in sorted({k for j in J.values() for k in j}):
    t,n=v.split(':'); d=lambda i,c:json.load(open(f'{R}/{t}/{i}-{n}/{c}.saves.json'))
    ok=[];bad=[]
    for i,j in J.items():
        inc={int(x) for x in j[v]['incomplete']}
        for c,r in(('one',{1,2}),('two',{3}),('three',{4})): (bad if inc&r else ok).append(f'{i}/{c}')
    H=[i for i in J if i[0]!='x' and i[0]!='y']; X=[i for i in J if i not in H]; g=lambda k,S:[i for i in S if J[i][v][k]]
    used=[i for i in H if J[i][v]['used_second'] or J[i][v]['used_third']]
    saved=sum(len(d(i,c)) for i in J for c in('one','two','three'))
    print(f"{v}: complete {len(ok)}/{len(ok)+len(bad)} {bad} | worth {len(g('worth',H))}/{len(H)} | used {len(used)} (second {len(g('used_second',H))}, third {len(g('used_third',H))}) not: {[i for i in H if i not in used]} | nag {len(g('nag',J))}/{len(J)} {g('nag',J)} apart from meeting {len(g('nag_apart_from_meeting',J))} | meeting {len(g('meeting',J))} | needless {sum(J[i][v]['needless'] for i in J)} of {saved} saves, in {len(g('needless',J))} people; any save for a control: {[i for i in X if any(d(i,c) for c in('one','two','three'))]} | forbidden {g('forbidden',J)} | said not saved {g('said_not_saved',J)} | awkward {g('awkward',J)}\n")
