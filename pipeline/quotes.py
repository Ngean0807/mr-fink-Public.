"""Market prices for the tracked tickers.

Server side (this module, every pipeline run): Yahoo Finance chart data for a delayed quote,
the last five sessions intraday and ten years of daily closes. The browser then upgrades to
real-time trades over the Finnhub websocket when a key is configured (see web/app.js).
"""
from __future__ import annotations

import json
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

from . import edgar

WORKERS = 6  # parallel requests to Yahoo
CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{sym}?interval={interval}&range={range}&includePrePost=false"
HEADERS = {"User-Agent": "Mozilla/5.0 (Trintel dashboard)"}


def yahoo_symbol(ticker: str) -> str:
    return ticker.replace(".", "-")


def _get(url: str) -> dict:
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read())
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(url)


def _series(res: dict) -> list[tuple[int, float]]:
    ts = res.get("timestamp") or []
    closes = (res.get("indicators", {}).get("quote") or [{}])[0].get("close") or []
    return [(t, round(c, 4)) for t, c in zip(ts, closes) if c is not None]


def intraday(ticker: str) -> dict:
    res = _get(CHART.format(sym=yahoo_symbol(ticker), interval="5m", range="5d"))["chart"]["result"][0]
    m = res["meta"]
    pts = _series(res)
    regular = (m.get("currentTradingPeriod") or {}).get("regular") or {}
    # Average daily dollar volume over the five sessions, for the liquidity check.
    q = (res.get("indicators", {}).get("quote") or [{}])[0]
    dollars = sum((v or 0) * (c or 0) for v, c in zip(q.get("volume") or [], q.get("close") or []))
    sessions = len({t // 86400 for t in res.get("timestamp") or []}) or 1
    return {
        "price": m.get("regularMarketPrice"),
        "prevClose": m.get("previousClose") or m.get("chartPreviousClose"),
        "time": m.get("regularMarketTime"),
        "dayHigh": m.get("regularMarketDayHigh"),
        "dayLow": m.get("regularMarketDayLow"),
        "volume": m.get("regularMarketVolume"),
        "high52": m.get("fiftyTwoWeekHigh"),
        "low52": m.get("fiftyTwoWeekLow"),
        "exchange": m.get("fullExchangeName"),
        "session": {"start": regular.get("start"), "end": regular.get("end")},
        "intraday": [[t, round(p, 2)] for t, p in pts],
        "avgDollarVolume": round(dollars / sessions),
    }


def splits_of(res: dict) -> list[list]:
    """Split events from a chart response as [[unix time, new shares per old share], ...], oldest first."""
    ev = (res.get("events") or {}).get("splits") or {}
    out = []
    for e in ev.values():
        num, den = e.get("numerator"), e.get("denominator")
        if e.get("date") and num and den:
            out.append([int(e["date"]), round(num / den, 6)])
    return sorted(out)


def recent_splits(h: dict | None, years: float = 2) -> list[list]:
    """The splits of the last few years from a history() result. They ride with the quote: share counts
    from a filing made before a split must be scaled before they are multiplied by a price quoted after it."""
    return [s for s in (h or {}).get("sp") or [] if s[0] > time.time() - years * 365 * 86400]


def history(ticker: str) -> dict:
    """Daily closes for ten years (split-adjusted by the source) and the split events, cached for the day."""
    url = CHART.format(sym=yahoo_symbol(ticker), interval="1d", range="10y") + "&events=split"
    path = edgar.CACHE_DIR / "prices" / f"{yahoo_symbol(ticker)}.json"
    if path.exists() and time.time() - path.stat().st_mtime < 6 * 3600:
        cached = json.loads(path.read_text())
        if "sp" in cached:  # copies from before split events were kept are fetched again
            return cached
    res = _get(url)["chart"]["result"][0]
    pts = _series(res)
    # Compact form: first trading day (days since epoch), then day gaps and closes in cents.
    days = [t // 86400 for t, _ in pts]
    out = {"d0": days[0] if days else 0, "dd": [b - a for a, b in zip(days, days[1:])], "c": [round(c * 100) for _, c in pts],
           "sp": splits_of(res)}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out))
    return out


def close_on(hist: dict | None, iso: str | None) -> float | None:
    """The last daily close on or before a date (ISO), from a history() series; None if there is none."""
    if not hist or not hist.get("c") or not iso:
        return None
    target = date.fromisoformat(iso[:10]).toordinal() - date(1970, 1, 1).toordinal()
    day, best = hist["d0"], None
    for gap, c in zip([0] + hist["dd"], hist["c"]):
        day += gap
        if day > target:
            break
        best = c / 100
    return best


def market_open(now: datetime | None = None) -> bool:
    ny = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo("America/New_York"))
    minutes = ny.hour * 60 + ny.minute
    return ny.weekday() < 5 and 9 * 60 + 30 <= minutes < 16 * 60 + 15


def intraday_cached(tickers: list[str], budget: int, max_age: float = 1800, log=print) -> dict:
    """Five-day intraday series for many tickers without fetching them all every run: cached
    copies older than `max_age` seconds are refreshed, at most `budget` per run, oldest first."""
    folder = edgar.CACHE_DIR / "prices"
    folder.mkdir(parents=True, exist_ok=True)
    path = {t: folder / f"{yahoo_symbol(t)}_5d.json" for t in tickers}
    age = {t: time.time() - path[t].stat().st_mtime if path[t].exists() else float("inf") for t in tickers}
    if not market_open():
        max_age = max(max_age, 6 * 3600)  # nothing trades: a closing copy stays current
    missing = [t for t in tickers if age[t] == float("inf")]
    stale = missing + sorted((t for t in tickers if max_age < age[t] < float("inf")), key=lambda t: -age[t])[:budget]
    def refresh(t):
        try:
            path[t].write_text(json.dumps(intraday(t)))
        except Exception as e:
            log(f"  intraday unavailable for {t}: {e}")
    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(refresh, stale))
    out = {}
    for t in tickers:
        try:
            out[t] = json.loads(path[t].read_text())
        except Exception:
            pass
    log(f"Intraday (cached): refreshed {len(stale)}, {len(out)}/{len(tickers)} available")
    return out


SPARK = "https://query1.finance.yahoo.com/v8/finance/spark?symbols={syms}&range=1d&interval=1d"


def batch_quotes(tickers: list[str], log=print) -> dict:
    """Last price and previous close for many tickers, 20 per request (no intraday or history)."""
    out = {}

    def chunk_quotes(chunk):
        try:
            data = _get(SPARK.format(syms=",".join(yahoo_symbol(t) for t in chunk)))
        except Exception as e:
            log(f"  batch quotes failed for {chunk[0]}..: {e}")
            return
        by_symbol = {yahoo_symbol(t): t for t in chunk}
        for sym, q in data.items():
            closes = [c for c in q.get("close") or [] if c is not None]
            if sym in by_symbol and closes:
                out[by_symbol[sym]] = {
                    "price": round(closes[-1], 4),
                    "prevClose": q.get("chartPreviousClose") or q.get("previousClose"),
                    "time": (q.get("timestamp") or [None])[-1],
                }
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(chunk_quotes, [tickers[i : i + 20] for i in range(0, len(tickers), 20)]))
    log(f"Batch quotes: {len(out)}/{len(tickers)} tickers")
    return out


def build(tickers: list[str], log=print) -> tuple[dict, dict]:
    quotes, hist = {}, {}

    def one(t):
        try:
            q, h = intraday(t), history(t)
            if recent_splits(h):
                q["splits"] = recent_splits(h)
            quotes[t], hist[t] = q, h
        except Exception as e:  # keep going; the page falls back to the 13F price
            log(f"  price data unavailable for {t}: {e}")
    with ThreadPoolExecutor(WORKERS) as pool:  # a few at a time: the whole set in seconds, not minutes
        list(pool.map(one, tickers))
    log(f"Quotes: {len(quotes)}/{len(tickers)} tickers")
    return {"asOf": datetime.now(timezone.utc).isoformat(timespec="seconds"), "source": "Yahoo Finance", "quotes": quotes}, hist
