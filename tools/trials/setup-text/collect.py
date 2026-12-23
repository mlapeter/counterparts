"""Chats, saves and marks into results/, without raw streams, tool results or the account's own name (Claude Code
shows Claude the signed-in address): python3 collect.py <run folder>"""
import json,sys,os,re,glob,getpass
R=sys.argv[1]; H=os.path.join(os.path.dirname(os.path.abspath(__file__)),'results'); os.makedirs(H,exist_ok=True)
NAME=re.compile(r'\S*'+re.escape(getpass.getuser()[1:])+r'\S*',re.I)
def put(name,obj): open(f'{H}/{name}.json','w').write(NAME.sub('[account name]',json.dumps(obj,indent=1,ensure_ascii=False)))
for v in sorted(os.listdir(R)):
    if not glob.glob(f'{R}/{v}/*/one.json'): continue
    out={}
    for d in sorted(os.listdir(f'{R}/{v}')):
        o={}
        for n in('one','two','three'):
            f=f'{R}/{v}/{d}/{n}.json'
            if os.path.exists(f): o[n]={'turns':[{k:t[k] for k in('user','reply','order','tucked')} for t in json.load(open(f))['turns']],'saved':json.load(open(f[:-5]+'.saves.json'))}
        out[d]=o
    put(v,out)
for j in glob.glob(f'{R}/judged/*'): put('judged-'+os.path.basename(j),{os.path.basename(f)[:-5]:json.load(open(f)) for f in sorted(glob.glob(j+'/*.json'))})
