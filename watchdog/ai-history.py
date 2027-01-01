"""Read only same-workflow schedule and manual dispatch metadata. No model calls or credential access."""
import datetime as dt
import json
import os
import pathlib
import re
import sys

MAX_RECENT_RUNS = 8
MIDNIGHT_GUARD = dt.timedelta(minutes=10)
MAX_INPUT_BYTES = 2 * 1024 * 1024
MAX_HISTORY_BYTES = 320 * 1024
MAX_HISTORY = 4096

def iso(x):
    if not isinstance(x, str):
        raise ValueError("missing timestamp")
    v = dt.datetime.fromisoformat(x.replace("Z", "+00:00"))
    if v.tzinfo is None:
        raise ValueError("missing timezone")
    return v

def complete_rows(payload, event):
    rows=payload["workflow_runs"]
    if not isinstance(rows,list) or payload["total_count"]!=len(rows) or len(rows)>100:
        raise ValueError("incomplete run history")
    if any(r.get("event")!=event or r.get("head_branch")!="master" for r in rows):
        raise ValueError("mixed run history")
    return rows

def admit(payload, run_id, now, *, manual_payload, event="schedule", manual_smoke=False):
    rows=complete_rows(payload,"schedule")+complete_rows(manual_payload,"workflow_dispatch")
    now=now.astimezone(dt.timezone.utc)
    day_start=now.replace(hour=0,minute=0,second=0,microsecond=0)
    day_end=day_start+dt.timedelta(days=1)
    ids=set(); recent=[]; previous=[]; manual_recent=0; current_start=None; current_attempt=None; current_event=None
    for r in rows:
        rid=r["id"]
        if not isinstance(rid,int) or isinstance(rid,bool) or rid<=0 or rid in ids:
            raise ValueError("invalid run id")
        ids.add(rid)
        start=iso(r.get("run_started_at") or r["created_at"])
        if start>now+dt.timedelta(minutes=2):
            raise ValueError("future run")
        # Cloudflare's shared Free allowance resets at UTC midnight. Counting
        # 24h10m would include nine ordinary three-hour schedule starts forever.
        # Count unfinished old runs conservatively in case they remain queued.
        if day_start<=start<day_end or r.get("status")!="completed":
            recent.append(rid)
            if r["event"]=="workflow_dispatch":
                # REST metadata does not prove which inputs a historical run
                # used. Count every manual dispatch, including audit-only.
                manual_recent+=1
        if rid==run_id:
            current_start=start
            current_attempt=r.get("run_attempt")
            current_event=r["event"]
        if rid!=run_id and r.get("status")=="completed" and r.get("conclusion")=="success" and r.get("run_attempt")==1 and start<=now:
            previous.append((start,rid))
    if current_start is None:
        raise ValueError("current run missing")
    event_allowed=event=="schedule" or (event=="workflow_dispatch" and manual_smoke is True and manual_recent==1)
    eligible=day_start<=current_start<=now and current_attempt==1 and current_event==event and event_allowed and now<day_end-MIDNIGHT_GUARD
    return eligible and len(recent)<=MAX_RECENT_RUNS, len(recent), [rid for _,rid in sorted(previous,reverse=True)[:8]]

def digests(value):
    if not isinstance(value,list) or len(value)>MAX_HISTORY:
        raise ValueError("invalid digest history")
    if any(not isinstance(x,str) or not re.fullmatch("[a-f0-9]{64}",x) for x in value):
        raise ValueError("invalid digest")
    return value

def combine(prior, current):
    # Drop oldest keys once bounded. Only complete valid reviews (including
    # abstentions) are remembered; failed attempts never enter history.
    return list(dict.fromkeys(digests(prior)+digests(current)))[-MAX_HISTORY:]

def bounded_json(path, limit):
    with open(path,"rb") as f:
        data=f.read(limit+1)
    if len(data)>limit:
        raise ValueError("input exceeds size limit")
    return json.loads(data)

def main():
    mode=sys.argv[1]
    if mode=="admit":
        now=dt.datetime.now(dt.timezone.utc)
        try:
            v=bounded_json(sys.argv[2],MAX_INPUT_BYTES)
            manual=bounded_json(sys.argv[3],MAX_INPUT_BYTES)
            ok,count,previous=admit(v,int(os.environ["GITHUB_RUN_ID"]),now,manual_payload=manual,
                event=os.environ["GITHUB_EVENT_NAME"],manual_smoke=os.environ.get("RADAR_AI_MANUAL_SMOKE")=="yes")
        except (ValueError,KeyError,TypeError,OSError,IndexError,AttributeError):
            ok,count,previous=False,0,[]
        print(f"admitted={'yes' if ok else 'no'}")
        print(f"recent_runs={count}")
        print("previous_runs="+",".join(map(str,previous)))
    elif mode=="combine":
        prior=bounded_json(sys.argv[2],MAX_HISTORY_BYTES)
        review=bounded_json(sys.argv[3],MAX_INPUT_BYTES)
        current=review.get("reviewed_digests",[]) if review.get("run_status")=="reviewed" else []
        pathlib.Path(sys.argv[4]).write_text(json.dumps(combine(prior,current))+"\n",encoding="utf-8")
    else:
        raise SystemExit("unknown mode")
if __name__=="__main__":
    main()
