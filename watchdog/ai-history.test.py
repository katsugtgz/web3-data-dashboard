import datetime as dt
import importlib.util
import pathlib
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
    def test_incomplete_and_wrong_branch(self):
        with self.assertRaises(ValueError): history.admit(dict(workflow_runs=[row(1)],total_count=2),1,NOW)
        r=row(1);r["head_branch"]="pr"
        with self.assertRaises(ValueError): history.admit(dict(workflow_runs=[r],total_count=1),1,NOW)
    def test_previous_and_dedup(self):
        rows=[row(1),row(2,1),row(3,2)]
        rows[2]["run_attempt"]=2
        self.assertEqual(history.admit(dict(workflow_runs=rows,total_count=3),1,NOW)[2],[2])
        self.assertEqual(history.combine(["a"*64],["a"*64,"b"*64]),["a"*64,"b"*64])
        with self.assertRaises(ValueError): history.combine(["bad"],[])
if __name__=="__main__": unittest.main()
