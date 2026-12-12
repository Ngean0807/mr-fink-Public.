import unittest

from pipeline import quotes
from pipeline import securities
from pipeline.build import drop_guesses, live_book, report_unpriced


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
        b = live_book(books, q, figi, named, cache={}, cover=0.99)
        self.assertEqual(b["asOf"], q)
        self.assertEqual(b["t"], ["AAA", "BBB"])  # two classes of BBB merged; C falls past 99%
        self.assertEqual(b["p"], [100.0, 10.0])
        self.assertEqual(b["s"]["blackrock"], [10, 5])
        self.assertEqual(b["s"]["vanguard"], [20, 5])
        full = live_book(books, q, figi, named, cache={}, cover=1.0)
        self.assertEqual(full["t"], ["AAA", "BBB", "CC.B"])
        self.assertEqual(full["cover"], 1.0)

    def test_untickered_positions_do_not_count_toward_cover(self):
        q = "2026-09-30"
        books = {"blackrock": {q: {"X": [1, 500.0], "A": [10, 300.0], "B": [10, 200.0]}}}
        books["big3"] = books["blackrock"]
        cache = {"B": {"ticker": "BBB", "type": "Common Stock"}, "X": {"ticker": "XX", "type": "Corp"}}
        b = live_book(books, q, {}, {"A": {"ticker": "AAA"}}, cache=cache, cover=0.5)
        # X (no stock ticker) is skipped and does not count: A alone is 30%, so B is added too.
        self.assertEqual(b["t"], ["AAA", "BBB"])
        self.assertEqual(b["cover"], 0.5)

    def test_unknown_cusips_matched_by_name_and_checked_on_price(self):
        q = "2026-09-30"
        books = {"blackrock": {q: {"G1": [10, 1000.0, "TE CONNECTIVITY PLC", "ORD"], "G2": [10, 500.0, "OTHER PLC", "SHS"],
                                   "A": [10, 300.0, "A INC", "COM"], "A2": [5, 150.0, "A INC NEW", "COM"]}}}
        books["big3"] = books["blackrock"]
        names = {"TE CONNECTIVITY PLC": {"ticker": "TEL"}, "OTHER PLC": {"ticker": "OTH"}, "A INC NEW": {"ticker": "AAA"}}
        guessed = set()
        b = live_book(books, q, {}, {"A": {"ticker": "AAA"}}, cache={}, by_name=names.get, guessed=guessed)
        self.assertEqual(b["t"], ["TEL", "OTH", "AAA"])
        self.assertEqual(guessed, {"TEL", "OTH"})  # AAA also came from the named list: not a guess
        self.assertEqual(b["cover"], 1.0)
        # TEL's quarter-end close agrees with the 13F's $100; OTH's ($20 against $50) does not.
        bad = drop_guesses(b, guessed, {"TEL": 101.0, "OTH": 20.0, "AAA": 30.0}, total=1950.0)
        self.assertEqual(bad, ["OTH"])
        self.assertEqual(b["t"], ["TEL", "AAA"])
        self.assertEqual(b["s"]["blackrock"], [10, 15])
        self.assertAlmostEqual(b["cover"], round(1 - 500 / 1950, 4))

    def test_name_index_matches_exact_then_unique_prefix(self):
        old_t, old_sc = securities._TICKERS, securities.sec_company
        try:
            securities._TICKERS = {"TEL": {"title": "TE Connectivity plc", "cik": 1}, "RCL": {"title": "Royal Caribbean Cruises Ltd", "cik": 2},
                                   "WBD": {"title": "Warner Bros. Discovery, Inc.", "cik": 3}}
            securities.sec_company = lambda t: None
            self.assertEqual(securities.fallback_map("TE CONNECTIVITY PLC")["ticker"], "TEL")
            self.assertEqual(securities.fallback_map("WARNER BROS DISCOVERY INC")["ticker"], "WBD")
            self.assertEqual(securities.fallback_map("ROYAL CARIBBEAN GROUP")["ticker"], "RCL")
            securities._TICKERS = {**securities._TICKERS, "ACGL": {"title": "ARCH CAPITAL GROUP LTD.", "cik": 4},
                                   "CHKP": {"title": "CHECK POINT SOFTWARE TECHNOLOGIES LTD", "cik": 5},
                                   "CCEP": {"title": "Coca-Cola Europacific Partners plc", "cik": 6},
                                   "CWK": {"title": "Cushman & Wakefield plc", "cik": 7},
                                   "WTM": {"title": "WHITE MOUNTAINS INSURANCE GROUP LTD", "cik": 8}}
            self.assertEqual(securities.fallback_map("ARCH CAP GROUP LTD")["ticker"], "ACGL")  # abbreviation
            self.assertEqual(securities.fallback_map("CHECK POINT SOFTWARE TECH LT")["ticker"], "CHKP")  # cut-off suffix
            self.assertEqual(securities.fallback_map("COCA-COLA EUROPACIFIC PARTNE")["ticker"], "CCEP")  # cut mid-word
            self.assertEqual(securities.fallback_map("CUSHMAN AND WAKEFIELD LTD")["ticker"], "CWK")
            self.assertEqual(securities.fallback_map("WHITE MTNS INS GROUP LTD")["ticker"], "WTM")
            self.assertIsNone(securities.fallback_map("ISHARES TR"))
            self.assertIsNone(securities.fallback_map("NOBODY CORP"))
        finally:
            securities._TICKERS, securities.sec_company = old_t, old_sc

    def test_misses_are_reported_with_their_type(self):
        q = "2026-09-30"
        books = {"blackrock": {q: {"X": [1, 500.0, "X CORP", "NOTE"], "A": [10, 300.0, "A INC", "COM"],
                                   "Y": [2, 200.0, "Y HLDGS", "COM"]}}}
        books["big3"] = books["blackrock"]
        cache = {"X": {"ticker": "XX", "type": "Corp"}}
        misses = []
        live_book(books, q, {}, {"A": {"ticker": "AAA"}}, cache=cache, misses=misses)
        self.assertEqual(misses, [(500.0, "X", "X CORP", "NOTE", "Corp"), (200.0, "Y", "Y HLDGS", "COM", None)])
        lines = []
        report_unpriced(misses, 1000.0, log=lines.append)
        self.assertIn("2 positions, 70.00% of the 13F", lines[0])
        self.assertIn("Corp 50.00%, not found 20.00%", lines[0])
        self.assertIn("X CORP", lines[1])


class MapSmallTest(unittest.TestCase):
    def test_maps_largest_untickered_and_skips_recent_misses(self):
        import tempfile
        from datetime import date
        from pathlib import Path
        from unittest import mock
        from pipeline import build, edgar, securities
        q = "2026-09-30"
        b3 = {"A": [1, 900.0], "B": [1, 500.0], "C": [1, 300.0], "D": [1, 100.0]}
        books = {"big3": {q: b3}}
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(edgar, "CACHE_DIR", Path(tmp)):
            edgar.save_artifact("openfigi.json.gz", {"B": {"ticker": "BBB"}})
            edgar.save_artifact("openfigi_tried.json.gz", {"C": date.today().isoformat()})
            with mock.patch.object(securities, "map_cusips") as m:
                left = build.map_small_positions(books, q, {}, {"A": {"ticker": "AAA"}}, per_run=1, log=lambda *a: None)
            m.assert_called_once_with(["D"])  # A named, B mapped, C missed today
            self.assertEqual(left, 0)
            self.assertTrue((Path(tmp) / "save-now").exists())


if __name__ == "__main__":
    unittest.main()
