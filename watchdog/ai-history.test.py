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
class HistoryTest(unittest.TestCase):
    def test_limit(self):
        rows=[row(i,i-1) for i in range(1,9)]
        self.assertEqual(history.admit(dict(workflow_runs=rows,total_count=8),1,NOW)[:2],(True,8))
        rows.append(row(9,8))
        self.assertEqual(history.admit(dict(workflow_runs=rows,total_count=9),1,NOW)[:2],(False,9))
    def test_steady_state_and_utc_billing_day(self):
        today=dt.datetime(2027,1,1,21,17,tzinfo=dt.timezone.utc)
        rows=[dict(row(i),run_started_at=(today-dt.timedelta(hours=3*(i-1))).isoformat()) for i in range(1,10)]
        self.assertEqual(history.admit(dict(workflow_runs=rows,total_count=9),1,today)[:2],(True,8))
        rows.append(dict(row(10),run_started_at=(today-dt.timedelta(minutes=5)).isoformat()))
        self.assertEqual(history.admit(dict(workflow_runs=rows,total_count=10),1,today)[:2],(False,9))
    def test_late_cross_day_and_queued(self):
        now=dt.datetime(2027,1,2,0,2,tzinfo=dt.timezone.utc)
        old=dict(row(1),run_started_at=(now-dt.timedelta(minutes=3)).isoformat())
        self.assertFalse(history.admit(dict(workflow_runs=[old],total_count=1),1,now)[0])
        late=dt.datetime(2027,1,1,23,55,tzinfo=dt.timezone.utc)
        current=dict(row(1),run_started_at=late.isoformat())
        self.assertFalse(history.admit(dict(workflow_runs=[current],total_count=1),1,late)[0])
        starts=dt.datetime(2027,1,1,21,17,tzinfo=dt.timezone.utc)
        rows=[dict(row(i),run_started_at=(starts-dt.timedelta(hours=3*(i-1))).isoformat()) for i in range(1,9)]
        rows.append(dict(row(10),run_started_at=None,created_at=(starts-dt.timedelta(days=1)).isoformat(),status="queued"))
        self.assertEqual(history.admit(dict(workflow_runs=rows,total_count=9),1,starts)[:2],(False,9))
    def test_incomplete_and_wrong_branch(self):
        with self.assertRaises(ValueError): history.admit(dict(workflow_runs=[row(1)],total_count=2),1,NOW)
        r=row(1);r["head_branch"]="pr"
        with self.assertRaises(ValueError): history.admit(dict(workflow_runs=[r],total_count=1),1,NOW)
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
        self.assertEqual(history.admit(dict(workflow_runs=rows,total_count=3),1,NOW)[2],[2])
        self.assertEqual(history.combine(["a"*64],["a"*64,"b"*64]),["a"*64,"b"*64])
        with self.assertRaises(ValueError): history.combine(["bad"],[])
if __name__=="__main__": unittest.main()
