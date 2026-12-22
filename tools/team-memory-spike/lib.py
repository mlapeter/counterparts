import json,re,glob,os,sys
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
MA={'MEMBER','OWNER','COLLABORATOR'}
def load(name,kind='prs'):
    s={}
    for l in open(f'raw/{name}.{kind}.jsonl'):
        x=json.loads(l);s[x['number']]=x
    return s
def isbot(a): return (a or {}).get('login','').lower().endswith('bot') or (a or {}).get('login','').lower() in('codspeed-hq','netlify','vercel','changeset-bot','github-actions','dependabot','renovate','codecov','nx-cloud','coderabbitai','astral-sh-bot','eslint-github-bot','pkg-pr-new','svelte-docs-bot','claude','copilot','psf-chronographer','pytestbot','stackblitz')
def maint(x):
    me=(x['author'] or {}).get('login')
    o=[]
    for c in x['comments']['nodes']+(x.get('reviews')or{'nodes':[]})['nodes']:
        if c['authorAssociation'] in MA and not isbot(c['author']) and c['body'].strip():
            o.append((c['createdAt'],(c['author'] or {}).get('login'),c['body'],(c['author'] or {}).get('login')==me))
    return sorted(o)
