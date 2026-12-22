import json,sys,subprocess
S='/private/tmp/claude-501/s/088312926172/scratchpad/';ym,date,reason=sys.argv[1:4]
p=json.loads(subprocess.check_output(['bash',S+'run.sh','page','--date',date]))
b=p['body'];core=b[:b.index('## Lately')].rstrip();how=b[b.index('## How I work'):]
try: how=open(S+f'written2/extra/how-{ym}.md').read().strip()
except FileNotFoundError: pass
body=core+'\n\n'+open(S+f'written2/extra/lately-{ym}.md').read().strip()+'\n\n'+how
print(len(body.encode()))
json.dump({"body":body,"reason":reason,"ifVersion":p['version'],"cites":sys.argv[4:]},open(S+f'written2/extra/page-{ym}.json','w'),indent=1)
