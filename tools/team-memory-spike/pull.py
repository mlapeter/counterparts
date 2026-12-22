# read-only: closed-unmerged PRs and closed issues, newest first, with maintainers' words. Resumable per repo+kind.
import json,subprocess,sys,os,time
repo,kind,since=sys.argv[1:4]   # kind: prs|issues|merged
own,name=repo.split('/')
out=f"raw/{name}.{kind}.jsonl"; st=out+".cursor"
os.makedirs('raw',exist_ok=True)
C='comments(first:40){nodes{author{login} authorAssociation createdAt body}}'
if kind in('prs','merged'):
    s='CLOSED' if kind=='prs' else 'MERGED'
    Q=f'''query($o:String!,$n:String!,$c:String){{rateLimit{{remaining cost}} repository(owner:$o,name:$n){{pullRequests(states:{s},first:25,after:$c,orderBy:{{field:CREATED_AT,direction:DESC}}){{pageInfo{{hasNextPage endCursor}} nodes{{number title body createdAt closedAt author{{login}} authorAssociation labels(first:10){{nodes{{name}}}} files(first:15){{nodes{{path additions deletions}}}} closingIssuesReferences(first:5){{nodes{{number}}}} reviews(first:15){{nodes{{author{{login}} authorAssociation createdAt state body}}}} {C} timelineItems(last:5,itemTypes:[CLOSED_EVENT]){{nodes{{... on ClosedEvent{{createdAt actor{{login}}}}}}}}}}}}}}}}'''
    key='pullRequests'
else:
    ist='OPEN' if kind=='open' else 'CLOSED'
    Q=f'''query($o:String!,$n:String!,$c:String){{rateLimit{{remaining cost}} repository(owner:$o,name:$n){{issues(states:{ist},first:50,after:$c,orderBy:{{field:CREATED_AT,direction:DESC}}){{pageInfo{{hasNextPage endCursor}} nodes{{number title body createdAt closedAt stateReason author{{login}} authorAssociation labels(first:10){{nodes{{name}}}} {C}}}}}}}}}'''
    key='issues'
cur=open(st).read() if os.path.exists(st) else None
if cur=='DONE': sys.exit()
t0=time.time();n=0
while time.time()-t0<100:
    a=['gh','api','graphql','-f','query='+Q,'-f','o='+own,'-f','n='+name]+(['-f','c='+cur] if cur else [])
    p=subprocess.run(a,capture_output=True,text=True)
    try:d=json.loads(p.stdout)['data']['repository'][key]
    except Exception: print('retry',p.stderr[:200]);time.sleep(5);continue
    with open(out,'a') as f:
        for x in d['nodes']:
            f.write(json.dumps(x)+'\n');n+=1
    cur=d['pageInfo']['endCursor']
    if not d['pageInfo']['hasNextPage'] or d['nodes'][-1]['createdAt']<since: cur='DONE'
    open(st,'w').write(cur)
    if cur=='DONE':break
print(repo,kind,n,cur=='DONE',json.loads(p.stdout)['data']['rateLimit'])
