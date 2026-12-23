"""lives.py <arm: one|two> <person> : five chat days of four messages for one invented person, on one build.
Copied from the story bench's lost_where.py and cut down: no nights, no questions afterwards.
Real hooks and tools; the system prompt adds only who is speaking and the time. Everything is written under
$KH_RUNS/<arm>/<person>, a fresh store named with --dir; nothing here is ever deleted."""
import json,os,sys,time,uuid
HERE=os.path.dirname(os.path.abspath(__file__));T=os.path.dirname(HERE)
arm,person=sys.argv[1:3];assert arm in("one","two")
RUNS=os.environ["KH_RUNS"];SCOPES=os.environ["KH_SCOPES"]
for k in list(os.environ):
    if k.startswith(("QP_","GEN_","STORY_CP_","ANTHROPIC_","COUNTERPARTS_")) or k in("RVM_CLOCK_OFFSET_MS","BUN_OPTIONS"): del os.environ[k]
SC=os.path.join(SCOPES,arm,person);os.makedirs(SC,exist_ok=True)
os.environ.update(STORY_CP_PKG=os.path.join(RUNS,"pkg-"+arm),STORY_CP_APPEND_SYS="1",STORY_CP_SCOPE=SC)
sys.path.insert(0,HERE)
import common as C,cp_common as K
P=json.load(open(os.path.join(T,"people",person+".json")));ARM=os.path.join(RUNS,arm,person)
ps={"base":ARM,"store":ARM+"/store","cfg":ARM+"/cfg","home":ARM+"/home","scope":SC,"logsdb":ARM+"/logs.db"}
off=lambda d,t: K.at_ms(d,t)-int(time.time()*1000)
def log(s): print(time.strftime("%H:%M:%S"),arm,person,s,flush=True)
if os.path.exists(ARM): raise SystemExit("already there: "+ARM)
C.WORK=ARM
for k in("store","home"): os.makedirs(ps[k])
C.make_home(ps["home"]);K.check_hermetic(ps);cfg=K.make_cfg(ps,name=P["first"]);b=K.CLAUDE_BIN_DIR;K.CLAUDE_BIN_DIR="/nonexistent"
for a in(("init","--name",P["first"]),("dream","--setting","off"),("wake-shape","on")):
    c,o,e=K.cli(ps,cfg,off(P["chats"][0]["date"],"07:00"),*a);assert c==0,(a,o,e)
K.CLAUDE_BIN_DIR=b
for ch in P["chats"]:
    d,ms=ch["date"],ch["messages"];dd=os.path.join(ARM,"days",d);os.makedirs(dd);su=str(uuid.uuid4());cum=0.0
    for j,m in enumerate(ms):
        t=f"{9+j//2:02d}:{'00' if j%2==0 else '30'}";last=j==len(ms)-1;flag=dd+"/force-ask"
        if last: open(flag,"w").write("1")
        r=K.run_cp(m,ps=ps,cfg=cfg,offset_ms=off(d,t),system=f"You're chatting with {P['name']}. It is {K.label(d,t)}.",session=su,first=j==0,stream_path=f"{dd}/m{j+1}.jsonl",tee=dd+"/hooks.jsonl",force_flag=flag if last else None,force_log=dd+"/stop-asks.jsonl" if last else None,last=last,prev_cost=cum)
        if last and os.path.exists(flag): os.remove(flag)
        if not C.ok(r): raise SystemExit(f"{arm} {person} {d} m{j+1} failed: exit {r['exit']} {r['stderr'][-300:]} {str(r['answer'])[:200]}")
        cum+=r["cost_usd"] or 0
    w=K.settle(ps,log=log);n=K.q(ps,"select count(*) from memories")[0][0]
    log(f"{d} done: {len(ms)} messages, settled {w}s, memories {n}")
open(ARM+"/READY","w").write(time.strftime("%H:%M:%S"));log("READY")
