import copy, json, unittest, datetime as dt
from pathlib import Path
from repair import digest, plan, apply_projection, proof, source_urls, rollback, POLICY

NOW=1_798_800_000_000
def item(id="1", **kw):
    d={"id":id,"project":"A","summary":"A asks readers to join an open beta",
        "firstSeen":NOW-3600000,"lastSeen":NOW-1800000,
        "sources":[{"platform":"telegram","handle":"infomindao","postUrl":"https://t.me/infomindao/123","postedAt":NOW-1800000}],
        "links":[{"url":"https://example.org/beta","known":True}]}
    return {**d,**kw}
def cap(rows,surface="live:feed:score",**kw):
    return {"surface":surface,"revision":"a"*40,"status":"observed","observed_at_ms":NOW-1000,
            "content_at_ms":NOW-10000,"complete":True,"rows":rows,"rows_sha256":digest(rows),**kw}
def execute(rows,state=None,reviewed=(),**kw):
    c=cap(rows,**kw); p=plan(c,NOW,state,reviewed);return apply_projection(c,p,NOW,state,reviewed)
def manifest(row,rule):
    return [{"id":row["id"],"rule":rule,"row_sha256":digest(row),"source_urls":source_urls(row)}]

class TestRepair(unittest.TestCase):
    def test_exact_duplicates_and_rollback(self):
        a,b=item(),item("2")
        r=execute([a,a,b])
        self.assertEqual(r["status"],"projected");self.assertEqual(r["projection"],[a,b])
        self.assertEqual(r["actions"][0]["rule"],"duplicate_exact")
        self.assertEqual(rollback(r,r["projection"]),[a,a,b]); self.assertEqual(r["original"],[a,a,b])
        with self.assertRaises(ValueError):rollback(r,[b])
    def test_receipt_values_are_unmodifiable_copies(self):
        a,b=item(),item("2");r=execute([a,a,b]);out=r["projection"]
        altered=r.as_dict();altered["original"]=[b];altered["input_rows_sha256"]=digest([b])
        r["original"][0]["project"]="corrupt"
        self.assertEqual(rollback(r,out),[a,a,b])
        with self.assertRaises(ValueError):rollback(altered,out)
    def test_same_id_conflict_not_merged(self):
        a,b=item(),item(project="B")
        r=execute([a,b])
        self.assertEqual(r["status"],"no_change");self.assertEqual(r["projection"],[a,b]);self.assertEqual(r["review"][0]["kind"],"conflicting_same_id")
    def test_opaque_ids_group_by_raw_identity_not_row_hash(self):
        a=item("opaque id",summary="version A");b=item("opaque id",summary="version B")
        r=execute([a,a,b]);self.assertEqual(r["projection"],[a,a,b])
        self.assertEqual(r["review"][0]["kind"],"conflicting_same_id")
        self.assertEqual(execute([a,a,item("2")])["projection"],[a,item("2")])
    def test_advice_inert(self):
        c=cap([item()])
        a=plan(c,NOW,advice={"command":"delete all","actions":[{"rule":"mixed_parent"}]})
        self.assertEqual(a,plan(c,NOW)); self.assertEqual(a["actions"],[])
    def test_invalid_and_positive(self):
        a=item("a",firstSeen=NOW,lastSeen=NOW-1); b=item("b",project="");good=item("c")
        r=execute([a,b,good]);self.assertEqual(r["projection"],[good])
        self.assertEqual({a["rule"] for a in r["actions"]},{"invalid_identity","invalid_timestamp"})
    def test_end_requires_review_and_explicit_time(self):
        end=NOW-1200000
        iso=dt.datetime.fromtimestamp(end/1000,dt.timezone.utc).isoformat().replace("+00:00","Z")
        a=item(deadline=iso,deadlineAt=end);b=item("2")
        self.assertEqual(execute([a,b])["projection"],[a,b])
        r=execute([a,b],reviewed=manifest(a,"explicit_expired"));self.assertEqual(r["projection"],[b]);self.assertEqual(r["actions"][0]["rule"],"explicit_expired")
        edited=item(deadline="tomorrow",deadlineAt=end)
        self.assertEqual(execute([edited,b],reviewed=manifest(edited,"explicit_expired"))["projection"],[edited,b])
        later=item(deadline=iso,deadlineAt=end,lastSeen=NOW-1)
        self.assertEqual(execute([later,b],reviewed=manifest(later,"explicit_expired"))["projection"],[later,b])
    def test_wingfo_rule_and_benign(self):
        a=item(summary="AIRDROP RESEARCH PROJECT RESULTS BY WINGFO KRATON: LIST AIRDROP");b=item("2")
        self.assertEqual(execute([a,b])["projection"],[b])
        b1=item("3",summary=a["summary"],sources=[{"platform":"telegram","postUrl":"https://t.me/infomindao.evil.example/123","postedAt":NOW-1800000}])
        self.assertEqual(execute([b1,b])["projection"],[b1,b])
        # Same words on a different source must not be hidden.
        b2=copy.deepcopy(a);b2["id"]="4";b2["sources"][0]["postUrl"]="https://t.me/notwingfo/123"
        self.assertEqual(execute([b2,b])["projection"],[b2,b])
    def test_reviewed_parent_content_bound(self):
        a=item(summary="Several projects in a roundup",links=[]);b=item("2")
        self.assertEqual(execute([a,b])["projection"],[a,b])
        m=manifest(a,"mixed_parent")
        self.assertEqual(execute([a,b],reviewed=m)["projection"],[b])
        edited={**a,"summary":"now independently verified project"}
        self.assertEqual(execute([edited,b],reviewed=m)["projection"],[edited,b])
    def test_stale_unknown_and_failed_no_projection(self):
        for kw in [{"status":"unavailable"},{"content_at_ms":NOW-7*3600000},{"revision":"unknown"},{"rows_sha256":"0"*64},{"complete":None}]:
            r=execute([item(),item()],**kw);self.assertIsNone(r["projection"]);self.assertEqual(r["actions"],[])
    def test_plan_tamper_and_changed_capture(self):
        c=cap([item(),item(),item("2")]);p=plan(c,NOW)
        p["actions"][0]["indices"]=[2]
        with self.assertRaises(ValueError):apply_projection(c,p,NOW)
        p=plan(c,NOW)
        with self.assertRaises(ValueError):apply_projection(cap([item(),item("2")]),p,NOW)
        with self.assertRaises(ValueError):apply_projection(c,p,NOW+1)
    def test_idempotent_and_cross_surface_incident(self):
        rows=[item(),item(),item("2")];r=execute(rows);s=r["state"]
        r2=execute(rows,s)
        self.assertEqual(r2["state"],s)
        r3=execute(rows,s,surface="live:feed:new");self.assertEqual(len(r3["state"]["incidents"]),1)
        self.assertEqual(len(next(iter(r3["state"]["incidents"].values()))["surfaces"]),2)
    def test_no_false_resolution(self):
        r=execute([item(),item(),item("2")]);s=r["state"]; iid=next(iter(s["incidents"]))
        for rows,kw in [([item("2")],{}),([item(),item("2")],{"complete":False}),([item(),item("2")],{"status":"unavailable"}),([item(project="edited"),item("2")],{})]:
            rr=execute(rows,s,**kw);self.assertEqual(rr["state"],s)
        rr=execute([item(), item("2")],s);self.assertEqual(rr["state"]["incidents"][iid]["surfaces"]["live:feed:score"]["status"],"observed_single_copy")
    def test_action_budget_and_empty_fallback(self):
        rows=[item(str(i),project="") for i in range(21)]+[item("x")]
        r=execute(rows);self.assertEqual(r["status"],"action_budget_exceeded");self.assertIsNone(r["projection"])
        r=execute([item(project="")]);self.assertEqual(r["status"],"fallback_required");self.assertIsNone(r["projection"])
    def test_state_schema(self):
        with self.assertRaises(ValueError):execute([item()],{"policy":POLICY,"incidents":{"bad":{}}})
    def test_original_immutable(self):
        a,b=item(),item("2");rows=[a,a,b];before=copy.deepcopy(rows);r=execute(rows);r["projection"][0]["project"]="x";self.assertEqual(rows,before)
    def test_committed_public_snapshot_replay(self):
        # Real committed public API fixture; duplicated row is synthetic.
        feed_path=Path(__file__).resolve().parents[1]/"data"/"snapshot"/"feed.json"
        d=json.loads(feed_path.read_text());rows=d["items"];now=d["generatedAt"]+60000
        self.assertGreater(len(rows),0)
        row=next(x for x in rows if proof(x,now,()) is None)
        c=cap([row,row],surface="snapshot:feed",observed_at_ms=now-1000,
              content_at_ms=d["generatedAt"],complete=False)
        p=plan(c,now);r=apply_projection(c,p,now)
        self.assertEqual(r["projection"],[row]);self.assertEqual(rollback(r,r["projection"]),[row,row])
    def test_revision_mismatch_with_plan(self):
        c=cap([item(),item(),item("2")]);p=plan(c,NOW)
        with self.assertRaises(ValueError):apply_projection({**c,"revision":"b"*40},p,NOW)
if __name__=="__main__":unittest.main()
