import unittest

from pipeline import quotes
from pipeline.build import live_book


class CloseOnTest(unittest.TestCase):
    def test_last_close_on_or_before(self):
        # Days since epoch 20000, 20001, 20004 (a weekend gap); closes in cents.
        h = {"d0": 20000, "dd": [1, 3], "c": [10000, 10100, 10500]}
        iso = lambda d: __import__("datetime").date.fromordinal(__import__("datetime").date(1970, 1, 1).toordinal() + d).isoformat()
        self.assertEqual(quotes.close_on(h, iso(20001)), 101.0)
        self.assertEqual(quotes.close_on(h, iso(20003)), 101.0)  # weekend: the Friday close
        self.assertEqual(quotes.close_on(h, iso(20010)), 105.0)
        self.assertIsNone(quotes.close_on(h, iso(19999)))
        self.assertIsNone(quotes.close_on(None, iso(20001)))


class LiveBookTest(unittest.TestCase):
    def test_shares_by_ticker_until_covered(self):
        q = "2026-09-30"
        books = {
            "blackrock": {q: {"A": [10, 1000.0], "B": [5, 50.0], "C": [1, 1.0]}},
            "vanguard": {q: {"A": [20, 2000.0], "B2": [5, 50.0]}},
        }
        books["big3"] = {q: {"A": [30, 3000.0], "B": [5, 50.0], "B2": [5, 50.0], "C": [1, 1.0]}}
        named = {"A": {"ticker": "AAA"}, "B": {"ticker": "BBB"}}
        figi = {"B2": {"ticker": "BBB"}, "C": {"ticker": "CC/B"}}
        b = live_book(books, q, figi, named, cover=0.99)
        self.assertEqual(b["asOf"], q)
        self.assertEqual(b["t"], ["AAA", "BBB"])  # two classes of BBB merged; C falls past 99%
        self.assertEqual(b["p"], [100.0, 10.0])
        self.assertEqual(b["s"]["blackrock"], [10, 5])
        self.assertEqual(b["s"]["vanguard"], [20, 5])
        full = live_book(books, q, figi, named, cover=1.0)
        self.assertEqual(full["t"], ["AAA", "BBB", "CC.B"])


if __name__ == "__main__":
    unittest.main()
