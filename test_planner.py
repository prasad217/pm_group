import unittest
from planner import plan

class PlannerTests(unittest.TestCase):
    def row(self, **kw):
        return {"Group Name":"DEMO","User Type":"Employee","Static or Dynamic":"Dynamic","Locked":"No","People Pool":"Username","Members":"TEST1; TEST2; TEST1","Exclude":"", **kw}
    def test_mapping(self):
        r=plan([self.row()])[0]
        self.assertEqual(r["category"],"User")
        self.assertEqual(r["memberQueries"],["TEST1","TEST2"])
        self.assertEqual(r["status"],"NEEDS_RESOLUTION")
    def test_duplicate(self):
        self.assertTrue(all(x["status"]=="INVALID" for x in plan([self.row(),self.row()])))
    def test_static(self):
        self.assertEqual(plan([self.row(**{"Static or Dynamic":"Static"})])[0]["status"],"INVALID")
    def test_empty(self):
        self.assertEqual(plan([self.row(Members="")])[0]["status"],"INVALID")
    def test_exclusion(self):
        self.assertEqual(plan([self.row(Exclude="TEST3")])[0]["status"],"INVALID")

if __name__ == "__main__":
    unittest.main()
