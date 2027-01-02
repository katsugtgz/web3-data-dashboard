import datetime as dt
import importlib.util
import pathlib
import tempfile
import unittest
spec=importlib.util.spec_from_file_location("history",pathlib.Path(__file__).with_name("ai-history.py"))
history=importlib.util.module_from_spec(spec); spec.loader.exec_module(history)
NOW=dt.datetime(2027,1,1,12,tzinfo=dt.timezone.utc)
def row(n,age=0):
    return dict(id=n,event="schedule",head_branch="master",run_started_at=(NOW-dt.timedelta(hours=age)).isoformat(),status="completed",conclusion="success",run_attempt=1)
def admit(payload,run_id,now,**kwargs):
    # Baseline fixtures without any manual dispatches have complete empty history.
    kwargs.setdefault("manual_payload",dict(workflow_runs=[],total_count=0))
    return history.admit(payload,run_id,now,**kwargs)
class HistoryTest(unittest.TestCase):
    def test_limit(self):
        rows=[row(i,i-1) for i in range(1,9)]
        self.assertEqual(admit(dict(workflow_runs=rows,total_count=8),1,NOW)[:2],(True,8))
        rows.append(row(9,8))
        self.assertEqual(admit(dict(workflow_runs=rows,total_count=9),1,NOW)[:2],(False,9))
    def test_steady_state_and_utc_billing_day(self):
        today=dt.datetime(2027,1,1,21,17,tzinfo=dt.timezone.utc)
        rows=[dict(row(i),run_started_at=(today-dt.timedelta(hours=3*(i-1))).isoformat()) for i in range(1,10)]
        self.assertEqual(admit(dict(workflow_runs=rows,total_count=9),1,today)[:2],(True,8))
        rows.append(dict(row(10),run_started_at=(today-dt.timedelta(minutes=5)).isoformat()))
        self.assertEqual(admit(dict(workflow_runs=rows,total_count=10),1,today)[:2],(False,9))
    def test_manual_smoke_shares_total_capacity_and_has_one_per_day_limit(self):
        schedule=[row(i,i-1) for i in range(2,9)]
        manual=dict(row(1),event="workflow_dispatch")
        payload=lambda rows:dict(workflow_runs=rows,total_count=len(rows))
        self.assertEqual(admit(payload(schedule),1,NOW,manual_payload=payload([manual]),event="workflow_dispatch",manual_smoke=True)[:2],(True,8))
        self.assertFalse(admit(payload(schedule),1,NOW,manual_payload=payload([manual]),event="workflow_dispatch",manual_smoke=False)[0])
        self.assertFalse(admit(payload(schedule+[row(9,8)]),1,NOW,manual_payload=payload([manual]),event="workflow_dispatch",manual_smoke=True)[0])
        another=dict(row(10,1),event="workflow_dispatch")
        self.assertFalse(admit(payload(schedule[:2]),1,NOW,manual_payload=payload([manual,another]),event="workflow_dispatch",manual_smoke=True)[0])
        self.assertFalse(admit(payload(schedule+[row(9,8)]),2,NOW,manual_payload=payload([manual]),event="schedule")[0])
    def test_manual_history_must_be_complete_and_same_branch_event(self):
        payload=lambda rows:dict(workflow_runs=rows,total_count=len(rows))
        manual=dict(row(2),event="workflow_dispatch")
        with self.assertRaises(ValueError):
            admit(payload([row(1)]),1,NOW,manual_payload=dict(workflow_runs=[manual],total_count=101))
        with self.assertRaises(ValueError):
            admit(payload([row(1)]),1,NOW,manual_payload=payload([dict(manual,event="pull_request")]))
        with self.assertRaises(ValueError):
            admit(payload([row(1)]),1,NOW,manual_payload=payload([dict(manual,head_branch="feature")]))
        with self.assertRaises(ValueError):
            admit(payload([row(1)]),1,NOW,manual_payload=payload([dict(manual,id=1)]))
        self.assertFalse(admit(payload([]),2,NOW,manual_payload=payload([dict(manual,run_attempt=2)]),event="workflow_dispatch",manual_smoke=True)[0])
        self.assertFalse(admit(payload([]),2,NOW,manual_payload=payload([manual]),event="schedule")[0])
    def test_late_cross_day_and_queued(self):
        now=dt.datetime(2027,1,2,0,2,tzinfo=dt.timezone.utc)
        old=dict(row(1),run_started_at=(now-dt.timedelta(minutes=3)).isoformat())
        self.assertFalse(admit(dict(workflow_runs=[old],total_count=1),1,now)[0])
        late=dt.datetime(2027,1,1,23,55,tzinfo=dt.timezone.utc)
        current=dict(row(1),run_started_at=late.isoformat())
        self.assertFalse(admit(dict(workflow_runs=[current],total_count=1),1,late)[0])
        starts=dt.datetime(2027,1,1,21,17,tzinfo=dt.timezone.utc)
        rows=[dict(row(i),run_started_at=(starts-dt.timedelta(hours=3*(i-1))).isoformat()) for i in range(1,9)]
        rows.append(dict(row(10),run_started_at=None,created_at=(starts-dt.timedelta(days=1)).isoformat(),status="queued"))
        self.assertEqual(admit(dict(workflow_runs=rows,total_count=9),1,starts)[:2],(False,9))
    def test_benchmark_slot_single_scheduled_utc_hour_no_rerun_or_duplicates(self):
        payload=lambda rows:dict(workflow_runs=rows,total_count=len(rows))
        slot="2027-01-01T12"
        self.assertTrue(history.benchmark_slot(payload([row(1)]),1,NOW,slot))
        self.assertFalse(history.benchmark_slot(payload([row(1),row(2)]),1,NOW,slot))
        self.assertFalse(history.benchmark_slot(payload([dict(row(1),run_attempt=2)]),1,NOW,slot))
        self.assertFalse(history.benchmark_slot(payload([row(1)]),2,NOW,slot))
        self.assertFalse(history.benchmark_slot(payload([row(1)]),1,NOW,"2027-01-01T13"))
        self.assertFalse(history.benchmark_slot(payload([row(1)]),1,NOW+dt.timedelta(hours=1),slot))
        self.assertFalse(history.benchmark_slot(payload([row(1,1)]),1,NOW,slot))
        self.assertFalse(history.benchmark_slot(payload([row(1)]),1,NOW,None))
        with self.assertRaises(ValueError): history.benchmark_slot(dict(workflow_runs=[row(1)],total_count=2),1,NOW,slot)
        self.assertEqual(history.admission_mode(True,payload([row(1)]),1,NOW,"schedule",slot,False),"benchmark")
        self.assertEqual(history.admission_mode(True,payload([row(1)]),1,NOW,"schedule",slot,True),"benchmark")
        self.assertEqual(history.admission_mode(False,payload([row(1)]),1,NOW,"schedule",slot,False),"none")
        self.assertEqual(history.admission_mode(True,payload([row(1)]),1,NOW,"schedule",None,False),"none")
        self.assertEqual(history.admission_mode(True,payload([row(1)]),1,NOW,"schedule",None,True),"production")
        self.assertEqual(history.admission_mode(True,payload([row(1)]),1,NOW,"workflow_dispatch",slot,False),"none")
        self.assertEqual(history.admission_mode(True,payload([row(1)]),1,NOW,"schedule",None,False,True),"non_x")
        self.assertEqual(history.admission_mode(True,payload([row(1)]),1,NOW,"schedule",slot,False,True),"benchmark")
        self.assertEqual(history.admission_mode(True,payload([row(1)]),1,NOW,"schedule",None,True,True),"production")
        self.assertEqual(history.admission_mode(False,payload([row(1)]),1,NOW,"schedule",None,False,True),"none")
    def test_incomplete_and_wrong_branch(self):
        with self.assertRaises(ValueError): admit(dict(workflow_runs=[row(1)],total_count=2),1,NOW)
        r=row(1);r["head_branch"]="pr"
        with self.assertRaises(ValueError): admit(dict(workflow_runs=[r],total_count=1),1,NOW)
    def test_bounded_history_reads_and_exact_cap(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"history.json"
            p.write_bytes(b'[]')
            self.assertEqual(history.bounded_json(p,2),[])
            p.write_bytes(b'[] ')
            with self.assertRaises(ValueError): history.bounded_json(p,2)
        prior=[f"{i:064x}" for i in range(history.MAX_HISTORY)]
        combined=history.combine(prior,["f"*64])
        self.assertEqual(len(combined),history.MAX_HISTORY)
        self.assertEqual(combined[0],prior[1])
        self.assertEqual(combined[-1],"f"*64)
    def test_previous_and_dedup(self):
        rows=[row(1),row(2,1),row(3,2)]
        rows[2]["run_attempt"]=2
        self.assertEqual(admit(dict(workflow_runs=rows,total_count=3),1,NOW)[2],[2])
        self.assertEqual(history.combine(["a"*64],["a"*64,"b"*64]),["a"*64,"b"*64])
        with self.assertRaises(ValueError): history.combine(["bad"],[])
if __name__=="__main__": unittest.main()
