import unittest
from datetime import datetime, timezone

from pipeline.deploy_gate import should_deploy

NEW = {"fingerprint": "a", "latest": "2026-09-30", "warnings": 0, "checkedAt": "2026-12-18T17:00:00+00:00"}
OPEN = datetime(2026, 12, 18, 17, 0, tzinfo=timezone.utc)     # Friday 12:00 in New York
CLOSED = datetime(2026, 12, 19, 17, 0, tzinfo=timezone.utc)   # Saturday


def live(age_min, now, **kw):
    t = now.timestamp() - age_min * 60
    return {**NEW, "checkedAt": datetime.fromtimestamp(t, timezone.utc).isoformat(), **kw}


class DeployGateTest(unittest.TestCase):
    def test_new_code_and_new_filings_always_deploy(self):
        self.assertTrue(should_deploy(NEW, live(1, OPEN), "push", OPEN))
        self.assertTrue(should_deploy(NEW, live(1, OPEN, fingerprint="b"), "schedule", OPEN))
        self.assertTrue(should_deploy(NEW, {}, "schedule", OPEN))

    def test_market_open_every_ten_minutes(self):
        self.assertFalse(should_deploy(NEW, live(5, OPEN), "schedule", OPEN))
        self.assertTrue(should_deploy(NEW, live(11, OPEN), "schedule", OPEN))

    def test_market_closed_every_half_hour(self):
        self.assertFalse(should_deploy(NEW, live(20, CLOSED), "schedule", CLOSED))
        self.assertTrue(should_deploy(NEW, live(31, CLOSED), "schedule", CLOSED))


if __name__ == "__main__":
    unittest.main()
