"""Read only same-workflow schedule metadata. No model calls or credential access."""
import datetime as dt
import json
import os
import pathlib
import re
import sys

MAX_RECENT_RUNS = 8
WINDOW = dt.timedelta(hours=24, minutes=10)
MAX_HISTORY = 4096

def iso(x):
    if not isinstance(x, str):
        raise ValueError("missing timestamp")
    v = dt.datetime.fromisoformat(x.replace("Z", "+00:00"))
    if v.tzinfo is None:
        raise ValueError("missing timezone")
    return v

def admit(payload, run_id, now):
    rows = payload["workflow_runs"]
    if not isinstance(rows, list) or payload["total_count"] != len(rows) or len(rows)>100:
        raise ValueError("incomplete run history")
    ids=set(); recent=[]; previous=[]
    for r in rows:
        if r.get("event")!="schedule" or r.get("head_branch")!="master":
            raise ValueError("mixed run history")
        rid=r["id"]
        if not isinstance(rid,int) or isinstance(rid,bool) or rid<=0 or rid in ids:
            raise ValueError("invalid run id")
        ids.add(rid)
        start=iso(r.get("run_started_at") or r["created_at"])
        if start>now+dt.timedelta(minutes=2):
            raise ValueError("future run")
        if start>=now-WINDOW:
            recent.append(rid)
        if rid!=run_id and r.get("status")=="completed" and r.get("conclusion")=="success" and r.get("run_attempt")==1 and start<=now:
            previous.append((start,rid))
    if run_id not in recent:
        raise ValueError("current run missing")
    return len(recent)<=MAX_RECENT_RUNS, len(recent), [rid for _,rid in sorted(previous,reverse=True)[:8]]

def digests(value):
    if not isinstance(value,list) or len(value)>MAX_HISTORY:
        raise ValueError("invalid digest history")
    if any(not isinstance(x,str) or not re.fullmatch("[a-f0-9]{64}",x) for x in value):
        raise ValueError("invalid digest")
    return value

def combine(prior, current):
    # Drop oldest keys once bounded. Never consider an unreviewed/failed key completed.
    return list(dict.fromkeys(digests(prior)+digests(current)))[-MAX_HISTORY:]

def main():
    mode=sys.argv[1]
    if mode=="admit":
        v=json.load(open(sys.argv[2],encoding="utf-8"))
        now=dt.datetime.now(dt.timezone.utc)
        try:
            ok,count,previous=admit(v,int(os.environ["GITHUB_RUN_ID"]),now)
        except (ValueError,KeyError,TypeError):
            ok,count,previous=False,0,[]
        print(f"admitted={'yes' if ok else 'no'}")
        print(f"recent_runs={count}")
        print("previous_runs="+",".join(map(str,previous)))
    elif mode=="combine":
        prior=json.load(open(sys.argv[2],encoding="utf-8"))
        review=json.load(open(sys.argv[3],encoding="utf-8"))
        current=review.get("reviewed_digests",[]) if review.get("run_status")=="reviewed" else []
        pathlib.Path(sys.argv[4]).write_text(json.dumps(combine(prior,current))+"\n",encoding="utf-8")
    else:
        raise SystemExit("unknown mode")
if __name__=="__main__":
    main()
