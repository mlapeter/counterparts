"""served.py : ask each arm's real server for its tool list (no model) and print what `updates` says, on a throwaway store"""
import json,os,subprocess,sys,tempfile
R=os.environ["KH_RUNS"];bun=os.path.expanduser("~/.bun/bin/bun");out={}
for a in("one","two"):
    d=tempfile.mkdtemp();pkg=f"{R}/pkg-{a}"
    env={"HOME":d,"PATH":"/usr/bin:/bin","COUNTERPARTS_REQUIRE_EXPLICIT_DIR":"1","COUNTERPARTS_CONFIG":d+"/c.json"};json.dump({"dataDir":d+"/store"},open(d+"/c.json","w"))
    p=subprocess.Popen([bun,"--no-env-file","run",pkg+"/src/adapters/mcp/bin/serve.ts","--dir",d+"/store","--scope",d],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,env=env)
    def ask(i,m,q):
        p.stdin.write(json.dumps(dict(jsonrpc="2.0",id=i,method=m,params=q))+"\n");p.stdin.flush()
        while True:
            r=json.loads(p.stdout.readline())
            if r.get("id")==i: return r["result"]
    ask(1,"initialize",dict(protocolVersion="2025-06-18",capabilities={},clientInfo=dict(name="t",version="1")));L=ask(2,"tools/list",{})["tools"];p.kill()
    t={x["name"]:x["inputSchema"]["properties"] for x in L};out[a]=json.dumps(L)
    print(a,len(L),"tools |",t["remember"]["updates"]["description"][:110],"|",t["session_end"]["memories"]["items"]["properties"]["updates"]["description"][:110])
print("same but for the sentence:",out["one"]==out["two"].replace(" The old text leaves view: repeat what still holds.",""))
