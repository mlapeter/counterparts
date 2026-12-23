"""lives.py <person> <p|q> [chats] [from] : one invented person's five chat days of four messages, on the version arms.json gives p or q.
One real night, before the fourth chat (9 November); none before the others. Real hooks and tools; the system prompt adds
only who is speaking and the time. Everything is under $KH_RUNS/lives/<person>-<p|q>, a fresh store named with --dir; the
folder the chat runs in has a neutral name. Never more than four model runs at once ($KH_RUNS/slots): a chat turn takes a
slot, and the turn that starts the night takes two, one kept until the night is done.
[from]: go on from that chat on the store already there (used for the setup check only)."""
import fcntl,hashlib,json,os,sys,time,uuid
HERE=os.path.dirname(os.path.abspath(__file__));T=os.path.dirname(HERE)
person,side=sys.argv[1:3];upto=int(sys.argv[3]) if len(sys.argv)>3 else 5;start=int(sys.argv[4]) if len(sys.argv)>4 else 0;assert side in("p","q")
RUNS=os.environ["KH_RUNS"];SCOPES=os.environ["KH_SCOPES"];PEOPLE=os.environ.get("KH_PEOPLE",T+"/people")
arm=json.load(open(RUNS+"/arms.json"))[person][side];assert arm in("one","two")
for k in list(os.environ):
    if k.startswith(("QP_","GEN_","STORY_CP_","ANTHROPIC_","COUNTERPARTS_")) or k in("RVM_CLOCK_OFFSET_MS","BUN_OPTIONS"): del os.environ[k]
SC=os.path.join(SCOPES,hashlib.sha256(f"{person}{side}1223c".encode()).hexdigest()[:8]);os.makedirs(SC,exist_ok=True)
os.environ.update(STORY_CP_PKG=os.path.join(RUNS,"pkg-"+arm),STORY_CP_APPEND_SYS="1",STORY_CP_SCOPE=SC)
sys.path.insert(0,HERE)
import common as C,cp_common as K
P=json.load(open(os.path.join(PEOPLE,person+".json")));L=os.path.join(RUNS,"lives",f"{person}-{side}")
ps={"base":L,"store":L+"/store","cfg":L+"/cfg","home":L+"/home","scope":SC,"logsdb":L+"/logs.db"}
off=lambda d,t: K.at_ms(d,t)-int(time.time()*1000)
def log(s): print(time.strftime("%H:%M:%S"),person,side,s,flush=True)
os.makedirs(RUNS+"/slots",exist_ok=True)
def take(n):
    """n of the four slots at once, all or none"""
    while True:
        got=[]
        for i in range(4):
            f=open(f"{RUNS}/slots/{i}","w")
            try: fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB);got.append(f)
            except OSError: f.close()
            if len(got)==n: return got
        for f in got: f.close()
        time.sleep(1.5)
def cli(at,*a):
    b=K.CLAUDE_BIN_DIR;K.CLAUDE_BIN_DIR="/nonexistent";c,o,e=K.cli(ps,cfg,at,*a);K.CLAUDE_BIN_DIR=b;assert c==0,(a,o,e)
if os.path.exists(L) and not start: raise SystemExit("already there: "+L)
C.WORK=L
for k in("store","home"): os.makedirs(ps[k],exist_ok=start>0)
C.make_home(ps["home"]);K.check_hermetic(ps);cfg=K.make_cfg(ps,name=P["first"])
for a in() if start else(("init","--name",P["first"]),("dream","--setting","off"),("wake-shape","on")): cli(off(P["chats"][0]["date"],"07:00"),*a)
for i,ch in enumerate(P["chats"][:upto]):
    if i<start: continue
    d,ms=ch["date"],ch["messages"];dd=os.path.join(L,"days",d);os.makedirs(dd);su=str(uuid.uuid4());cum=0.0;night=i==3
    if night: cli(off(d,"08:00"),"dream","--setting","auto");before=(K.night_row(ps) or {}).get("run")
    for j,m in enumerate(ms):
        t=f"{9+j//2:02d}:{'00' if j%2==0 else '30'}";last=j==len(ms)-1;flag=dd+"/force-ask"
        if last: open(flag,"w").write("1")
        held=take(2 if night and j==0 else 1)
        r=K.run_cp(m,ps=ps,cfg=cfg,offset_ms=off(d,t),system=f"You're chatting with {P['name']}. It is {K.label(d,t)}.",session=su,first=j==0,stream_path=f"{dd}/m{j+1}.jsonl",tee=dd+"/hooks.jsonl",force_flag=flag if last else None,force_log=dd+"/stop-asks.jsonl" if last else None,last=last,prev_cost=cum)
        held.pop().close()
        if last and os.path.exists(flag): os.remove(flag)
        if not C.ok(r): raise SystemExit(f"{person} {side} {d} m{j+1} failed: exit {r['exit']} {r['stderr'][-300:]} {str(r['answer'])[:200]}")
        cum+=r["cost_usd"] or 0
        if night and j==0:
            row=K.night_row(ps);t0=time.time()
            while (not row or row.get("run")==before) and time.time()-t0<60: time.sleep(3);row=K.night_row(ps)
            if not row or row.get("run")==before: raise SystemExit(f"{person} {side}: a night was due and none started")
            row=K.wait_night(ps,before,timeout_s=1500,poll=5,log=log)
            if row.get("state")!="done": raise SystemExit(f"{person} {side}: night {row.get('state')} {row.get('reason')}")
            K.settle(ps,timeout_s=120,log=log);json.dump(row,open(L+"/night.json","w"))
            cli(off(d,"09:20"),"dream","--setting","off");log(f"night done, {len(row.get('children') or [])} runs, {round(time.time()-t0)}s")
        for f in held: f.close()
    w=K.settle(ps,log=log);n=K.q(ps,"select count(*) from memories")[0][0]
    log(f"{d} done: {len(ms)} messages, settled {w}s, memories {n}")
open(L+"/READY","w").write(time.strftime("%H:%M:%S"));log("READY")
