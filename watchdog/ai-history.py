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

def benchmark_slot(payload, run_id, now, slot):
    # An explicit UTC hour authorizes at most one ordinary scheduled run. A
    # duplicate/later run, rerun or delayed prior slot cannot consume another
    # benchmark reservation. Existing admit() remains the global daily gate.
    if not isinstance(slot,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}",slot):
        return False
    now=now.astimezone(dt.timezone.utc)
    if now.strftime("%Y-%m-%dT%H")!=slot:
        return False
    matching=[]
    for r in complete_rows(payload,"schedule"):
        start=iso(r.get("run_started_at") or r["created_at"]).astimezone(dt.timezone.utc)
        if start.strftime("%Y-%m-%dT%H")==slot:
            matching.append(r)
    return len(matching)==1 and matching[0]["id"]==run_id and matching[0].get("run_attempt")==1

def admission_mode(ok, payload, run_id, now, event, slot, audit_succeeded, non_x_enabled=False):
    if not ok:
        return "none"
    if event=="schedule" and benchmark_slot(payload,run_id,now,slot):
        return "benchmark"
    if audit_succeeded:
        return "production"
    return "non_x" if non_x_enabled and event=="schedule" else "none"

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
        mode="none"
        if ok:
            try:
                mode=admission_mode(ok,v,int(os.environ["GITHUB_RUN_ID"]),now,os.environ.get("GITHUB_EVENT_NAME"),
                    os.environ.get("RADAR_AI_BENCHMARK_UTC_HOUR"),os.environ.get("RADAR_AI_AUDIT_SUCCEEDED")=="yes",os.environ.get("RADAR_AI_NON_X_SHADOW_ENABLED")=="yes")
            except (ValueError,KeyError,TypeError,AttributeError):
                mode="none"
        print(f"admitted={'yes' if mode!='none' else 'no'}")
        print(f"mode={mode}")
        print(f"recent_runs={count}")
        print("previous_runs="+",".join(map(str,previous)))
        source_history=[]
        if mode=="non_x":
            for r in complete_rows(v,"schedule"):
                if r["id"]!=int(os.environ["GITHUB_RUN_ID"]) and r.get("status")=="completed" and r.get("run_attempt")==1:
                    source_history.append((iso(r.get("run_started_at") or r["created_at"]),r["id"]))
        print("previous_source_runs="+",".join(str(rid) for _,rid in sorted(source_history,reverse=True)[:8]))
    elif mode=="combine":
        prior=bounded_json(sys.argv[2],MAX_HISTORY_BYTES)
        review=bounded_json(sys.argv[3],MAX_INPUT_BYTES)
        current=review.get("reviewed_digests",[]) if review.get("run_status")=="reviewed" else []
        pathlib.Path(sys.argv[4]).write_text(json.dumps(combine(prior,current))+"\n",encoding="utf-8")
    else:
        raise SystemExit("unknown mode")
if __name__=="__main__":
    main()
