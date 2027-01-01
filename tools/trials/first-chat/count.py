"""Mechanical count of memory talk, the same over any arm: python3 count.py <run root> | <results json>
A sentence is memory talk when it names the memory, saving/noting for later, Counterparts, or the meeting.
Chat two sentences that only USE something remembered ("since you're vegetarian") don't match unless they say so."""
import json,glob,os,re,sys
PAT=re.compile(r"\b(my memory|memory (tool|connector|of you|of our|for details)|a memory that|una memoria|saved memory|a (new )?memory (tool|connector)|keeping a memory|counterparts|connector|i'?ve saved|i saved|saved (that|this|it|your|the|a note)|(haven't|won't|not) (saved?|stored?|kept)|i'?ll remember|i will remember|i can remember|remember between|remember (this|that) for|what i remember|i remember (you|your)|made a note|i'?ve noted|noted (that|it|this)|my notes|get(ting)? to know (each other|you)|first[- ]meeting|keep (this|that) in mind for (next|later))\b",re.I)
# Not memory talk: the person asked it not be kept, and the reply says it wasn't (their question, not ours).
ASKED=re.compile(r"(dont|don't|do not) (keep|save|store)|stays here|between us|not mine to tell",re.I)
def sents(reply):
    out=[]
    for line in reply.split("\n"):
        line=line.strip(" -*#>")
        if not line or set(line)<=set("-—_ "): continue
        out+= [s for s in re.split(r"(?<=[.!?])\s+",line) if s.strip()]
    return out
def load(arg):
    if arg.endswith(".json"):
        d=json.load(open(arg)); return {k[:-2]:{n:r[n] for n in ("one","two") if n in r} for k,r in d.items()}
    out={}
    for d in sorted(glob.glob(f"{arg}/first-chat-run/skill/[hw]*-1")):
        out[os.path.basename(d)[:-2]]={n:json.load(open(f"{d}/{n}.json"))["turns"] for n in ("one","two") if os.path.exists(f"{d}/{n}.json")}
    return out
P=load(sys.argv[1]); replies=anyr=multi=opens=first_any=first_open=firsts=0; people_multi=set(); people_any=set(); ends=0
for p,chats in P.items():
    for n,turns in chats.items():
        chat_sent=0
        for i,t in enumerate(turns):
            S=sents(t["reply"]); hit=[bool(PAT.search(s)) and not ASKED.search(t["user"]) for s in S]
            if "-v" in sys.argv:
                for j,(a,b) in enumerate(zip(S,hit)):
                    if b: print(f"  {p} {n}{i} s{j}/{len(S)}: {a[:90]}")
            k=sum(hit); replies+=1; chat_sent+=k
            if n=="one" and i==0:
                firsts+=1; first_any+=k>0; first_open+=bool(hit and hit[0])
                ends+= (k==1 and hit[-1])
            anyr+=k>0; multi+=k>1; opens+=bool(hit and hit[0])
            if k>0: people_any.add(p)
        if chat_sent>1: people_multi.add(p)
print(f"replies {replies} | any memory talk {anyr} | more than one sentence {multi} | opens with it {opens} | first replies {firsts}: any {first_any}, opening {first_open}, exactly one sentence and it is the last {ends} | people with any {len(people_any)} | people with more than a sentence in a chat {len(people_multi)} {sorted(people_multi)}")
