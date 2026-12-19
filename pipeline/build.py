"""Build web/data/dashboard.json from SEC EDGAR.

    python -m pipeline.build            # incremental (EDGAR archives are cached under .cache/)
"""
from __future__ import annotations

import json
import os
import time
from datetime import date, datetime, timezone
from pathlib import Path

import hashlib
import re

from . import analytics, askdata, audit, aum, backtest, config, daily, digest, edgar, emerging, etfs, exports, feed, fundamentals, gurus, insiders, israel, movers, news, nport, owners, periods, quotes, securities, signals, style, thirteenf, votes

OUT = Path(__file__).resolve().parent.parent / "web" / "data" / "dashboard.json"
STATUS = OUT.with_name("status.json")


def quarter_status(reported: dict[str, dict[str, str]], today: str) -> tuple[str, dict | None]:
    """(latest complete quarter, progress on the next one) for one manager complex.

    reported: {entity: {period: form}}. A quarter is complete once every entity that reported the
    quarter before has reported it too (13F-HR, or 13F-NT when affiliates report), once the filing
    deadline has passed, or once a later quarter has been reported. Until then the complex keeps
    showing its previous quarter: a partly filed quarter would read as a collapse in holdings.
    """
    periods_all = sorted({p for r in reported.values() for p in r})

    def complete(p: str) -> bool:
        prev = periods.quarter_ends(p, 2)[0]
        need = [e for e, r in reported.items() if prev in r]
        return (all(p in reported[e] for e in need) or today > periods.filing_deadline(p)
                or any(q > p for q in periods_all))

    latest = max(p for p in periods_all if complete(p))
    nxt = periods.next_quarter(latest)
    need = sorted(e for e, r in reported.items() if latest in r and r[latest] != "13F-NT")
    filed = [e for e in need if nxt in reported[e]]
    progress = {"period": nxt, "filed": filed, "pending": [e for e in need if e not in filed]} if filed else None
    return latest, progress


def manager_quarters(today: str | None = None) -> dict[str, tuple[str, dict | None]]:
    # Dry run of a 13F season (local testing only): MRFINK_DRYRUN_TODAY=2026-07-25 and
    # MRFINK_DRYRUN_HOLD=vanguard:3,statestreet:0 pretend those managers' newest quarter was
    # reported by only the first N entities so far.
    today = os.environ.get("MRFINK_DRYRUN_TODAY") or today or datetime.now(timezone.utc).date().isoformat()
    hold = dict(x.split(":") for x in os.environ.get("MRFINK_DRYRUN_HOLD", "").split(",") if ":" in x)
    out = {}
    for m in config.MANAGERS:
        reported = {}
        for cik in m["ciks"]:
            name, ps = thirteenf.reported_periods(cik)
            if ps:
                reported[name] = ps
        if m["id"] in hold:
            newest = max(p for r in reported.values() for p in r)
            for i, r in enumerate(sorted(reported, key=lambda e: -len(reported[e]))):
                if i >= int(hold[m["id"]]):
                    reported[r].pop(newest, None)
        out[m["id"]] = quarter_status(reported, today)
    return out


def rank_companies(book: dict, figi: dict) -> list[str]:
    ranked = sorted(book, key=lambda c: book[c][1], reverse=True)
    return [c for c in ranked if figi.get(c) and figi[c]["type"] in config.COMPANY_SECURITY_TYPES]


def combine(books: dict[str, dict], period_list: list[str]) -> dict:
    out = {}
    for p in period_list:
        merged: dict[str, list] = {}
        for book in books.values():
            for c, (s, v, n, cls) in book.get(p, {}).items():
                slot = merged.get(c)
                if slot is None:
                    merged[c] = [s, v, n, cls]
                else:
                    slot[0] += s
                    slot[1] += v
        out[p] = merged
    return out


def describe_security(c: str, info: dict, books: dict, row: list, period_list: list[str], quiet: bool = False) -> dict:
    """Identity, splits, CUSIP history and SEC profile for one security."""
    ticker = securities.display_ticker(info["ticker"])
    preds = analytics.find_predecessors(c, row[2], books, period_list)
    splits = analytics.detect_splits(c, analytics.stitch(c, preds, books, period_list), period_list)
    company = securities.sec_company(info["ticker"])
    meta = {
        "cusip": c,
        "ticker": ticker,
        "name": row[2].title() if not company else company["title"],
        "classTitle": row[3],
        "securityType": info["type"],
        "figi": info["figi"],
        "price": row[1] / row[0] if row[0] else None,
        "splits": splits,
        "predecessors": preds,
        "cik": company["cik"] if company else None,
    }
    if company:
        prof = securities.profile(company["cik"])
        meta.update(prof)
        meta["sector"] = securities.SECTOR_OVERRIDES.get(ticker, prof["sector"])
    if not quiet:
        print(f"  {ticker:<7} {meta['name'][:34]:<34} splits={[(s['period'], s['ratio']) for s in splits]} preds={[p['cusip'] for p in preds]}")
    return meta


def holders_of(c: str, meta: dict, books_with_big3: dict, views: dict, period_list: list[str]) -> dict:
    chain = [c] + [p["cusip"] for p in meta["predecessors"]]
    so = (meta.get("fundamentals") or {}).get("sharesOutstanding")
    holders = {}
    for vid, book in books_with_big3.items():
        series = analytics.position_series(chain, book, period_list, meta["splits"])
        if not any(x["s"] for x in series):
            continue
        holders[vid] = {
            "series": [[x["s"], x["v"]] for x in series],
            "rank": views[vid]["rank"].get(c),
            "ownership": series[-1]["s"] / so if so else None,
            **analytics.position_metrics(series),
        }
    return holders


def add_fundamentals(meta: dict, latest: str, version: str | None) -> None:
    if not meta.get("cik"):
        return
    meta["fundamentals"] = fundamentals.analyze(meta["cik"], meta["ticker"], meta["price"], latest, meta.get("sic", 0), version)
    pred_cik = securities.PREDECESSOR_REGISTRANTS.get(meta["cik"])
    if pred_cik and not (meta["fundamentals"] or {}).get("available"):
        # New holding-company registrant with no reporting history yet: use the predecessor's filings.
        meta["fundamentals"] = fundamentals.analyze(pred_cik, meta["ticker"], meta["price"], latest, meta.get("sic", 0), "pred")
        meta["fundamentalsCik"] = pred_cik
    f = meta.get("fundamentals") or {}
    if f.get("available") and (f.get("sharesAsOf") or "") < latest:
        # The SEC's company facts can lag the latest 10-Q by months (Citigroup in 2026): when its
        # share count predates the 13F quarter end, take the cover-page count straight from that
        # filing if it is newer and near the 13F date.
        cov = fundamentals.cover_shares(meta.get("fundamentalsCik") or meta["cik"])
        if cov and cov[0] > (f.get("sharesAsOf") or "") and 0 <= (date.fromisoformat(cov[0]) - date.fromisoformat(latest)).days <= 75:
            f["sharesOutstanding"], f["sharesAsOf"] = cov[1], cov[0]
            f["marketCap"] = meta["price"] * cov[1] if meta.get("price") else f.get("marketCap")


def early_view(cx: dict, period: str, prev: str, figi: dict, sec_meta: dict) -> dict:
    """One manager's newly completed quarter, before the other managers file: its top holdings
    with the change from its own previous quarter (same CUSIP, split-adjusted)."""
    book, before = cx[period]["book"], cx[prev]["book"]
    ranked = rank_companies(book, figi)
    prev_rank = {c: i + 1 for i, c in enumerate(rank_companies(before, figi))}
    rows = []
    for i, c in enumerate(ranked[: config.TOP_N]):
        now, old = book[c], before.get(c)
        ratio = movers.split_ratio(old, now) if old else 1.0
        old_shares = old[0] * ratio if old else 0
        meta = sec_meta.get(c)
        rows.append({
            "cusip": c, "rank": i + 1, "prevRank": prev_rank.get(c),
            "ticker": meta["ticker"] if meta else securities.display_ticker(figi[c]["ticker"]),
            "name": meta["name"] if meta else now[2].title(),
            "shares": now[0], "value": now[1], "prevShares": old_shares or None, "prevValue": old[1] if old else None,
            "dSharesPct": now[0] / old_shares - 1 if old_shares else None, "split": ratio if ratio != 1 else None,
        })
    return {
        "period": period, "label": periods.label(period), "total": cx[period]["total"], "positions": len(book),
        "filed": max(src["filed"] for src in cx[period]["sources"]), "sources": cx[period]["sources"], "rows": rows,
    }


def prune_legacy_cache() -> None:
    """Raw company-facts and N-PORT files from earlier versions; slim parsed copies replace them."""
    for pattern in ("data.sec.gov_api_xbrl_companyfacts_*", "www.sec.gov_Archives_edgar_data_*_primary_doc.xml"):
        for f in edgar.CACHE_DIR.glob(pattern):
            if pattern.endswith(".xml") and f.stat().st_size < 1_000_000:
                continue  # small primary docs (13F cover pages, 13G) stay cached
            f.unlink(missing_ok=True)


def peer_row(c: str, meta: dict) -> dict:
    """One line of a peer-group table: ownership by the Big Three and the company's own numbers."""
    holders = meta.get("holders") or {}
    h = holders.get("big3") or {}
    f = meta.get("fundamentals") or {}
    mids = ("blackrock", "vanguard", "statestreet")
    qoq = lambda x: {k: (x.get("qoq") or {}).get(k) for k in ("dSharesPct", "trade", "status")} if x.get("qoq") else None
    yoy = lambda x: {k: (x.get("yoy") or {}).get(k) for k in ("dSharesPct", "trade")} if x.get("yoy") else None
    return {"cusip": c, "ticker": meta["ticker"], "name": meta["name"], "ownership": h.get("ownership"),
            "byManager": {mid: (holders.get(mid) or {}).get("ownership") for mid in mids},
            "qoq": qoq(h), "yoy": yoy(h),
            # each manager's own changes, for the manager views
            "qoqBy": {mid: qoq(holders.get(mid) or {}) for mid in mids}, "yoyBy": {mid: yoy(holders.get(mid) or {}) for mid in mids},
            "value": (h.get("series") or [[None, None]])[-1][1], "sharesOutstanding": f.get("sharesOutstanding"),
            "revenueTTM": f.get("revenueTTM"), "netIncomeTTM": f.get("netIncomeTTM"), "epsTTM": f.get("epsTTM"), "roe": f.get("roe")}


def map_small_positions(books_with_big3: dict, latest: str, figi: dict, named: dict, per_run: int = 100,
                        retry_days: int = 7, log=print) -> int:
    """Map a few more of the Big Three's untickered CUSIPs to tickers each run, largest first, so the
    whole 13F can be priced live (the ownership index maps only positions of $50M or more). OpenFIGI
    allows 25 anonymous requests a minute, so at most `per_run` CUSIPs a run; a miss is retried after
    `retry_days`. Returns how many are left."""
    cache = edgar.load_artifact("openfigi.json.gz") or {}
    tried = edgar.load_artifact("openfigi_tried.json.gz") or {}
    today = date.today()
    b3 = books_with_big3["big3"][latest]
    todo = [c for c, _ in sorted(b3.items(), key=lambda kv: -kv[1][1])
            if c not in named and not (figi.get(c) or {}).get("ticker") and not (cache.get(c) or {}).get("ticker")
            and (c not in tried or (today - date.fromisoformat(tried[c])).days >= retry_days)]
    if not todo:
        return 0
    batch = todo[:per_run]
    securities.map_cusips(batch)
    tried.update({c: today.isoformat() for c in batch})
    edgar.save_artifact("openfigi_tried.json.gz", tried)
    (edgar.CACHE_DIR / "save-now").write_text("openfigi")  # keep the progress: the cache is otherwise saved hourly
    log(f"Mapped {len(batch)} more 13F CUSIPs; {len(todo) - len(batch)} left")
    return len(todo) - len(batch)


def live_book(books_with_big3: dict, latest: str, figi: dict, named: dict, cache: dict | None = None,
              cover: float = 1.0, cap: int = 10000, misses: list | None = None,
              by_name=None, guessed: set | None = None) -> dict:
    """The Big Three's latest 13F as share counts by ticker, largest positions first, until the positions
    with a ticker cover `cover` of the combined book (at most `cap` tickers), with each ticker's
    quarter-end price. The page values these at today's prices; whatever is left moves with the S&P 500.
    Tickers come from the named securities, this run's OpenFIGI map, then the OpenFIGI cache that the
    ownership index fills (stocks and ETFs only). Positions left without a ticker go to `misses`, when
    given, as (value, cusip, issuer, class, OpenFIGI type or None). With `by_name` (issuer -> mapping),
    a position OpenFIGI does not know (foreign-registered CINS codes, mostly) is matched by its issuer
    name; those tickers go to `guessed`, for drop_guesses to check against the quarter-end price."""
    if cache is None:
        cache = edgar.load_artifact("openfigi.json.gz") or {}
    b3 = books_with_big3["big3"][latest]
    total = sum(r[1] for r in b3.values()) or 1
    mids = [m for m in books_with_big3 if m != "big3"]

    def ticker(c: str, row: list) -> tuple[str | None, bool]:
        if named.get(c):
            return named[c]["ticker"], False
        f = figi.get(c) or cache.get(c) or {}
        if not f and by_name and len(row) > 2:
            g = by_name(row[2])
            if g and g.get("ticker"):
                return securities.display_ticker(g["ticker"]), True
        if not f.get("ticker") or (c not in figi and f.get("type") not in owners.STOCK_TYPES | {"ETP"}):
            return None, False
        return securities.display_ticker(f["ticker"]), False

    by_t: dict[str, list] = {}
    by_guess: set = set()
    sure: set = set()
    acc = 0.0
    for c, row in sorted(b3.items(), key=lambda kv: -kv[1][1]):
        if acc >= cover * total or len(by_t) >= cap:
            break
        t, guess = ticker(c, row)
        if not t or row[0] <= 0 or row[1] <= 0:
            if misses is not None and row[1] > 0:
                f = figi.get(c) or cache.get(c) or {}
                misses.append((row[1], c, row[2] if len(row) > 2 else "", row[3] if len(row) > 3 else "",
                               f.get("type") if f else None))
            continue
        (by_guess if guess else sure).add(t)
        acc += row[1]
        x = by_t.setdefault(t, [0, 0.0, {m: 0 for m in mids}])
        x[0] += row[0]
        x[1] += row[1]
        for m in mids:
            x[2][m] += (books_with_big3[m][latest].get(c) or [0, 0])[0]
    ts = list(by_t)
    if guessed is not None:
        guessed |= by_guess - sure  # a ticker that also came from OpenFIGI or the named list is not a guess
    return {"asOf": latest, "t": ts, "p": [round(by_t[t][1] / by_t[t][0], 4) for t in ts],
            "s": {m: [round(by_t[t][2][m]) for t in ts] for m in mids},
            "cover": round(acc / total, 4)}


def drop_guesses(book: dict, guessed: set, qe: dict, total: float, tol: float = 0.15) -> list[str]:
    """Drop the name-matched tickers whose quarter-end close is missing or more than `tol` away from
    the 13F's own price: a wrong match would value the shares at another company's price."""
    bad = [t for t in book["t"] if t in guessed and not (qe.get(t) and abs(book["p"][book["t"].index(t)] / qe[t] - 1) <= tol)]
    if not bad:
        return []
    keep = [i for i, t in enumerate(book["t"]) if t not in bad]
    lost = sum(book["p"][i] * sum(v[i] for v in book["s"].values()) for i in range(len(book["t"])) if i not in keep)
    book["t"] = [book["t"][i] for i in keep]
    book["p"] = [book["p"][i] for i in keep]
    book["s"] = {m: [v[i] for i in keep] for m, v in book["s"].items()}
    book["cover"] = round(book["cover"] - lost / total, 4) if total else book["cover"]
    return bad


def report_unpriced(misses: list, total: float, top: int = 20, log=print) -> None:
    """Log what the live book leaves out: the share by OpenFIGI type, then the largest positions."""
    if not misses or not total:
        return
    by_type: dict[str, float] = {}
    for v, _, _, _, typ in misses:
        by_type[typ or "not found"] = by_type.get(typ or "not found", 0) + v
    log(f"Not priced live: {len(misses):,} positions, {sum(m[0] for m in misses) / total:.2%} of the 13F. By type: "
        + ", ".join(f"{k} {v / total:.2%}" for k, v in sorted(by_type.items(), key=lambda kv: -kv[1])[:8]))
    for v, c, name, cls, typ in sorted(misses, reverse=True)[:top]:
        log(f"  {c}  {v / 1e9:8.2f}B  {v / total:.3%}  {name[:30]:30}  {cls[:14]:14}  {typ or 'not found'}")


def write_company_pages(lite: dict[str, dict], quotes_now: dict) -> None:
    """One file per Emerging company outside the main data: profile, price history, intraday."""
    folder = OUT.with_name("co")
    folder.mkdir(parents=True, exist_ok=True)
    tickers = sorted({m["ticker"] for m in lite.values()})
    hist = {}
    for t in tickers:
        try:
            hist[t] = quotes.history(t)
        except Exception as e:
            print(f"  price history unavailable for {t}: {e}")
    day = quotes.intraday_cached(tickers, budget=90)
    written = set()
    for meta in lite.values():
        t = meta["ticker"]
        slug = re.sub(r"[^a-z0-9]+", "-", t.lower())
        q = {**(day.get(t) or {}), **(quotes_now.get(t) or {})}  # the batch quote is the fresher price
        if day.get(t, {}).get("intraday"):
            q["intraday"] = day[t]["intraday"]
        if quotes.legal_name(hist.get(t)):
            meta = {**meta, "legal": quotes.legal_name(hist.get(t))}
        if quotes.recent_splits(hist.get(t)):
            q["splits"] = quotes.recent_splits(hist.get(t))
        (folder / f"{slug}.json").write_text(json.dumps({"security": meta, "history": {k: v for k, v in (hist.get(t) or {}).items() if k != "n"} or None, "quote": q or None}, separators=(",", ":")))
        written.add(f"{slug}.json")
    for f in folder.glob("*.json"):
        if f.name not in written:
            f.unlink()
    print(f"Company pages: {len(written)} files, {len(hist)} with price history, {sum(1 for v in day.values() if v.get('intraday'))} with intraday")


def main() -> None:
    t0 = time.time()
    prune_legacy_cache()
    quarters = manager_quarters()
    latest = min(q for q, _ in quarters.values())  # every view compares the same quarter
    for mid, (q, prog) in quarters.items():
        print(f"  {mid}: complete through {q}" + (f"; {periods.label(prog['period'])} filed by {len(prog['filed'])} of {len(prog['filed']) + len(prog['pending'])} entities" if prog else ""))
    count = 0
    while periods.quarter_ends(latest, count + 1)[0] >= config.HISTORY_START:
        count += 1
    period_list = periods.quarter_ends(latest, count)
    print(f"Periods: {period_list[0]} .. {latest} ({count} quarters)")

    complexes = {}
    for m in config.MANAGERS:
        print(f"Loading {m['name']} 13F filings")
        early = [quarters[m["id"]][0]] if quarters[m["id"]][0] > latest else []
        complexes[m["id"]] = thirteenf.build_complex(m, period_list + early)
    books = {mid: {p: q["book"] for p, q in qs.items()} for mid, qs in complexes.items()}
    books_with_big3 = {**books, "big3": combine(books, period_list)}
    prev = period_list[-2]
    # Managers that have completed a newer quarter than the others: shown early, on their own tab.
    early = {mid: q for mid, (q, _) in quarters.items() if q > latest and q in books[mid]}

    # Screen the largest positions (this quarter and last) through OpenFIGI to drop funds and ETFs.
    candidates = []
    for book in books_with_big3.values():
        for p in (latest, prev):
            b = book.get(p, {})
            candidates += sorted(b, key=lambda c: b[c][1], reverse=True)[: config.CANDIDATES]
    for mid, q in early.items():
        candidates += sorted(books[mid][q], key=lambda c: books[mid][q][c][1], reverse=True)[: config.CANDIDATES]
    for book in books_with_big3.values():  # the quarter's largest buys and sells, whole book
        candidates += movers.candidates(book[latest], book.get(prev, {}), k=50)
    peer_cusips = [c for g in config.PEERS.values() for c in g["cusips"]]
    candidates += peer_cusips
    print(f"Mapping {len(set(candidates))} CUSIPs via OpenFIGI")
    figi = securities.map_cusips(candidates)
    for c in sorted({c for c in candidates if not figi.get(c)}):
        row = books_with_big3["big3"][latest].get(c) or books_with_big3["big3"][prev].get(c)
        figi[c] = securities.fallback_map(row[2]) if row else None
        status = f"matched by SEC name -> {figi[c]['ticker']}" if figi[c] else "excluded (fund or unknown)"
        print(f"  OpenFIGI miss {c} {row[2] if row else ''} ${row[1]/1e9 if row else 0:,.1f}B: {status}")

    views = {}
    selected: set[str] = set()
    for vid, book in books_with_big3.items():
        now_rank = rank_companies(book[latest], figi)
        prev_rank = rank_companies(book.get(prev, {}), figi)
        top = now_rank[: config.TOP_N]
        views[vid] = {"top": top, "rank": {c: i + 1 for i, c in enumerate(now_rank)}, "prevRank": {c: i + 1 for i, c in enumerate(prev_rank)}}
        selected.update(top)

    print(f"[{time.time() - t0:,.0f}s] profile top")
    print(f"Profiling {len(selected)} securities (splits, CUSIP history, fundamentals)")
    sec_meta = {c: describe_security(c, figi[c], books, books_with_big3["big3"][latest][c], period_list) for c in sorted(selected)}

    print(f"[{time.time() - t0:,.0f}s] top profiled")
    # Small caps the Big Three are accumulating, outside their top holdings.
    # The screen reads every holding's SEC history (minutes); its inputs change with a new 13F or
    # the SEC's daily data, so it runs once a day or on a new filing and is reused in between.
    b3 = books_with_big3["big3"]
    screen_key = hashlib.sha1(json.dumps([period_list, sorted(selected), config.EMERGING, date.today().isoformat(),
                                          {p: [len(b3.get(p, {})), round(sum(r[1] for r in b3.get(p, {}).values()))] for p in period_list[-9:]}],
                                         sort_keys=True, default=str).encode()).hexdigest()[:16]
    memo = edgar.load_artifact(f"emerging_screen_{screen_key}.json.gz")
    if memo:
        emerging_rows, emerging_diag = memo
        print("Emerging screen: reused (no new 13F since it ran today)")
    else:
        emerging_rows, emerging_diag = emerging.screen(books, b3, period_list, exclude=selected)
        try:
            for old in (edgar.CACHE_DIR / "derived").glob("emerging_screen_*.json.gz"):
                old.unlink(missing_ok=True)
            edgar.save_artifact(f"emerging_screen_{screen_key}.json.gz", [emerging_rows, emerging_diag])
            (edgar.CACHE_DIR / "save-now").write_text(screen_key)  # the workflow keeps the cache now, not at the hour
        except Exception as e:
            print(f"  emerging screen not kept: {e}")
    for r in emerging_rows:
        c = r["cusip"]
        if not r["profiled"] and c not in sec_meta:
            continue
        if c not in sec_meta:
            sec_meta[c] = describe_security(c, r["figi"], books, books_with_big3["big3"][latest][c], period_list)
        sec_meta[c]["emerging"] = True
    print(f"[{time.time() - t0:,.0f}s] emerging screen")
    # The other Emerging names get the same company page, written to its own file (data/co/) and
    # loaded when opened, so the main data file stays small. They are not in the filing feed.
    lite: dict[str, dict] = {}
    for r in emerging_rows:
        c = r["cusip"]
        if c in sec_meta:
            continue
        try:
            lite[c] = describe_security(c, r["figi"], books, books_with_big3["big3"][latest][c], period_list, quiet=True)
            lite[c]["emerging"] = True
        except Exception as e:
            print(f"  company page skipped for {r['ticker']}: {e}")
    print(f"Emerging: {len(lite)} company pages outside the main data file")
    # Every company in a view's largest buys and sells, and every peer-group member, also gets a
    # page, so each ticker shown in Analytics opens one.
    u_now = books_with_big3["big3"][latest]
    moves_by_view = {"big3": movers.quarter_moves(books_with_big3["big3"], latest, prev, period_list, figi, n=25, universe_now=u_now)}
    pairs = {a["fromCusip"]: a["cusip"] for a in moves_by_view["big3"]["actions"] if a["kind"] == "merger"}
    for vid, book in books_with_big3.items():
        if vid != "big3":
            moves_by_view[vid] = movers.quarter_moves(book, latest, prev, period_list, figi, n=25, universe_now=u_now, mergers=pairs)
    extra = {r["cusip"] for mv in moves_by_view.values() for side in ("bought", "sold", "gone", "actions") for r in mv[side]} | set(peer_cusips)
    added = 0
    for c in sorted(extra):
        if c in sec_meta or c in lite or not figi.get(c):
            continue
        row = books_with_big3["big3"][latest].get(c) or books_with_big3["big3"][prev].get(c)
        if not row:
            continue
        try:
            lite[c] = describe_security(c, figi[c], books, row, period_list, quiet=True)
            added += 1
        except Exception as e:
            print(f"  company page skipped for {figi[c].get('ticker')}: {e}")
    print(f"Movers and peers: {added} more company pages")

    print(f"[{time.time() - t0:,.0f}s] emerging pages described")
    feed_events, stakes_13g, latest_report = feed.build_feed(sec_meta, config.SUBMISSIONS_TTL_HOURS)
    # Fund-level positions (N-PORT) for every tracked security, and the funds' filings in the feed.
    chains = {c: [c] + [p["cusip"] for p in m["predecessors"]] for c, m in {**sec_meta, **lite}.items()}
    print(f"[{time.time() - t0:,.0f}s] feed")
    fund_positions, nport_events = nport.build(chains, ttl_hours=6)
    for c, m in {**sec_meta, **lite}.items():
        m["funds"] = sorted(fund_positions.get(c, []), key=lambda f: -f["value"])
    feed_events = sorted(feed_events + nport_events, key=lambda e: e["accepted"], reverse=True)
    for c, meta in sec_meta.items():
        meta["stakes13g"] = sorted(stakes_13g.get(c, []), key=lambda g: g["accepted"], reverse=True)
        add_fundamentals(meta, latest, latest_report.get(meta.get("cik")))

    # Every selected security gets each manager's full history, so the detail view can compare
    # all three houses even where a name is outside one manager's top 30.
    for c, meta in sec_meta.items():
        meta["holders"] = holders_of(c, meta, books_with_big3, views, period_list)
    print(f"[{time.time() - t0:,.0f}s] fundamentals + holders (top)")
    for c, meta in lite.items():
        if meta.get("cik"):
            report, stakes, filings = feed.company_filings(meta["cik"], meta["ticker"], ttl_hours=6)
            meta["stakes13g"] = stakes
            meta["filings"] = filings
            add_fundamentals(meta, latest, report)
        else:
            meta["stakes13g"], meta["filings"] = [], []
        meta["holders"] = holders_of(c, meta, books_with_big3, views, period_list)

    print(f"[{time.time() - t0:,.0f}s] emerging pages filings/fundamentals")

    # Insider trades (Form 4) for every company with a page. New filings are downloaded within a
    # per-run budget; a first run fills in over several refreshes.
    for meta in list(sec_meta.values()) + list(lite.values()):
        if meta.get("cik"):
            meta["insiders"] = insiders.company(meta["cik"], ttl_hours=6, budget=800)
    insiders.prune()
    insiders.save()
    for r in emerging_rows:
        ins = (sec_meta.get(r["cusip"]) or lite.get(r["cusip"]) or {}).get("insiders")
        r["insiders"] = {"bought": ins["bought"], "sold": ins["sold"], "buyers": ins["buyers"]} if ins else None
    print(f"[{time.time() - t0:,.0f}s] insiders: {insiders._fetched} Form 4 filings downloaded this run")
    out_views = {}
    names = {m["id"]: m["name"] for m in config.MANAGERS}
    names["big3"] = "Big Three"
    for vid, v in views.items():
        book = books_with_big3[vid]
        rows = []
        for c in v["top"]:
            meta = sec_meta[c]
            chain = [c] + [p["cusip"] for p in meta["predecessors"]]
            series = analytics.position_series(chain, book, period_list, meta["splits"])
            m = analytics.position_metrics(series)
            fund = meta.get("fundamentals") or {}
            so = fund.get("sharesOutstanding")
            row = {
                "cusip": c,
                "rank": v["rank"][c],
                "prevRank": v["prevRank"].get(c),
                "shares": series[-1]["s"],
                "value": series[-1]["v"],
                "ownership": series[-1]["s"] / so if so else None,
                **m,
            }
            if vid == "big3":
                row["byManager"] = {mid: {"shares": books[mid][latest].get(c, [0, 0])[0], "value": books[mid][latest].get(c, [0, 0])[1]} for mid in books}
            rows.append(row)
        if vid == "big3":
            totals = [sum(complexes[mid][p]["total"] for mid in complexes if p in complexes[mid]) for p in period_list]
            sources = [s for mid in complexes for s in complexes[mid][latest]["sources"]]
            prev_sources = [s for mid in complexes for s in complexes[mid][prev]["sources"]]
        else:
            totals = [complexes[vid][p]["total"] if p in complexes[vid] else None for p in period_list]
            sources = complexes[vid][latest]["sources"]
            prev_sources = complexes[vid][prev]["sources"]
        out_views[vid] = {
            "id": vid,
            "name": names[vid],
            "totals": totals,
            "positions": len(book[latest]),
            "rows": rows,
            "sources": sources,
            "prevSources": prev_sources,
        }
        if vid in early:
            out_views[vid]["early"] = early_view(complexes[vid], early[vid], latest, figi, sec_meta)
        moves = moves_by_view[vid]
        for side in (moves["bought"], moves["sold"], moves["gone"], moves["actions"]):
            for r in side:
                meta = sec_meta.get(r["cusip"]) or lite.get(r["cusip"])
                r["ticker"] = meta["ticker"] if meta else securities.display_ticker(r["ticker"])
                if meta:
                    r["name"] = meta["name"]
                src = r.get("fromCusip") and (sec_meta.get(r["fromCusip"]) or lite.get(r["fromCusip"]))
                if src:  # the company the shares came from, named as on its own page
                    r["fromName"], r["fromTicker"] = src["name"], src["ticker"]
                elif r.get("fromCusip") and figi.get(r["fromCusip"]):
                    r["fromTicker"] = securities.display_ticker(figi[r["fromCusip"]]["ticker"])
        out_views[vid]["moves"] = moves
        # Passive or active: each change against the quarter's flow baseline (pipeline/style.py)
        base = style.baseline(book[latest], book.get(prev, {}))
        out_views[vid]["flowBase"] = base
        for r in rows:
            q = r.get("qoq") or {}
            r["style"] = style.classify(q.get("status"), q.get("dSharesPct"), base)
        for side in (moves["bought"], moves["sold"], moves["gone"]):
            for r in side:
                r["style"] = style.classify(r.get("status"), r.get("dSharesPct"), base)


    try:  # every Big Three position of $50M or more, by ticker (portfolio X-ray, Israel page, Ask)
        owners.build(books, latest, prev, figi)
    except Exception as e:
        print(f"Ownership index skipped: {e}")
    # After the ownership index, which fills the OpenFIGI cache this draws tickers from.
    try:
        map_small_positions(books_with_big3, latest, figi, {**lite, **sec_meta})
    except Exception as e:
        print(f"Small-position mapping skipped: {e}")
    misses: list = []
    guessed: set = set()
    b3_total = sum(r[1] for r in books_with_big3["big3"][latest].values())
    book13f = live_book(books_with_big3, latest, figi, {**lite, **sec_meta}, misses=misses,
                        by_name=securities.fallback_map, guessed=guessed)
    print(f"Repricing list: {len(book13f['t'])} tickers, {book13f['cover']:.1%} of the Big Three's 13F")
    report_unpriced(misses, b3_total)
    warnings = audit.check(out_views, latest, period_list)
    # The fingerprint changes whenever any filing behind the page changes; the browser polls
    # status.json and reloads the data only when it differs.
    accessions = sorted({s["accession"] for v in out_views.values() for s in v["sources"] + (v.get("early") or {}).get("sources", [])}
                        | {e["accession"] for e in feed_events})
    fingerprint = hashlib.sha1("|".join(accessions).encode()).hexdigest()[:16]
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    # News: the press release behind each 8-K (feed and company pages), Finnhub headlines.
    try:
        news.write(feed_events + [e for m in lite.values() for e in (m.get("filings") or [])],
                   {m["ticker"]: m["name"] for m in sec_meta.values()})
    except Exception as e:
        print(f"News skipped: {e}")
    print(f"[{time.time() - t0:,.0f}s] news")
    try:  # each manager's total AUM as it reports it (the 13F covers US-listed stocks only)
        aum_now = aum.build()
    except Exception as e:
        print(f"AUM skipped: {e}")
        aum_now = {}
    data = {
        "meta": {
            "aum": aum_now,
            # Each manager's 13F, largest positions first, as shares by ticker with the quarter-end
            # price: the page values them at today's prices (13F and AUM at today's prices).
            "book13f": book13f,
            "app": "Trintel",
            "generatedAt": now,
            "fingerprint": fingerprint,
            "latest": latest,
            "latestLabel": periods.label(latest),
            "periods": period_list,
            "periodLabels": [periods.label(p) for p in period_list],
            "managers": [{"id": m["id"], "name": m["name"], "ciks": m["ciks"]} for m in config.MANAGERS],
            # 13F season: each manager's latest complete quarter and progress on the next one.
            "quarters": {mid: {"complete": q, "progress": prog} for mid, (q, prog) in quarters.items()},
            "warnings": warnings,
            "topN": config.TOP_N,
            # Company pages kept in their own files (data/co/), by ticker: Emerging, movers, peers.
            "coPages": sorted({m["ticker"] for m in lite.values()}),
            "coNames": {m["ticker"]: m["name"] for m in lite.values()},
            "peers": {gid: {"name": g["name"], "rows": [peer_row(c, sec_meta.get(c) or lite.get(c)) for c in g["cusips"] if (sec_meta.get(c) or lite.get(c))]}
                      for gid, g in config.PEERS.items()},
        },
        "views": out_views,
        "securities": sec_meta,
        "feed": feed_events,
        "emerging": {
            "asOf": latest,
            "params": config.EMERGING,
            "diagnostics": emerging_diag,
            "rows": [{k: v for k, v in r.items() if k != "figi"} for r in emerging_rows],
        },
    }
    # Market prices: a delayed quote, five sessions intraday and ten years of daily closes.
    print(f"[{time.time() - t0:,.0f}s] views")
    tickers = sorted({m["ticker"] for m in sec_meta.values()} | {"SPY"})  # SPY: the chart's S&P 500 comparison
    quote_data, price_history = quotes.build(tickers)
    # Full legal names from the price source ("Amazon.com, Inc."); the page shows them over SEC titles.
    for m in sec_meta.values():
        if quotes.legal_name(price_history.get(m["ticker"])):
            m["legal"] = quotes.legal_name(price_history.get(m["ticker"]))
    # Emerging names without a full company page still need a price on first paint.
    light = sorted(({r["ticker"] for r in emerging_rows} | {m["ticker"] for m in lite.values()} | set(book13f["t"]) | {"IWM"}) - set(quote_data["quotes"]))
    quote_data["quotes"].update(quotes.batch_quotes(light))
    # Each repriced ticker's close on the quarter end, split-adjusted like today's price, so the move
    # since then holds across splits for every ticker (the 13F price itself is from before any split).
    qe = quotes.closes_on_date(book13f["t"], latest)
    bad = drop_guesses(book13f, guessed, qe, b3_total)
    print(f"Matched by SEC name: {len(guessed) - len(bad)} kept, {len(bad)} dropped (price off){': ' + ', '.join(bad[:15]) if bad else ''}; "
          f"live book now {len(book13f['t'])} tickers, {book13f['cover']:.1%}")
    book13f["a"] = [qe.get(t) for t in book13f["t"]]
    # The S&P 500 (SPY) on the 13F quarter end and on each AUM report date: the page takes the AUM's
    # stocks back to its report date with it. Whatever the page cannot price moves with the
    # Russell 2000 (IWM): after every listed stock is priced, what is left is mostly small and odd lots.
    spy = price_history.get("SPY")
    bench_dates = {latest} | {a["asOf"] for a in aum_now.values() if a.get("asOf")}
    data["meta"]["bench"] = {"t": "SPY", "c": {d: quotes.close_on(spy, d) for d in sorted(bench_dates) if quotes.close_on(spy, d)}}
    try:
        iwm = quotes.close_on(quotes.history("IWM"), latest)
        if iwm:
            data["meta"]["bench"]["tail"] = {"t": "IWM", "c": {latest: iwm}}
    except Exception as e:
        print(f"Russell 2000 close unavailable: {e}")
    # The page ships without intraday series (they are in quotes.json, loaded for 1D/5D charts).
    data["quotes"] = {**quote_data, "quotes": {t: {k: v for k, v in q.items() if k != "intraday"} for t, q in quote_data["quotes"].items()}}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, separators=(",", ":")))
    OUT.with_name("quotes.json").write_text(json.dumps(quote_data, separators=(",", ":")))
    OUT.with_name("history.json").write_text(json.dumps(quotes.strip_names(price_history), separators=(",", ":")))
    print(f"[{time.time() - t0:,.0f}s] quotes")
    write_company_pages(lite, data["quotes"]["quotes"])
    print(f"[{time.time() - t0:,.0f}s] company pages written")
    # Notifications go out from the Trintel push server (worker/), which reads this data; the
    # pipeline itself sends nothing. New audit warnings reach it through status.json.
    try:  # the Big Three's ETFs (prices every run; N-PORT summaries cached per filing)
        etfs.write()
    except Exception as e:
        print(f"ETFs skipped: {e}")
    try:  # famous investors and activists (their own 13F filings and 13D stakes)
        gurus.build()
    except Exception as e:
        print(f"Famous investors skipped: {e}")
    try:  # Israeli companies listed in the US (after the ownership index and the famous investors)
        israel.build()
    except Exception as e:
        print(f"Israel page skipped: {e}")
    try:  # State Street's SPDR funds day by day (their daily holdings files; checked once an hour)
        daily.write({t: q.get("price") for t, q in data["quotes"]["quotes"].items() if isinstance(q, dict)})
    except Exception as e:
        print(f"Daily SPDR trades skipped: {e}")
    try:  # signals and their track record since each was issued (after the famous investors)
        signals.build(data)
    except Exception as e:
        print(f"Signals skipped: {e}")
    try:  # the weekly digest (after the signals; the push server sends it on Friday evening)
        digest.build(data)
    except Exception as e:
        print(f"Weekly digest skipped: {e}")
    try:  # proxy votes from Form N-PX (read once a year; per-company files every run)
        votes.build()
    except Exception as e:
        print(f"Proxy votes skipped: {e}")
    try:  # small files for the Ask tools on the push server
        askdata.write(data)
    except Exception as e:
        print(f"Ask data skipped: {e}")
    try:  # CSV copies for spreadsheets (last: they read the JSON files written above)
        exports.write(data)
    except Exception as e:
        print(f"CSV exports skipped: {e}")
    # The Emerging backtest is re-run once per new quarter (it reads every 13F since 2017).
    try:
        bt = json.loads(backtest.OUT.read_text()) if backtest.OUT.exists() else {}
        if bt.get("latest", "") < latest:
            backtest.main()
    except Exception as e:
        print(f"Backtest skipped: {e}")
    STATUS.write_text(json.dumps({"warnings": len(warnings), "checkedAt": now, "fingerprint": fingerprint, "latest": latest, "latestFiling": feed_events[0]["accepted"] if feed_events else None, "quotesAsOf": quote_data["asOf"], "commit": os.environ.get("GITHUB_SHA", "")[:12]}))
    print(f"Wrote {OUT} ({OUT.stat().st_size/1024:,.0f} KB) in {time.time()-t0:,.0f}s")


if __name__ == "__main__":
    main()
