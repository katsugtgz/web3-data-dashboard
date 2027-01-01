"""Offline Radar repair planner, pinned to master 63a5e3f. Pure projection only.
No networking, database, process execution, credentials or model calls.
"""
from __future__ import annotations
import copy, datetime as dt, hashlib, json, re
from collections import defaultdict
from dataclasses import dataclass

POLICY="radar-repair-v1"
MAX_ROWS=800
MAX_ACTIONS=20
MAX_STATE=4096
MAX_BYTES=8*1024*1024
MAX_AGE_MS=6*3600_000
SNAPSHOT_MAX_AGE_MS=30*3600_000
SURFACES={"live:feed:score","live:feed:new","snapshot:feed"}
ACTIONS={"duplicate_exact","invalid_identity","invalid_timestamp","explicit_expired","mixed_parent"}
HEX=re.compile(r"^[a-f0-9]{64}$")
SHA=re.compile(r"^[a-f0-9]{40}$")
KEY=re.compile(r"^[A-Za-z0-9:_./-]{1,160}$")
WINGFO_TITLE=re.compile(r"^\s*AIRDROP RESEARCH PROJECT RESULTS BY WINGFO KRATON\b",re.I)
WINGFO_SOURCE=re.compile(r"^https://t\.me/infomindao/[1-9]\d*$",re.I)

def enc(x):
    return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def digest(x): return hashlib.sha256(enc(x)).hexdigest()
def whole(x): return type(x) is int
def epoch(x): return whole(x) and x>0
def identity(x): return isinstance(x,str) and bool(x.strip())
def entity(item):
    # Group by the same nonempty raw ID accepted by proof. Hash all IDs
    # into one namespace, avoiding collisions with generated ledger keys.
    if isinstance(item,dict) and identity(item.get("id")):
        return "id:"+digest(item["id"])
    return "row:"+digest(item)[:24]
def source_urls(item):
    sources=item.get("sources")
    if not isinstance(sources,list) or not sources or not all(isinstance(s,dict) and identity(s.get("postUrl")) for s in sources): return None
    return sorted({s["postUrl"] for s in sources})
def iso_instant(x):
    # Only explicit ISO timestamp with an explicit timezone; no inferred calendar date, relative expression, or UTC default.
    if not isinstance(x,str) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)",x):return None
    try: return int(dt.datetime.fromisoformat(x.replace("Z","+00:00")).timestamp()*1000)
    except (ValueError,OverflowError):return None
def source_time_ok(item):
    return bool(source_urls(item)) and all(epoch(s.get("postedAt")) and item["firstSeen"]<=s["postedAt"]<=item["lastSeen"] for s in item["sources"])
def proof(item,now,reviewed):
    if not isinstance(item,dict) or not identity(item.get("id")) or not identity(item.get("project")):return "invalid_identity"
    first,last=item.get("firstSeen"),item.get("lastSeen")
    if not epoch(first) or not epoch(last) or first>last or last>now+120_000:return "invalid_timestamp"
    # More conservative than existing isEndedDrop: require the exact explicit source claim
    # and corroborated source time. Never infer expiration from deadlineAt alone.
    end=iso_instant(item.get("deadline"))
    if end is not None and item.get("deadlineAt")==end and last<=end<now and source_time_ok(item) and reviewed_match(item,reviewed,"explicit_expired"):return "explicit_expired"
    sources=item.get("sources")
    if isinstance(sources,list) and sources and all(isinstance(s,dict) and s.get("platform")=="telegram" and isinstance(s.get("postUrl"),str) and WINGFO_SOURCE.fullmatch(s["postUrl"]) for s in sources) and isinstance(item.get("summary"),str) and WINGFO_TITLE.match(item["summary"]):
        return "mixed_parent"
    # Optional, reviewed-in-code manifest. Match exact full row digest and all provenance;
    # production caller must import a static, reviewed manifest, never model/HTTP input.
    if reviewed_match(item,reviewed,"mixed_parent"):return "mixed_parent"
    return None

def reviewed_match(item,reviewed,rule):
    expected={"rule":rule,"id":item["id"],"row_sha256":digest(item),"source_urls":source_urls(item)}
    return bool(expected["source_urls"]) and any(r==expected for r in reviewed)

def capture_status(c,now):
    if not epoch(now) or not isinstance(c,dict) or c.get("surface") not in SURFACES or c.get("status")!="observed":return "unavailable"
    if not isinstance(c.get("revision"),str) or not SHA.fullmatch(c["revision"]):return "unknown_revision"
    if not epoch(c.get("observed_at_ms")) or not epoch(c.get("content_at_ms")):return "unknown_time"
    if c["content_at_ms"]>now+120_000 or c["observed_at_ms"]>now or now-c["observed_at_ms"]>900_000:return "invalid_observation_time"
    max_age=SNAPSHOT_MAX_AGE_MS if c["surface"]=="snapshot:feed" else MAX_AGE_MS
    if now-c["content_at_ms"]>max_age:return "stale"
    rows=c.get("rows")
    if not isinstance(rows,list) or len(rows)>MAX_ROWS:return "invalid_rows"
    try:
        if len(enc(rows))>MAX_BYTES:return "oversize"
        if c.get("rows_sha256")!=digest(rows):return "hash_mismatch"
    except (TypeError,ValueError,OverflowError):return "invalid_rows"
    if type(c.get("complete")) is not bool:return "unknown_coverage"
    return "observed"

def action_record(rule,surface,row,indices):
    key=entity(row)
    return {"rule":rule,"entity":key,"incident_id":digest([POLICY,rule,key]),"surface":surface,
            "row_sha256":digest(row),"indices":indices}

def empty_state():return {"policy":POLICY,"incidents":{}}
def validate_state(state):
    if not isinstance(state,dict) or set(state)!={"policy","incidents"} or state["policy"]!=POLICY or not isinstance(state["incidents"],dict) or len(state["incidents"])>MAX_STATE:raise ValueError("invalid state")
    for iid,e in state["incidents"].items():
        if not isinstance(iid,str) or not HEX.fullmatch(iid) or not isinstance(e,dict) or set(e)!={"rule","entity","surfaces"} or e["rule"] not in ACTIONS or not isinstance(e["entity"],str) or not KEY.fullmatch(e["entity"]) or iid!=digest([POLICY,e["rule"],e["entity"]]) or not isinstance(e["surfaces"],dict) or not set(e["surfaces"])<=SURFACES:raise ValueError("invalid state incident")
        for row in e["surfaces"].values():
            if not isinstance(row,dict) or row.get("status") not in {"projected_quarantine","observed_single_copy"} or any(not isinstance(row.get(k),str) or not HEX.fullmatch(row[k]) for k in ("attempt_key","row_sha256")) or not epoch(row.get("last_observed_ms")) or not epoch(row.get("recheck_by_ms")):raise ValueError("invalid state receipt")
def plan(c,now,state=None,reviewed=(),advice=None):
    """Plan exact actions from capture. Advice deliberately ignored, never normalized/executed."""
    state=empty_state() if state is None else state
    validate_state(state)
    status=capture_status(c,now)
    base={"policy":POLICY,"surface":c.get("surface") if isinstance(c,dict) else None,
          "capture_sha256":digest(c) if status=="observed" else None,
          "state_sha256":digest(state),"now":now,"status":status,"actions":[],"review":[]}
    if status!="observed":return base
    actions=[]; reviews=[]; rows=c["rows"]; byid=defaultdict(list)
    for i,row in enumerate(rows):byid[entity(row)].append((i,row))
    for key,matches in byid.items():
        hashes={digest(row) for _,row in matches}
        if len(hashes)>1:
            reviews.append({"kind":"conflicting_same_id","entity":key})
            # Conflicting variants are never guessed or collapsed. Validate later from source evidence.
            continue
        i,row=matches[0]; rule=proof(row,now,reviewed)
        if rule:actions.append(action_record(rule,c["surface"],row,[j for j,_ in matches]))
        elif len(matches)>1:actions.append(action_record("duplicate_exact",c["surface"],row,[j for j,_ in matches[1:]]))
    base["review"]=reviews
    if len(actions)>MAX_ACTIONS or sum(len(a["indices"]) for a in actions)>MAX_ACTIONS:
        base["status"]="action_budget_exceeded"; return base
    base["actions"]=actions
    return base

@dataclass(frozen=True)
class ProjectionReceipt:
    """Opaque local receipt; all public values are copies decoded from immutable bytes.
    This is not an authentication boundary for arbitrary caller code. Persisted
    evidence must be loaded from trusted, integrity-checked storage.
    """
    _encoded: bytes
    def as_dict(self): return json.loads(self._encoded)
    def __getitem__(self,key): return self.as_dict()[key]
    def get(self,key,default=None): return self.as_dict().get(key,default)

def seal(receipt): return ProjectionReceipt(enc(receipt))

def apply_projection(c,p,now,state=None,reviewed=()):
    """No writes. Recompute authorized plan against exact input and state. Return immutable receipt."""
    state=empty_state() if state is None else state
    if p!=plan(c,now,state,reviewed):raise ValueError("plan mismatch or changed evidence")
    receipt={"policy":POLICY,"mode":"dry_run_projection","status":p["status"],
             "capture_sha256":p["capture_sha256"],"actions":p["actions"],"review":p["review"],
             "input_rows_sha256":None,"output_rows_sha256":None,"original":None,"projection":None,
             "state":copy.deepcopy(state),"rollback_available":False}
    if p["status"]!="observed":return seal(receipt)
    rows=c["rows"]; removed={i for a in p["actions"] for i in a["indices"]}
    output=[copy.deepcopy(x) for i,x in enumerate(rows) if i not in removed]
    receipt["input_rows_sha256"]=digest(rows)
    # Never replace a nonempty feed with empty due to automated repair. Keep last known valid
    # generation at integration layer, not new broken source rows.
    if rows and not output:
        receipt["status"]="fallback_required";return seal(receipt)
    incidents=receipt["state"]["incidents"]
    current={a["incident_id"] for a in p["actions"]}
    for a in p["actions"]:
        existing=incidents.get(a["incident_id"],{"rule":a["rule"],"entity":a["entity"],"surfaces":{}})
        per=existing["surfaces"].get(c["surface"],{})
        attempt_key=digest([p["capture_sha256"],a["row_sha256"],a["indices"]])
        if per.get("attempt_key")!=attempt_key:
            existing["surfaces"][c["surface"]]={"status":"projected_quarantine","attempt_key":attempt_key,
                "row_sha256":a["row_sha256"],"last_observed_ms":p["now"],"recheck_by_ms":p["now"]+3*3600_000}
        incidents[a["incident_id"]]=existing
    # Absence, stale or partial observation never resolves incident. Even full bounded presence
    # of another version is not remediation proof; only explicit exact entity present and no
    # same rule remains. This prototype never closes incident across surfaces automatically:
    # status is per-surface and exact corrected row is required. Parent/expired/invalid identity
    # need explicit reviewed evidence before closure; duplicates have no durable absent proof.
    for iid,existing in incidents.items():
        active=existing["surfaces"].get(c["surface"])
        if iid in current or not active or not c["complete"] or existing["rule"]!="duplicate_exact":continue
        matches=[row for row in rows if entity(row)==existing["entity"]]
        if len(matches)==1 and proof(matches[0],p["now"],reviewed) is None and digest(matches[0])==active.get("row_sha256"):
            # The exact row survives once in a freshly observed complete source. Only this
            # surface is verified; other surfaces remain open.
            active["status"]="observed_single_copy"
            active["verified_ms"]=p["now"]
    if len(incidents)>MAX_STATE:
        receipt["status"]="state_budget_exceeded";receipt["state"]=copy.deepcopy(state);return seal(receipt)
    receipt["original"]=copy.deepcopy(rows);receipt["projection"]=output
    receipt["output_rows_sha256"]=digest(output);receipt["rollback_available"]=bool(p["actions"])
    receipt["status"]="projected" if p["actions"] else "no_change"
    return seal(receipt)

def rollback(receipt,current):
    """Return exact original snapshot only with matching output hash. Never blind restore."""
    if not isinstance(receipt,ProjectionReceipt):raise ValueError("rollback requires opaque local receipt")
    receipt=receipt.as_dict()
    if not receipt.get("rollback_available") or receipt.get("original") is None:return None
    if digest(current)!=receipt["output_rows_sha256"] or digest(receipt["original"])!=receipt["input_rows_sha256"]:raise ValueError("rollback evidence mismatch")
    return copy.deepcopy(receipt["original"])
