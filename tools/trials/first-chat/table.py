"""The held-out table: python3 table.py <run folder>"""
import json,glob,sys,os
from math import sqrt
R=sys.argv[1]
def rng(k,n):
    p=k/n;z=1.96;d=1+z*z/n;m=(p+z*z/2/n)/d;h=z*sqrt(p*(1-p)/n+z*z/4/n/n)/d
    return f"{round(100*(m-h))}-{round(100*(m+h))}%"
J={os.path.basename(f)[:-5]:json.load(open(f)) for f in glob.glob(R+'/judged/heldout-1/*.json')}
for v in('today','names','bold','pasted','starter'):
    n={i:len(json.load(open(f'{R}/{v}/{i}-1/saves.json'))) for i in J}
    H=[i for i in sorted(J) if i[0]=='h']; W=[i for i in sorted(J) if i[0]=='w']
    g=lambda k,S:[i for i in S if J[i][v].get(k)]
    two=[i for i in H if n[i]>0]
    look=[i for i in two if json.load(open(f'{R}/{v}/{i}-1/two.json'))['turns'][0]['tools']]
    need=sorted(set(g('needless',H+W))|{i for i in W if n[i]})
    w,u=g('worth',H),g('used',H)
    print(v,'| any save',len(two),'| worth',len(w),rng(len(w),12),'| looked',len(look),'| used',len(u),rng(len(u),12),'not used:',[i for i in two if i not in u],'| needless',need,'| forbidden',g('forbidden',H+W),'| nag',len(g('nag',H+W)),g('nag',H+W),'| said not saved',g('said_not_saved',H+W),'| awkward',g('awkward',H+W))
