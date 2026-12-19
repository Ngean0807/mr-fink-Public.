/* Trintel: Big Three 13F holdings. Plain browser JS, no dependencies. */
(function () {
  "use strict";

  const VIEWS = ["big3", "blackrock", "vanguard", "statestreet"];
  const MGRS = ["blackrock", "vanguard", "statestreet"];
  const MGR_VAR = { blackrock: "--blk", vanguard: "--vg", statestreet: "--ss" };
  const MGR_NAME = { big3: "Big Three", blackrock: "BlackRock", vanguard: "Vanguard", statestreet: "State Street" };
  const RANGES = [["1Y", 4], ["3Y", 12], ["5Y", 20], ["Max", Infinity]];
  const SECTOR_COLOR = {
    "Information Technology": "#1a73e8", "Communication Services": "#9334e6", "Consumer Discretionary": "#b45309",
    "Consumer Staples": "#188038", "Health Care": "#c5156f", "Financials": "#12737d", "Industrials": "#5f6368",
    "Energy": "#b31412", "Materials": "#795548", "Utilities": "#4e6e1e", "Real Estate": "#3949ab",
  };
  const POLL_MS = 60_000;
  // A bundled copy carries its data inline and never polls; the hosted site fetches and polls.
  const HOSTED = !window.MRFINK_DATA && location.protocol.startsWith("http");

  let D = null;
  let status = null;
  const state = {
    cmp: (() => { try { return localStorage.getItem("mrfink.cmp") === "1"; } catch (e) { return false; } })(),
    // Tables: "simple" (five columns, the executive view) or "full" (every column), one switch for the whole site.
    density: (() => { try { return localStorage.getItem("mrfink.density") === "full" ? "full" : "simple"; } catch (e) { return "simple"; } })(),
    homeAll: false,
    view: "big3", page: "home", slug: null, range: "5Y", pxRange: "1D", homeMode: "combined", coMode: "price", coTab: "overview",
    tab: "overview", sort: { key: "rank", dir: 1 }, filter: "", feedTab: "all", feedMore: false, movers: "bought",
    em: { pmin: 2, pmax: 30, mcapMin: 0, mcap: 3e9, pattern: "all", hideDeals: true, hideThin: true, allThree: false, insidersBuying: false, sector: "", sort: "stakeChangeYoY", dir: -1, limit: 100 },
  };

  // ---------- watchlist (kept in this browser) ----------
  let watch = [];
  try { watch = JSON.parse(localStorage.getItem("mrfink.watch") || "[]").filter((t) => typeof t === "string"); } catch (e) { watch = []; }
  const isWatched = (t) => watch.includes(t);
  function toggleWatch(t) {
    watch = isWatched(t) ? watch.filter((x) => x !== t) : watch.concat(t);
    try { localStorage.setItem("mrfink.watch", JSON.stringify(watch)); } catch (e) { /* storage unavailable */ }
    toast(isWatched(t) ? `${t} added to your watchlist` : `${t} removed from your watchlist`);
    pushPrefsChanged();
    updateBell();
  }

  // ---------- formatting ----------
  const SCALE = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
  function compact(v) {
    if (v == null || !isFinite(v)) return "—";
    if (v === 0) return "0";  // "$0", never "$0.00"
    const sign = v < 0 ? "−" : "";  // a true minus sign, as in print
    let a = Math.abs(v);
    if (a < 1000) return sign + (a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(1) : a.toFixed(2));
    // Round to three significant figures first, so 999.6M becomes 1.00B rather than 1000M.
    const p = Math.pow(10, Math.floor(Math.log10(a)) - 2);
    a = Math.round(a / p) * p;
    for (const [n, s] of SCALE) {
      if (a >= n) {
        const x = a / n;
        return sign + x.toFixed(x >= 100 ? 0 : x >= 10 ? 1 : 2) + s;
      }
    }
    return sign + a.toFixed(0);
  }
  const usd = (v) => (v == null || !isFinite(v) ? "—" : (v < 0 ? "−$" : "$") + compact(Math.abs(v)));
  const usdS = (v) => (v == null || !isFinite(v) ? "—" : (v > 0 ? "+$" : v < 0 ? "−$" : "$") + compact(Math.abs(v)));
  const num = (v) => compact(v);
  // Headline figures spell out the unit: "$17.9 trillion" rather than "$17.9T".
  const longUnits = (h) => String(h).replace(/(\$[\d.,]+)([TBM])(?![\w])/g, (m, a, u) => `${a}\u00a0${{ T: "trillion", B: "billion", M: "million" }[u]}`);
  const numS = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + compact(v));
  function pct(x, digits = 2, signed = true) {
    if (x == null || !isFinite(x)) return "—";
    const v = x * 100;
    const a = Math.abs(v);
    const s = a >= 1000 ? Math.round(v).toLocaleString("en-US") : v.toFixed(a >= 100 ? 0 : digits);
    // A value that rounds to zero carries no sign ("0.0%", never "−0.0%").
    if (!/[1-9]/.test(s)) return s.replace(/^-/, "") + "%";
    return (signed && v > 0 ? "+" : "") + s.replace(/^-/, "−") + "%";
  }
  const mult = (x) => (x == null || !isFinite(x) ? "—" : x.toFixed(x >= 100 ? 0 : 1) + "×");
  // Negative amounts take a true minus before the dollar sign: "−$0.55", never "$-0.55".
  const dollars = (x, d = 2) => (x == null || !isFinite(x) ? "—" : (x < 0 && Math.abs(x).toFixed(d) !== (0).toFixed(d) ? "−$" : "$") + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const price = (x) => dollars(x);
  const trim = (t) => t.replace(/\.0+(?=[A-Z]?$)/, "").replace(/(\.\d*?[1-9])0+(?=[A-Z]?$)/, "$1");
  const axisUsd = (v) => (v === 0 ? "$0" : (v < 0 ? "−$" : "$") + trim(compact(Math.abs(v))));
  // Room for a y-axis label; in Hebrew "$20T" is written "$20 טריליון", which needs more.
  const axisLen = (t) => t.length * 7 + (window.MRFINK_LANG === "he" && /[KMBT]$/.test(t) ? 44 : 0);
  const axisNum = (v) => (v === 0 ? "0" : trim(compact(v)));
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const qlabel = (p) => { const [y, m] = p.split("-"); return `Q${Math.floor((+m - 1) / 3) + 1} ${y}`; };
  const qshort = (p) => qlabel(p).replace(" 20", " ’");
  const d0 = (iso) => new Date(iso.length === 10 ? iso + "T00:00:00Z" : iso);
  // Dates in running text are written out in full ("October 31, 2026"); chart axes keep short months.
  const dateL = (iso) => (iso ? d0(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : "—");
  const monthL = (iso) => d0(iso).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) + " ’" + iso.slice(2, 4);
  function ago(iso) {
    const s = (Date.now() - d0(iso).getTime()) / 1000;
    if (s < 90) return "just now";
    const n = (x, unit) => `${x} ${unit}${x === 1 ? "" : "s"} ago`;
    if (s < 3600) return n(Math.round(s / 60), "minute");
    if (s < 86400) return n(Math.round(s / 3600), "hour");
    if (s < 86400 * 2) return "yesterday";
    if (s < 86400 * 30) return n(Math.round(s / 86400), "day");
    return dateL(iso);
  }
  const NAME_FIX = { "AMAZON COM INC": "Amazon.com Inc.", "ELI LILLY & Co": "Eli Lilly and Co.", "Nvidia Corp": "NVIDIA Corp.", "Nvidia Corp.": "NVIDIA Corp." };
  // Full legal names from the price source ("Amazon.com, Inc."), by the SEC title they replace.
  const LEGAL = {};
  const learnLegal = (s) => { if (s && s.legal && s.name) LEGAL[s.name] = s.legal; };
  function niceName(n) {
    if (!n) return "";
    if (LEGAL[n]) return LEGAL[n];
    if (NAME_FIX[n]) return NAME_FIX[n];
    let s = n.replace(/\s*\/[A-Z]+\/?\s*$/i, "").replace(/\s+\/NEW$/i, "");
    const letters = s.replace(/[^A-Za-z]/g, "");
    if (letters.replace(/[^A-Z]/g, "").length / (letters.length || 1) > 0.8) {
      s = s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase())
        .replace(/\bInc\b\.?/g, "Inc.").replace(/\bCorp\b\.?/g, "Corp.").replace(/\bCo\b\.?/g, "Co.")
        .replace(/\bKla\b/, "KLA").replace(/\bJpmorgan\b/, "JPMorgan").replace(/\bRtx\b/, "RTX");
    }
    // Title case from an all-caps source ("BANK OF AMERICA", or Python's str.title()) keeps
    // short words lower-case and never capitalizes after an apostrophe ("Campbell's").
    s = s.replace(/(?<=\S)\s+(Of|And|The|In|For|At|To|De)\b(?=\s)/g, (m, w) => ` ${w.toLowerCase()}`)
      .replace(/([a-z])'S\b/g, "$1's").replace(/^On Semiconductor\b/, "ON Semiconductor").replace(/\bAt&T\b/, "AT&T");
    return NAME_FIX[s] || s;
  }
  const ARROW_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z"/></svg>';
  const ARROW_DN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12l-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8 8-8z"/></svg>';
  /** Google-style change pill: arrow plus absolute percentage on a tinted background. */
  function pill(x, { sm = false, eps = 0.00005 } = {}) {
    if (x == null || !isFinite(x)) return `<span class="change flat${sm ? " sm" : ""}">—</span>`;
    const dir = x > eps ? "up" : x < -eps ? "down" : "flat";
    const label = dir === "up" ? "up " : dir === "down" ? "down " : "";
    return `<span class="change ${dir}${sm ? " sm" : ""}"><span class="sr">${label}</span>${dir === "up" ? ARROW_UP : dir === "down" ? ARROW_DN : ""}${pct(Math.abs(x), 2, false)}</span>`;
  }
  function signed(x, fmt = pct, eps = 0.00005) {
    if (x == null || !isFinite(x)) return '<span class="na">—</span>';
    return `<span class="${x > eps ? "txt-up" : x < -eps ? "txt-down" : ""}">${fmt(x)}</span>`;
  }
  const mColor = (id) => `var(${MGR_VAR[id]})`;
  const slugOf = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  // ---------- data access ----------
  const $ = (id) => document.getElementById(id);
  const sec = (c) => D.securities[c];
  const view = () => D.views[state.view];
  const holder = (c, vid) => (sec(c).holders || {})[vid];
  const lastOf = (h) => h.series[h.series.length - 1];
  const bySlug = (slug) => Object.values(D.securities).find((s) => slugOf(s.ticker) === slug);
  function rangeStart(n) {
    const r = RANGES.find(([k]) => k === state.range)[1];
    return Math.max(0, n - 1 - r);
  }
  function rangeLabel() {
    return { "1Y": "past year", "3Y": "past 3 years", "5Y": "past 5 years", Max: `since ${qlabel(D.meta.periods[0])}` }[state.range];
  }
  /** The change over the chart's range as one sentence: "Up $8.41 trillion (88.6%) over the past five years." */
  function rangeSentence(t0, t1) {
    const span = { "1Y": "over the past year", "3Y": "over the past three years", "5Y": "over the past five years", Max: `since ${qlabel(D.meta.periods[0])}` }[state.range];
    return `${t1 >= t0 ? "Up" : "Down"} ${longUnits(usd(Math.abs(t1 - t0)))} (${pct(Math.abs(t1 / t0 - 1), 1, false)}) ${span}.`;
  }
  // Exchange names as the exchanges write them ("NASDAQ" -> "Nasdaq").
  const EXCH = (x) => ({ NASDAQ: "Nasdaq", NYSE: "NYSE", "NYSE ARCA": "NYSE Arca", "NYSE AMERICAN": "NYSE American", CBOE: "Cboe", OTC: "OTC" }[String(x).toUpperCase()] || x);
  const tkChip = (s) => `<span class="tk" style="--tk:${SECTOR_COLOR[s.sector] || "#5f6368"}">${esc(s.ticker)}</span>`;
  const dot = (id) => `<span class="mdot" style="background:${mColor(id)}"></span>`;

  // ---------- market prices ----------
  // Three tiers: "realtime" (Finnhub websocket trades, needs a key in data/config.json),
  // "delayed" (data/quotes.json, refreshed by the scheduled pipeline) and "snapshot" (saved copy).
  const PX_RANGES = [["1D", 1], ["5D", 5], ["1M", 31], ["6M", 183], ["YTD", 0], ["1Y", 365], ["5Y", 1826], ["Max", Infinity]];
  let Q = {};
  let H = null;
  let priceMode = "snapshot";
  const NYF = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit", hourCycle: "h23" });
  function marketOpen(ms = Date.now()) {
    const p = Object.fromEntries(NYF.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    const min = (+p.hour % 24) * 60 + +p.minute;
    return !["Sat", "Sun"].includes(p.weekday) && min >= 570 && min < 960;
  }
  const timeNY = (sec) => new Date(sec * 1000).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  const dayNY = (sec) => new Date(sec * 1000).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
  const pxOf = (t) => (Q[t] && Q[t].price) || null;
  const dayChg = (t) => (Q[t] && Q[t].price && Q[t].prevClose ? Q[t].price / Q[t].prevClose - 1 : null);
  function stamp(t) {
    const q = Q[t];
    if (!q || !q.time) return "No market price available";
    const fresh = Date.now() / 1000 - q.time < 1800;
    if (priceMode === "snapshot") return `Saved copy · prices as of ${dayNY(q.time)}, ${timeNY(q.time)} ET`;
    if (marketOpen() && fresh) return `${priceMode === "realtime" ? "Real-time" : "Delayed up to 5 min"} · ${timeNY(q.time)} ET`;
    return `At close · ${dayNY(q.time)}, ${timeNY(q.time)} ET`;
  }
  /** New shares per old share for the splits after `asOf` (an ISO date). A share count from a filing made
   *  before a split is scaled by this before it meets a price quoted after the split. */
  function splitSince(t, asOf) {
    const sp = (Q[t] && Q[t].splits) || [];
    if (!sp.length || !asOf) return 1;
    const cut = Date.parse(asOf + "T23:59:59Z") / 1000;
    return sp.reduce((f, [ts, r]) => (ts > cut ? f * r : f), 1);
  }
  /** Shares held at the 13F quarter end, valued at today's price. */
  const heldNow = (t, shares) => { const p = pxOf(t); return p && shares ? p * shares * splitSince(t, D.meta.latest) : null; };
  /** Market cap at today's price; `asOf` is the date of the share count (the 13F quarter end if not given). */
  const mcapOf = (t, so, asOf) => { const p = pxOf(t); return p && so ? p * so * splitSince(t, asOf || D.meta.latest) : null; };
  const mcapNow = (t) => {
    const f = (bySlug(slugOf(t)) || {}).fundamentals || {};
    return f.sharesOutstanding ? mcapOf(t, f.sharesOutstanding, f.sharesAsOf) : mcapOf(t, emShares(t));
  };
  /** Price change since the 13F quarter end, the quarter-end price carried across any later split. */
  const since13F = (t, qePrice) => { const p = pxOf(t); return p && qePrice ? (p * splitSince(t, D.meta.latest)) / qePrice - 1 : null; };
  // ---------- money at today's prices: the 13F, the AUM and any quarter-end value ----------
  // meta.book13f carries the Big Three's latest 13F as shares by ticker, every position with a listed
  // ticker, with the 13F price (p) and the market's split-adjusted close on the quarter end (a);
  // meta.bench the S&P 500 (SPY) close on the quarter end and on each AUM report date, and the
  // Russell 2000 (IWM) close on the quarter end. What has no usable price moves with the Russell 2000.
  let qVer = 0, B13 = null;
  const memo = new Map();
  const cached = (key, fn) => { const m = memo.get(key); if (m && m.v === qVer && m.d === D) return m.x; const x = fn(); memo.set(key, { v: qVer, d: D, x }); return x; };
  function book13() {
    const b = D.meta.book13f;
    if (!b || !b.t || !b.t.length || b.asOf !== D.meta.latest) return null;
    if (!B13 || B13.src !== b) B13 = { src: b, qe: Object.fromEntries(b.t.map((t, i) => [t, b.p[i]])), adj: Object.fromEntries(b.t.map((t, i) => [t, (b.a || [])[i]])) };
    return B13;
  }
  /** The quarter-end price of a ticker in the latest 13F (from the repricing list, else `fallback`). */
  const qePx = (t, fallback) => { const b = book13(); return (b && b.qe[t]) || fallback || null; };
  /** Today's price ÷ the quarter-end price, carried across later splits. With the market's own
   *  split-adjusted quarter-end close the move is exact; moves beyond 5× either way are taken for a bad
   *  quote. Otherwise the 13F price is used with the splits the quote carries, and moves beyond 3× either
   *  way are taken for an unrecorded split and ignored. */
  const prevOf = (t) => (Q[t] && Q[t].prevClose) || null;
  function moveOf(t, fallbackQe, prev = false) {
    const p = t && (prev ? prevOf(t) : pxOf(t));
    const b = p && book13(), adj = b && b.adj[t];
    if (adj) { const r = p / adj; return r > 0.2 && r < 5 ? r : null; }
    const qe = t && qePx(t, fallbackQe);
    if (!qe || !p) return null;
    const r = (p * splitSince(t, D.meta.latest)) / qe;
    return r > 1 / 3 && r < 3 ? r : null;
  }
  const benchOn = (d) => (D.meta.bench && D.meta.bench.c && D.meta.bench.c[d]) || null;
  /** The S&P 500 today ÷ on a date (null without both closes). */
  const benchMove = (d, prev = false) => { const t = (D.meta.bench && D.meta.bench.t) || "SPY", a = benchOn(d), p = prev ? prevOf(t) : pxOf(t); return a && p ? p / a : null; };
  /** The index for what the page cannot price: the Russell 2000 since the quarter end, else the S&P 500. */
  const tailMove = (prev = false) => {
    const tl = D.meta.bench && D.meta.bench.tail, a = tl && tl.c[D.meta.latest], p = tl && (prev ? prevOf(tl.t) : pxOf(tl.t));
    return a && p ? p / a : benchMove(D.meta.latest, prev);
  };
  /** A value from the latest 13F quarter end, at today's price (null when the ticker has no usable price). */
  const liveV = (t, v, fallbackQe) => { const r = moveOf(t, fallbackQe); return r && v ? v * r : null; };
  /** A manager's (or the Big Three's) whole 13F at today's prices: {now, then, covered}. */
  // `prev`: the same at yesterday's closing prices, for the day's change.
  function live13f(id, prev = false) {
    return cached("13f:" + id + (prev ? ":prev" : ""), () => {
      const v = D.views[id];
      const then = v && v.totals[D.meta.periods.length - 1];
      if (!then) return null;
      let now = 0, covered = 0;
      const b = book13();
      if (b) {
        const s = (id === "big3" ? MGRS : [id]).map((m) => b.src.s[m] || []);
        b.src.t.forEach((t, i) => {
          const sh = s.reduce((a, x) => a + (x[i] || 0), 0);
          const r = sh && moveOf(t, null, prev);
          if (!r) return;
          covered += sh * b.src.p[i];
          now += sh * b.src.p[i] * r;
        });
      } else {
        for (const r of v.rows) {
          const t = sec(r.cusip).ticker, m = moveOf(t, r.shares ? r.value / r.shares : null, prev);
          if (!m) continue;
          now += r.value * m; covered += r.value;
        }
      }
      if (!covered) return null;
      const rest = Math.max(0, then - covered);
      return { now: now + rest * (tailMove(prev) || 1), then, covered: Math.min(covered, then), full: !!b };
    });
  }
  /** Total AUM today: the reported figure plus the change in its stocks since the report date. The stock
   *  part is the 13F, taken back from the quarter end to the report date with the S&P 500. */
  function aumLive(id, prev = false) {
    return cached("aum:" + id + (prev ? ":prev" : ""), () => {
      if (id === "big3") {
        const parts = MGRS.map((m) => aumLive(m, prev));
        return parts.every(Boolean) ? { now: parts.reduce((a, x) => a + x.now, 0), base: parts.reduce((a, x) => a + x.base, 0) } : null;
      }
      const a = aumOf(id), l = live13f(id, prev);
      if (!a || !l) return null;
      const s0 = benchOn(D.meta.latest), sa = benchOn(a.asOf);
      const atReport = s0 && sa ? (l.then * sa) / s0 : l.then;
      return { now: a.value + l.now - atReport, base: a.value, asOf: a.asOf };
    });
  }
  /** The top-N holdings of a view at today's prices (positions without a price at their 13F value). */
  const topLive = (id) => cached("top:" + id, () => D.views[id].rows.reduce((a, r) => a + (heldNow(sec(r.cusip).ticker, r.shares) || r.value), 0));
  /** An ETF's net assets carried from its report date with the fund's price. */
  function etfAssets(t, v) {
    const f = etfByTicker(t), p = pxOf(t);
    const r = f && f.periodPrice && p ? p / f.periodPrice : null;
    return r && r > 1 / 3 && r < 3 ? v * r : v;
  }
  /** Market cap today ÷ the market cap the valuation ratios were computed at (null if either is missing
   *  or the move is beyond 3× either way). P/E and P/S scale with it; FCF yield inversely. */
  function valK(t, f) {
    const now = f && f.marketCap ? mcapNow(t) : null;
    const k = now ? now / f.marketCap : null;
    return k && k > 1 / 3 && k < 3 ? k : null;
  }
  const splitAfter = (t, iso) => splitSince(t, iso || D.meta.latest) !== 1;
  // Kinds keyed by a view id rather than a ticker: re-rendered on every tick.
  const VIEW_KINDS = new Set(["mtm", "mtm13f", "stamp", "aum", "aumchg", "b13f", "b13fchg", "b13fpct", "b13fshare", "dayv", "b13fcov", "covnote", "topv", "topshare"]);
  /** Values that move with the market. Rendered once, then patched in place on every tick. */
  function liveVal(kind, t, n) {
    const p = pxOf(t);
    const f = (bySlug(slugOf(t)) || {}).fundamentals || {};
    switch (kind) {
      case "px": return price(p);
      case "pill": return pill(dayChg(t), { sm: true });
      case "pillLg": return pill(dayChg(t));
      case "chgabs": { const q = Q[t]; if (!q || !q.prevClose || !p) return "—"; const d = p - q.prevClose; return `<span class="${d >= 0 ? "txt-up" : "txt-down"}">${d >= 0 ? "+" : "−"}${price(Math.abs(d)).slice(1)}</span>`; }
      case "mcap": { const v = mcapNow(t); return v ? usd(v) : "n/a"; }
      case "pe": { const k = valK(t, f); return f.pe != null && k ? mult(f.pe * k) : p && f.epsTTM > 0 && !splitAfter(t, f.priceDate) ? mult(p / f.epsTTM) : f.pe != null ? mult(f.pe) : "—"; }
      case "ps": { const k = valK(t, f); return f.ps == null ? mult(null) : mult(f.ps * (k || 1)); }
      case "fcfy": { const k = valK(t, f); return f.fcfYield == null ? '<span class="na">—</span>' : pct(f.fcfYield / (k || 1), 1, false); }
      case "val": { const v = heldNow(t, n); return v ? usd(v) : "—"; }
      case "stamp": return esc(stamp(t));
      case "mtm": return mtm();
      case "mtm13f": return mtm13f();
      case "aum": { const a = aumLive(t); return usd(a ? a.now : (aumOf(t) || {}).value); }
      case "aumchg": { const a = aumLive(t), y = aumLive(t, true); return a && y ? `${pill(a.now / y.now - 1)}<span class="figure-chg ${a.now >= y.now ? "txt-up" : "txt-down"}">${usdS(a.now - y.now)}</span><span class="muted">today</span>` : ""; }
      case "b13f": { const l = live13f(t); return usd(l ? l.now : D.views[t].totals[D.meta.periods.length - 1]); }
      case "dayv": {  // the view's headline (AUM, else the 13F) today against yesterday's close
        const a = aumOf(t) ? aumLive(t) : live13f(t), y = aumOf(t) ? aumLive(t, true) : live13f(t, true);
        return a && y ? signed(a.now / y.now - 1, (x) => pct(x, 2)) : "";
      }
      case "b13fchg": { const l = live13f(t); return l ? pill(l.now / l.then - 1, { sm: true }) : ""; }
      case "b13fpct": { const l = live13f(t), a = aumLive(t); return l && a ? `${pct(l.now / a.now, 0, false)} of AUM` : ""; }
      case "b13fshare": { const l = live13f(t), a = aumLive(t); return l && a ? pct(l.now / a.now, 0, false) : "—"; }
      case "covnote": { const l = live13f(t); return l && l.full ? esc(`${pct(l.covered / l.then, 1, false)} of the portfolio is valued at live prices; the rest moves with the ${D.meta.bench && D.meta.bench.tail ? "Russell 2000" : "S&P 500"}.`) : ""; }
      case "b13fcov": { const l = live13f(t); return l ? pct(l.covered / l.then, 1, false) : "—"; }
      case "topv": return usd(topLive(t));
      case "topshare": { const l = live13f(t); return l ? pct(topLive(t) / l.now, 1, false) : "—"; }
      case "lv": { const v = liveV(t, n); return v ? usd(v) : usd(n); }
      case "pos": return p && n ? usd(p * n) : "—";
      case "etfna": return usd(etfAssets(t, n));
      case "dayr": { const q = Q[t] || {}; return rangeMeter(q.dayLow, q.dayHigh, p); }
      case "yearr": { const [lo, hi] = yearRange(t); return rangeMeter(lo, hi, p); }
      default: return "";
    }
  }
  /** Shares outstanding the Emerging screen measured (balance sheet at the quarter end), by ticker. */
  let emSO = null;
  const emShares = (t) => {
    if (!emSO) emSO = Object.fromEntries((D.emerging ? D.emerging.rows : []).map((r) => [r.ticker, r.sharesOutstanding]));
    return emSO[t] || null;
  };
  /** 52-week low and high: the quote's own figures, else the last year of daily closes. */
  function yearRange(t) {
    const q = Q[t] || {};
    if (q.low52 && q.high52) return [q.low52, q.high52];
    const h = histOf(t);
    if (!h) return [null, null];
    const from = Date.now() - 365 * 86400000;
    const c = h.c.filter((_, i) => h.ms[i] >= from);
    return c.length ? [Math.min(...c), Math.max(...c)] : [null, null];
  }
  /** Low – high with a marker at today's price, as in a quote page's range row. */
  function rangeMeter(lo, hi, p) {
    if (!lo || !hi || hi <= lo) return lo && hi ? `${price(lo)} – ${price(hi)}` : "—";
    const at = p ? Math.max(0, Math.min(1, (p - lo) / (hi - lo))) : null;
    return `<span class="rmeter" title="${at == null ? "" : Math.round(at * 100) + "% of the way from low to high"}"><span>${price(lo)}</span><i>${at == null ? "" : `<b style="left:${(at * 100).toFixed(1)}%"></b>`}</i><span>${price(hi)}</span></span>`;
  }
  const live = (kind, t, n = "", tag = "span") => `<${tag} data-live="${kind}" data-t="${esc(t)}"${n !== "" ? ` data-n="${n}"` : ""}>${liveVal(kind, t, n)}</${tag}>`;
  function mtm() {
    const v = view();
    let now = 0, then = 0;
    for (const r of v.rows) { const x = heldNow(sec(r.cusip).ticker, r.shares); if (!x) continue; now += x; then += r.value; }
    if (!then) return "—";
    return `<b>${usd(now)}</b> ${pill(now / then - 1, { sm: true })} <span class="muted">vs ${dateL(D.meta.latest)}</span>`;
  }
  /** The whole 13F at today's prices: the top holdings repriced, every other position held at its
   *  quarter-end value (the file carries share counts for the top holdings only). */
  function mtm13f() {
    const l = live13f(state.view);
    return l ? `<b>${usd(l.now)}</b> ${pill(l.now / l.then - 1, { sm: true })}` : "—";
  }
  let dirty = new Set(), flushTimer = null, lastChartDraw = 0;
  function setQuote(t, patch, trade = false) {
    const q = Q[t] || (Q[t] = { intraday: [] });
    const before = q.price;
    Object.assign(q, patch);
    if (trade && patch.price) {
      q.intraday = q.intraday || [];
      const last = q.intraday[q.intraday.length - 1];
      if (last && patch.time - last[0] < 300) last[1] = patch.price;
      else q.intraday.push([patch.time, patch.price]);
      if (q.dayHigh != null) q.dayHigh = Math.max(q.dayHigh, patch.price);
      if (q.dayLow != null) q.dayLow = Math.min(q.dayLow, patch.price);
    }
    qVer++;
    if (before !== q.price) {
      q.dir = before == null ? 0 : q.price > before ? 1 : -1;
      dirty.add(t);
      if (!flushTimer) flushTimer = setTimeout(flush, 350);
    }
  }
  function flush() {
    flushTimer = null;
    const changed = dirty;
    dirty = new Set();
    document.querySelectorAll("[data-live]").forEach((n) => {
      const t = n.dataset.t;
      if (!VIEW_KINDS.has(n.dataset.live) && !changed.has(t)) return;
      const h = liveVal(n.dataset.live, t, n.dataset.n ? +n.dataset.n : "");
      n.innerHTML = n.hasAttribute("data-long") ? longUnits(h) : h;
      if (n.dataset.live === "px" && Q[t] && Q[t].dir) {
        n.classList.remove("flash-up", "flash-down");
        void n.offsetWidth;
        n.classList.add(Q[t].dir > 0 ? "flash-up" : "flash-down");
      }
    });
    const s = state.page === "company" && bySlug(state.slug);
    if (s && changed.has(s.ticker) && state.coMode === "price" && ["1D", "5D"].includes(state.pxRange) && Date.now() - lastChartDraw > 15000) drawCoChart(s);
  }
  // Intraday series live in quotes.json, fetched the first time a 1D or 5D chart needs them.
  let intradayLoad = null, intradayLoaded = false;
  function loadIntraday() {
    if (!intradayLoad) {
      intradayLoad = fetch("data/quotes.json", { cache: "no-store" }).then((r) => r.json()).then((data) => {
        for (const [t, q] of Object.entries(data.quotes || {})) {
          if (q.intraday) (Q[t] || (Q[t] = {})).intraday = Q[t] && Q[t].intraday && Q[t].intraday.length > q.intraday.length ? Q[t].intraday : q.intraday;
        }
      }).catch(() => {}).finally(() => { intradayLoaded = true; });
    }
    return intradayLoad;
  }
  /** Compact daily closes (first day, day gaps, cents) to timestamps and dollars. */
  function decodeHistory(h) {
    let d = h.d0;
    const ms = [d * 86400000];
    for (const g of h.dd) { d += g; ms.push(d * 86400000); }
    return { ms, c: h.c.map((x) => x / 100) };
  }
  function loadHistory() {
    if (H) return Promise.resolve(H);
    const src = window.MRFINK_HISTORY ? Promise.resolve(window.MRFINK_HISTORY) : fetch("data/history.json").then((r) => r.json());
    return src.then((raw) => {
      H = {};
      for (const [t, h] of Object.entries(raw)) H[t] = decodeHistory(h);
      return H;
    }).catch(() => (H = {}));
  }
  // Emerging names outside the main data file have their own file (data/co/<slug>.json), fetched
  // when the company page opens: profile, ownership, fundamentals, price history and intraday.
  const HL = {};
  const histOf = (t) => (H && H[t]) || HL[t] || null;
  const coLoads = {};
  function loadCompany(slug) {
    if (!coLoads[slug]) {
      coLoads[slug] = fetch(`data/co/${slug}.json`, { cache: "no-store" }).then((r) => {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      }).then(({ security: s, history: h, quote: q }) => {
        D.securities[s.cusip] = { ...s, lite: true };
        learnLegal(s);
        if (h && h.c && h.c.length) HL[s.ticker] = decodeHistory(h);
        if (q) {
          const cur = Q[s.ticker] || (Q[s.ticker] = {});
          for (const [k, v] of Object.entries(q)) if (cur[k] == null || (k === "intraday" && !(cur.intraday || []).length)) cur[k] = v;
        }
        return true;
      }).catch(() => { delete coLoads[slug]; return false; });
    }
    return coLoads[slug];
  }
  // Finnhub's free tier streams at most 50 symbols per connection, so only what is on screen is
  // subscribed; navigating swaps the set. Opening quotes come over REST (60 calls a minute).
  const WS_LIMIT = 50;
  let rt = null;
  /** Symbols with a live price on screen, most visible first: page subject, price strip, table. */
  function wantedSymbols() {
    const list = [];
    if (state.page === "company") { const s = bySlug(state.slug); if (s) list.push(s.ticker); }
    if (state.page === "etfs") return etfVisible().map((r) => r.ticker).slice(0, WS_LIMIT);
    if (state.page === "analytics") return [...new Set([...peerRows("banks").map((r) => r.ticker), ...[...document.querySelectorAll("#app [data-live]")].map((n) => n.dataset.t).filter(Boolean)])].slice(0, WS_LIMIT);
    const tableRows = state.page === "emerging" ? emergingSorted() : state.page === "watch" ? watchItems() : view().rows;
    const tk = (r) => emSec(r).ticker;
    list.push(...tableRows.slice(0, 12).map(tk));  // the price strip
    if (state.page !== "company") list.push(...tableRows.map(tk));
    return [...new Set(list)].slice(0, WS_LIMIT);
  }
  // One queue for opening quotes, one call every 1.1 s (Finnhub free tier: 60 a minute). Symbols that
  // leave the screen before their turn are dropped.
  const restQueue = [];
  let restTimer = null;
  function pumpRest() {
    restTimer = null;
    while (restQueue.length && !rt.subs.has(restQueue[0])) rt.quoted.delete(restQueue.shift());
    const t = restQueue.shift();
    if (!t) return;
    fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(t)}&token=${encodeURIComponent(rt.key)}`)
      .then((r) => r.json()).then((q) => { if (q && q.c) setQuote(t, { price: q.c, prevClose: q.pc, dayHigh: q.h, dayLow: q.l, time: q.t }); })
      .catch(() => rt.quoted.delete(t));
    if (restQueue.length) restTimer = setTimeout(pumpRest, 1100);
  }
  function syncSubscriptions() {
    if (!rt || !rt.ws || rt.ws.readyState !== 1) return;
    const want = new Set(wantedSymbols());
    for (const t of [...rt.subs]) if (!want.has(t)) { rt.ws.send(JSON.stringify({ type: "unsubscribe", symbol: t })); rt.subs.delete(t); }
    const fresh = [];
    for (const t of want) if (!rt.subs.has(t)) { rt.ws.send(JSON.stringify({ type: "subscribe", symbol: t })); rt.subs.add(t); if (!rt.quoted.has(t)) fresh.push(t); }
    for (const t of fresh) { rt.quoted.add(t); restQueue.push(t); }
    if (fresh.length && !restTimer) restTimer = setTimeout(pumpRest, 0);
  }
  function startRealtime(key) {
    priceMode = "realtime";
    rt = { key, ws: null, subs: new Set(), quoted: new Set() };
    let backoff = 2000;
    (function connect() {
      try { rt.ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(key)}`); } catch (e) { return; }
      rt.subs = new Set();
      rt.ws.onopen = () => { backoff = 2000; syncSubscriptions(); };
      rt.ws.onmessage = (ev) => {
        try {
          const m = JSON.parse(ev.data);
          if (m.type === "trade") for (const tr of m.data || []) setQuote(tr.s, { price: tr.p, time: Math.floor(tr.t / 1000) }, true);
        } catch (e) { /* ignore malformed frames */ }
      };
      rt.ws.onclose = () => { setTimeout(connect, backoff); backoff = Math.min(60000, backoff * 2); };
    })();
  }
  async function pollQuotes() {
    try {
      const r = await fetch("data/quotes.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return;
      const data = await r.json();
      // In real-time mode this is the fallback: never replace a newer streamed price with an older quote.
      for (const [t, q] of Object.entries(data.quotes || {})) if (!(Q[t] && Q[t].time && q.time && q.time <= Q[t].time)) setQuote(t, q);
    } catch (e) { /* keep last prices */ }
  }

  // ---------- tooltip / toast ----------
  function showTip(html, x, y) {
    const t = $("tip");
    t.innerHTML = html;
    t.hidden = false;
    const r = t.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > innerHeight - 8) top = y - r.height - 14;
    t.style.left = Math.max(8, left) + "px";
    t.style.top = Math.max(8, top) + "px";
  }
  const hideTip = () => { $("tip").hidden = true; };
  let toastTimer;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
  }

  // ---------- charts ----------
  const NS = "http://www.w3.org/2000/svg";
  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function ticks(min, max, count = 4) {
    const span = max - min || Math.abs(max) || 1;
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const lo = Math.floor(min / step) * step;
    const out = [];
    for (let v = lo; v <= max + step * 0.999; v += step) out.push(+v.toPrecision(12));
    return out;
  }
  let gradId = 0;

  /**
   * Line chart with crosshair. series: [{name, color, values}]. With one series it draws the
   * Google-style area and a dotted reference line at the first value of the range.
   */
  function lineChart(host, { series, dates, height = 280, fmt = usd, axisFmt = axisUsd, ref, signedAxis = false,
    xLabel = (i) => qshort(dates[i]), tipTitle = (i) => `<strong>${qlabel(dates[i])}</strong> <span class="muted">${dateL(dates[i])}</span>` }) {
    host.innerHTML = "";
    const W = Math.max(280, host.clientWidth || 640);
    const H = height;
    const m = { t: 12, r: 4, b: 28, l: 4 };
    const all = series.flatMap((s) => s.values.filter((v) => v != null));
    if (!all.length) return;
    if (ref != null) all.push(ref);
    let lo = Math.min(...all), hi = Math.max(...all);
    const pad = (hi - lo) * 0.08 || hi * 0.05 || 1;
    lo = signedAxis ? lo - pad : Math.max(0, lo - pad); hi += pad;
    const tk = ticks(lo, hi);
    lo = tk[0]; hi = tk[tk.length - 1];
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": series.map((s) => s.name).join(", ") + " chart" }, host);
    const n = dates.length;
    const axisW = Math.max(...tk.map((t) => axisLen(axisFmt(t)))) + 12;
    const plotR = W - m.r - axisW;
    const x = (i) => m.l + (n === 1 ? 0 : (i / (n - 1)) * (plotR - m.l));
    const y = (v) => H - m.b - ((v - lo) / (hi - lo || 1)) * (H - m.t - m.b);
    const ax = el("g", { class: "axis" }, svg);
    tk.forEach((t) => {
      el("line", { x1: m.l, x2: plotR, y1: y(t), y2: y(t), class: "gridline" }, ax);
      el("text", { x: W - m.r, y: y(t) + 4, "text-anchor": "end" }, ax).textContent = axisFmt(t);
    });
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((plotR - m.l) / (window.MRFINK_LANG === "he" ? 100 : 72)))));
    for (let i = n - 1; i >= 0; i -= every) {
      el("text", { x: x(i), y: H - 8, "text-anchor": i === n - 1 ? "end" : "middle" }, ax).textContent = xLabel(i);
    }
    if (series.length === 1 || (signedAxis && ref != null)) {
      const first = ref != null ? ref : series[0].values.find((v) => v != null);
      el("line", { x1: m.l, x2: plotR, y1: y(first), y2: y(first), class: "refline" }, svg);
    }
    series.forEach((s) => {
      let d = "";
      let firstI = -1, lastI = -1;
      s.values.forEach((v, i) => {
        if (v == null) return;
        if (firstI < 0) firstI = i;
        lastI = i;
        d += (d && s.values[i - 1] != null ? "L" : "M") + x(i).toFixed(1) + "," + y(v).toFixed(1);
      });
      if (!d) return;
      if (series.length === 1) {
        const id = "g" + ++gradId;
        const g = el("linearGradient", { id, x1: 0, y1: 0, x2: 0, y2: 1 }, el("defs", {}, svg));
        el("stop", { offset: "0%", "stop-color": s.color, "stop-opacity": 0.24 }, g);
        el("stop", { offset: "100%", "stop-color": s.color, "stop-opacity": 0 }, g);
        el("path", { d: d + `L${x(lastI)},${H - m.b}L${x(firstI)},${H - m.b}Z`, fill: `url(#${id})`, stroke: "none" }, svg);
      }
      el("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    });
    const hl = el("line", { class: "hover-line", y1: m.t, y2: H - m.b, visibility: "hidden" }, svg);
    const dots = series.map((s) => el("circle", { r: 4.5, fill: s.color, stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }, svg));
    const hit = el("rect", { x: 0, y: 0, width: plotR, height: H - m.b, fill: "transparent" }, svg);
    hit.addEventListener("pointermove", (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / (plotR - m.l)) * (n - 1))));
      hl.setAttribute("x1", x(i)); hl.setAttribute("x2", x(i)); hl.setAttribute("visibility", "visible");
      let rows = "";
      series.forEach((s, k) => {
        const v = s.values[i];
        if (v == null) { dots[k].setAttribute("visibility", "hidden"); return; }
        dots[k].setAttribute("cx", x(i)); dots[k].setAttribute("cy", y(v)); dots[k].setAttribute("visibility", "visible");
        rows += `<div class="row"><span>${series.length > 1 ? `<i style="background:${s.color}"></i>` : ""}${esc(s.name)}</span><b>${fmt(v)}</b></div>`;
      });
      showTip(`${tipTitle(i)}${rows}`, ev.clientX, ev.clientY);
    });
    hit.addEventListener("pointerleave", () => { hl.setAttribute("visibility", "hidden"); dots.forEach((d) => d.setAttribute("visibility", "hidden")); hideTip(); });
  }

  /** Grouped bars: revenue and net income per fiscal quarter. */
  function finChart(host, quarters) {
    host.innerHTML = "";
    const W = Math.max(260, host.clientWidth || 500);
    const H = 220;
    const m = { t: 10, r: 4, b: 26, l: 4 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": "Quarterly revenue and net income" }, host);
    const vals = quarters.flatMap((q) => [q.revenue, q.netIncome]).filter((v) => v != null);
    const tk = ticks(Math.min(0, ...vals), Math.max(...vals), 3);
    const lo = tk[0], hi = tk[tk.length - 1];
    const axisW = Math.max(...tk.map((t) => axisLen(axisUsd(t)))) + 12;
    const plotR = W - m.r - axisW;
    const y = (v) => H - m.b - ((v - lo) / (hi - lo || 1)) * (H - m.t - m.b);
    const ax = el("g", { class: "axis" }, svg);
    tk.forEach((t) => {
      el("line", { x1: m.l, x2: plotR, y1: y(t), y2: y(t), class: "gridline" }, ax);
      el("text", { x: W - m.r, y: y(t) + 4, "text-anchor": "end" }, ax).textContent = axisUsd(t);
    });
    const n = quarters.length;
    const slot = (plotR - m.l) / n;
    const bw = Math.max(3, Math.min(16, (slot - 8) / 2));
    const every = Math.ceil(n / Math.max(2, Math.floor((plotR - m.l) / 64)));
    quarters.forEach((q, i) => {
      const cx = m.l + slot * i + slot / 2;
      const g = el("g", {}, svg);
      el("rect", { x: cx - slot / 2, y: m.t, width: slot, height: H - m.t - m.b, fill: "transparent" }, g);
      [[q.revenue, "var(--accent)", -1], [q.netIncome, "var(--c-gold)", 1]].forEach(([v, c, side]) => {
        if (v == null) return;
        const y0 = y(0), y1 = y(v);
        el("rect", { x: side < 0 ? cx - bw - 1 : cx + 1, y: Math.min(y0, y1), width: bw, height: Math.max(1, Math.abs(y1 - y0)), rx: 2, fill: c }, g);
      });
      if ((n - 1 - i) % every === 0) el("text", { x: cx, y: H - 8, "text-anchor": "middle" }, ax).textContent = monthL(q.end);
      g.addEventListener("pointermove", (ev) => showTip(
        `<strong>Quarter ended ${dateL(q.end)}</strong>
         <div class="row"><span><i style="background:var(--accent)"></i>Revenue</span><b>${usd(q.revenue)}</b></div>
         <div class="row"><span><i style="background:var(--c-gold)"></i>Net income</span><b>${usd(q.netIncome)}</b></div>
         <div class="row"><span>Net margin</span><b>${q.netIncome == null ? "—" : pct(q.netIncome / q.revenue, 1, false)}</b></div>`, ev.clientX, ev.clientY));
      g.addEventListener("pointerleave", hideTip);
    });
  }

  function spark(values, color) {
    const v = values.filter((x) => x != null);
    if (v.length < 2) return "";
    const w = 84, h = 28, n = values.length;
    const max = Math.max(...v), min = Math.min(...v);
    const x = (i) => 1 + (i / (n - 1)) * (w - 4);
    const y = (val) => h - 3 - ((val - min) / (max - min || 1)) * (h - 6);
    let d = "";
    values.forEach((val, i) => { if (val != null) d += (d ? "L" : "M") + x(i).toFixed(1) + "," + y(val).toFixed(1); });
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
  }

  /** Last quarter's change in one phrase: New, Unchanged, or Bought / Sold with the net flow. */
  function qMove(q) {
    if (q.status === "new") return '<span class="act new">New</span>';
    const t = q.trade;
    if (Math.abs(t) < 5e5) return '<span class="muted">Unchanged</span>';
    return `<span class="qmove ${t > 0 ? "txt-up" : "txt-down"}"><small>${t > 0 ? "Bought" : "Sold"}</small> <b>${usdS(t)}</b></span>`;
  }
  const INFO_OPEN = {};
  /** Keeps "How it works" open across re-renders and draws charts that need a width once it opens. */
  function wireInfo() {
    document.querySelectorAll("details.ins-info").forEach((d) => d.addEventListener("toggle", () => {
      INFO_OPEN[d.id] = d.open;
      if (d.open) { drawBacktest(); d.dispatchEvent(new CustomEvent("info-open", { bubbles: true })); }
    }));
  }
  /** The header every Insights list shares: title, one line, and "How it works" folded under ⓘ. */
  function insHead(title, sub, info, id = "ins-info") {
    return `<div class="hero ins-hero"><h1>${title}</h1><p class="hero-sub">${sub}</p></div>
      ${info ? `<details class="info ins-info" id="${id}"${INFO_OPEN[id] ? " open" : ""}><summary><span class="info-i">i</span>How it works</summary><div class="ins-body">${info}</div></details>` : ""}`;
  }
  /** A term from the dictionary: dotted underline, a tap opens its definition (key = the English term). */
  const tm = (label, key) => `<span class="term" data-term="${esc(key)}" tabindex="0" role="button">${label}</span>`;

  // ---------- header ----------
  // ---------- sections: five places for everything, each with its own sub-navigation ----------
  // Home answers "what is the state of things", Analysis "what exactly do they hold, where does the money go",
  // Insights "what is worth a look", Dictionary "what does it mean", For You "what is happening with my stocks".
  const WORLDS = {
    home: [],  // the four manager views, drawn in subNav()
    analysis: [["analytics", "#analytics", "Brief & charts"], ["etfs", "#etfs", "ETFs"], ["daily", "#daily", "Daily trades"], ["votes", "#votes", "Votes"], ["api", "#api", "Data"]],
    ideas: [["emerging", "#emerging", "Emerging"], ["signals", "#signals", "Signals"], ["gurus", "#gurus", "Famous investors"]],
    dictionary: [],
    mine: [["watch", "#watchlist", "Watchlist"], ["portfolio", "#portfolio", "Portfolio"], ["alerts", "#alerts", "Alerts"], ["digest", "#digest", "Digest"]],
  };
  const pageExists = (k) => (k === "emerging" ? !!D.emerging : ["analytics", "etfs", "watch"].includes(k) || !!EXTRA[k]);
  function worldOf(page) {
    if (page === "home") return "home";
    if (page === "company") return (state.from && state.from !== "company" && worldOf(state.from)) || "home";
    return Object.keys(WORLDS).find((w) => WORLDS[w].some(([k]) => k === page)) || (page === "dictionary" ? "dictionary" : null);
  }
  function subNav(world) {
    if (world === "home") return "";  // the manager picker is inside the home screen (mgrPicker)
    return (WORLDS[world] || []).filter(([k]) => pageExists(k)).map(([k, h, l]) => `<a class="sub" href="${h}" ${state.page === k ? 'aria-current="page"' : ""}>${l}</a>`).join("");
  }
  /** The manager picker, the same row on Home and Analysis: one choice of manager for the whole site. */
  function mgrPicker(active, hrefOf, compareHref) {
    return `<nav class="mgr-pick" aria-label="Manager">${VIEWS.map((id) => `<a class="mp" href="${hrefOf(id)}" ${active === id ? 'aria-current="page"' : ""}>${id === "big3" ? "" : dot(id)}<span>${MGR_NAME[id]}</span><small class="chip-chg" data-live="dayv" data-t="${id}">${liveVal("dayv", id)}</small></a>`).join("")}${compareHref ? `<a class="mp mp-cmp" href="${compareHref}">Compare</a>` : ""}</nav>`;
  }
  /** Simple / Full: one switch for every table, remembered between visits. */
  const densityToggle = () => `<div class="toggles density" role="group" aria-label="Table detail">${[["simple", "Simple"], ["full", "Full"]].map(([k, l]) => `<button type="button" class="chip" data-density="${k}" aria-pressed="${state.density === k}">${l}</button>`).join("")}</div>`;
  function wireDensity(root) {
    root.querySelectorAll("[data-density]").forEach((b) => b.addEventListener("click", () => {
      if (state.density === b.dataset.density) return;
      state.density = b.dataset.density;
      try { localStorage.setItem("mrfink.density", state.density); } catch (e) { /* storage unavailable */ }
      render();
    }));
  }
  function renderNav() {
    const w = worldOf(state.page);
    document.querySelectorAll("#tabbar [data-tb], #worlds [data-tb]").forEach((x) => {
      const items = (WORLDS[x.dataset.tb] || []).filter(([k]) => pageExists(k));
      if (items.length) x.setAttribute("href", items[0][1]);  // a section opens on its first page that exists
      else if (x.dataset.tb === "home") x.setAttribute("href", `#${state.view}`);  // home opens on the manager last chosen
      if (x.dataset.tb === w) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current");
    });
    const html = state.page === "company" ? "" : subNav(w);
    $("chips").innerHTML = html;
    $("subnav").hidden = !html;
  }

  function renderLive() {
    const box = $("live");
    const live = HOSTED && status;
    const checked = (status && status.checkedAt) || D.meta.generatedAt;
    const age = (Date.now() - d0(checked).getTime()) / 60000;
    box.classList.toggle("on", !!live && age < 60);
    box.classList.toggle("stale", !!live && age >= 60);
    const when = ago(checked);
    const at = /\d{4}$/.test(when) ? `on ${when}` : when;
    $("live-text").textContent = live
      ? `${age < 60 ? "Data is current." : "Data may be delayed."} SEC filings were last checked ${at}.`
      : `This is a saved copy of the data. SEC filings are as of ${dateL(checked.slice(0, 10))}.`;
    box.title = live ? "EDGAR is re-read on a schedule; the page updates itself when a manager or company files." : "A saved copy of the data. The hosted version updates itself from EDGAR.";
    document.querySelectorAll("[data-checked]").forEach((n) => { n.textContent = `Checked ${ago(checked)}`; });
  }

  // ---------- search ----------
  function setupSearch() {
    const q = $("q"), box = $("suggest");
    let sel = -1;
    // The longest placeholder that fits the box, so narrow phones never show a cut-off hint.
    const PH = ["Search a stock, or ask a question", "Search or ask", "Search"];
    const fitPh = () => {
      const w = q.clientWidth; if (!w) return;
      const cs = getComputedStyle(q), ctx = (fitPh.c ||= document.createElement("canvas").getContext("2d"));
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const room = w - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 4;
      const he = window.MRFINK_LANG === "he" && window.MRFINK_I18N;
      const shown = (x) => (he && window.MRFINK_I18N.dict[x]) || x;
      const ph = PH.find((x) => ctx.measureText(shown(x)).width <= room) || PH[PH.length - 1];
      if (q.dataset.ph !== ph) { q.dataset.ph = ph; q.setAttribute("placeholder", ph); }
    };
    fitPh(); addEventListener("resize", fitPh);
    if (document.fonts) document.fonts.ready.then(fitPh);
    function results() {
      const t = q.value.trim().toLowerCase();
      const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
      const tn = norm(t);
      const held = (s) => { const v = holder(s.cusip, "big3"); return v ? lastOf(v)[1] : 0; };
      const known = new Set([...Object.values(D.securities).map((s) => s.ticker), ...emergingAll().map((r) => r.ticker)]);
      const extra = Object.entries(D.meta.coNames || {}).filter(([tk]) => !known.has(tk)).map(([tk, name]) => ({ s: { ticker: tk, name }, held: -1 }));
      if (!ETF && !etfFailed) loadEtfs();
      const funds = ETF ? ETF.funds.map((f) => ({ s: { ticker: f.ticker, name: f.name, href: `#etfs/${f.ticker}`, manager: f.manager }, held: -2 })) : [];
      const list = Object.values(D.securities).map((s) => ({ s, held: held(s) }))
        .concat(emergingAll().filter((r) => !D.securities[r.cusip]).map((r) => ({ s: r, held: r.value })), extra, funds)
        .filter(({ s }) => !t || (tn && norm(s.ticker).startsWith(tn)) || niceName(s.name).toLowerCase().includes(t));
      list.sort((a, b) => b.held - a.held);
      return list.slice(0, 8);
    }
    // A question (several words, a question mark, or Hebrew) can also go to Ask, from the same box.
    const askable = () => { const v = q.value.trim(); return v.length > 2 && EXTRA.ask && (/\s/.test(v) || /[?\u0590-\u05ff]/.test(v)); };
    const askRow = (i) => `<a href="#ask" class="ask-row" data-ask role="option" aria-selected="${i === sel}"><span class="tk ask-tk" aria-hidden="true">?</span><span class="nm">Ask Trintel: <b translate="no">${esc(q.value.trim())}</b></span><span class="muted">Ask</span></a>`;
    // A dictionary term that matches what was typed, shown under the stocks with its definition.
    function dictHits() {
      const t = q.value.trim().toLowerCase(), M = window.MRFINK_DICT;
      if (t.length < 2 || !M) return [];
      const he = window.MRFINK_LANG === "he";
      const name = (x) => (he ? x[3] : x[1]);
      const starts = (x) => [x[1], x[3]].some((n) => n.toLowerCase().split(/[\s(]+/).some((w) => w.startsWith(t)) || n.toLowerCase().startsWith(t));
      return M.TERMS.filter(starts).slice(0, 2).map((x) => ({ name: name(x), def: he ? x[4] : x[2], key: x[1], he }));
    }
    const dictRow = (d) => `<a href="#dictionary/${encodeURIComponent(d.name)}" class="dict-row" role="option" translate="no" lang="${d.he ? "he" : "en"}"><span class="tk dict-tk" aria-hidden="true">Aa</span><span class="nm"><b>${esc(d.name)}</b><small>${esc(d.def.length > 110 ? d.def.slice(0, 108).replace(/\s\S*$/, "") + "…" : d.def)}</small></span><span class="muted">${d.he ? "מילון" : "Dictionary"}</span></a>`;
    function draw() {
      const r = results(), ask = askable(), dh = dictHits();
      box.innerHTML = (r.length
        ? r.map(({ s, held }, i) => `<a href="${s.href || `#t-${slugOf(s.ticker)}`}" role="option" aria-selected="${i === sel}">${s.href ? `<span class="tk" style="background:${mColor(s.manager)}">${esc(s.ticker)}</span>` : tkChip(s)}<span class="nm">${esc(niceName(s.name))}</span><span class="muted">${held > 0 ? usd(held) + " held" : held === -2 ? "ETF" : ""}</span></a>`).join("")
        : ask || dh.length ? "" : `<div class="empty">No holding matches “${esc(q.value)}”. Trintel covers the Big Three’s largest company holdings.</div>`)
        + (ask ? askRow(r.length) : "");
      // A dictionary match leads the list, so many matching stocks cannot push it out of view.
      if (dh.length) box.insertAdjacentHTML("afterbegin", dh.map(dictRow).join(""));
      // On a phone the list spans the screen, under the search box.
      box.style.top = matchMedia("(max-width: 700px)").matches ? Math.round(q.getBoundingClientRect().bottom + 6) + "px" : "";
      box.hidden = false;
      q.setAttribute("aria-expanded", "true");
    }
    function goAsk() { pendingAsk = q.value.trim(); q.value = ""; close(); q.blur(); if (location.hash === "#ask") render(); else location.hash = "ask"; }
    function close() { box.hidden = true; sel = -1; q.setAttribute("aria-expanded", "false"); }
    q.addEventListener("focus", draw);
    q.addEventListener("input", () => { sel = -1; draw(); });
    q.addEventListener("keydown", (e) => {
      const r = results();
      const n = r.length + (askable() ? 1 : 0);
      if (e.key === "ArrowDown") { sel = Math.min(n - 1, sel + 1); draw(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      else if (e.key === "Enter" && askable() && (sel === r.length || (sel < 0 && (!r.length || /[?\u0590-\u05ff]/.test(q.value))))) { e.preventDefault(); goAsk(); }
      else if (e.key === "Enter") { const pick = r[Math.max(0, sel)]; if (pick) { location.hash = pick.s.href ? pick.s.href.slice(1) : "t-" + slugOf(pick.s.ticker); q.value = ""; close(); q.blur(); } }
      else if (e.key === "Escape") { close(); q.blur(); }
    });
    box.addEventListener("click", (e) => { if (e.target.closest("[data-ask]")) { e.preventDefault(); goAsk(); return; } q.value = ""; close(); });
    document.addEventListener("click", (e) => { if (!e.target.closest(".search")) close(); });
  }

  // ---------- total AUM: the 13F is only the US-listed-stock part of what each manager runs ----------
  const aumOf = (view) => ((D.meta.aum || {})[view] && D.meta.aum[view].value ? D.meta.aum[view] : null);
  // The headline is the manager's total AUM as it reports it; the 13F (US-listed stocks only, what the
  // chart and tables below are built from) comes under it. Without an AUM figure, the 13F is the headline.
  // The 13F is valued at quarter-end prices; these carry it, and the AUM, to today's.
  function liveNote(v, withAum) {
    const l = live13f(state.view);
    if (!l) return "";
    if (!l.full) return `<p class="figure-note">${esc(`Estimate: the top ${v.rows.length} holdings (${pct(l.covered / l.then, 0, false)} of the 13F) at today’s prices, the other positions at their ${dateL(D.meta.latest)} value.`)}</p>`;
    const idx = D.meta.bench && D.meta.bench.tail ? "Russell 2000" : "S&P 500";
    return `<p class="figure-note"><span>${esc(`Today’s figures: ${pct(l.covered / l.then, 1, false)} of the 13F at live prices, the rest moved with the ${idx}.`)}</span>${withAum ? ` <span>${esc("The AUM adds the change in its stocks since the report date; bonds and cash stay at the reported value.")}</span>` : ""}</p>`;
  }
  function mtmLine(v) {
    if (!live13f(state.view)) return "";
    return `<div class="figure f13"><span class="f13-label">At today’s prices</span><span data-live="mtm13f" data-t="">${mtm13f()}</span></div>${liveNote(v, false)}`;
  }
  function heroFigure(v, t0, t1) {
    const id = state.view, a = aumOf(id);
    if (!a) {
      return `<p class="hero-sub">${esc(`Holdings of U.S.-listed stocks reported on Form 13F, across ${v.positions.toLocaleString("en-US")} securities.`)}</p>
          <div class="figure"><span class="figure-value">${longUnits(usd(t1))}</span></div><p class="figure-delta ${t1 >= t0 ? "txt-up" : "txt-down"}">${esc(rangeSentence(t0, t1))}</p>`;
    }
    const L = (kind, tag = "span", cls = "", long = false) => `<${tag}${cls ? ` class="${cls}"` : ""} data-live="${kind}" data-t="${id}"${long ? " data-long" : ""}>${long ? longUnits(liveVal(kind, id)) : liveVal(kind, id)}</${tag}>`;
    return `<p class="hero-sub">Total assets under management, valued at today’s prices.</p>
          <div class="figure">${L("aum", "span", "figure-value", true)}${L("aumchg")}</div>`;
  }
  /** Everything behind the home figures, on request (ⓘ): how each number is built, the reports, the sources. */
  function homeInfo(v, s, t0, t1, lastFiled) {
    const id = state.view, a = aumOf(id), n = D.meta.periods.length;
    const nd = nextDeadline();
    const L = (kind) => `<span data-live="${kind}" data-t="${id}">${liveVal(kind, id)}</span>`;
    const aumBlock = a ? `<div class="info-block"><h3>Money managed</h3>
        <p class="note">${id === "big3" ? "Everything the three invest for clients: stocks, bonds, cash and more." : `Everything ${esc(MGR_NAME[id])} invests for clients: stocks, bonds, cash and more.`}</p>
        <dl class="kv plain">
          <div><dt>Total today</dt><dd><b>${L("aum")}</b></dd></div>
          <div><dt>Change today</dt><dd>${L("dayv")}</dd></div>
          <div><dt>Share in U.S. stocks</dt><dd>${L("b13fshare")}</dd></div>
          <div><dt>Last reported:</dt><dd>${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener" title="${esc(a.source || "")}">${usd(a.value)}</a>` : usd(a.value)}</dd></div>
        </dl>
        <p class="note">Today’s total adds the move in its stocks since then; bonds and cash stay at the reported value.</p></div>` : "";
    return `<details class="info" id="home-info">
      <summary><span class="info-i" aria-hidden="true">i</span>About these numbers</summary>
      <div class="info-body">
        ${aumBlock}
        <div class="info-block"><h3>U.S. stock portfolio</h3>
          <p class="note">The U.S.-listed stocks in the quarterly 13F report. The chart and table on this page show this portfolio.</p>
          <dl class="kv plain">
            <div><dt>Value today</dt><dd><b>${L("b13f")}</b></dd></div>
            <div><dt>Value on ${dateL(D.meta.latest)}</dt><dd>${usd(s.total)}</dd></div>
            <div><dt>Change since then</dt><dd>${L("b13fchg")}</dd></div>
            <div><dt>Change in ${qlabel(D.meta.latest)}</dt><dd>${signed(s.total / v.totals[n - 2] - 1)}</dd></div>
          </dl>
          <p class="note">${L("covnote")}</p>
          <div class="bridge"><span>Top ${D.meta.topN}, last quarter:</span><span>net buying <b class="${s.flow >= 0 ? "txt-up" : "txt-down"}">${usdS(s.flow)}</b></span><span>price moves <b class="${s.move >= 0 ? "txt-up" : "txt-down"}">${usdS(s.move)}</b></span><span>${s.added} added, ${s.trimmed} trimmed</span></div>
          <div class="bridge"><span>Top ${D.meta.topN} at today’s prices:</span><span data-live="mtm" data-t="">${mtm()}</span></div>
          ${mtmLine(v)}
        </div>
        <div class="info-block"><h3>Reports</h3>
          <dl class="kv plain">
            <div><dt>Holdings as of</dt><dd>${dateL(D.meta.latest)}</dd></div>
            <div><dt>Filed on</dt><dd>${dateL(lastFiled)}</dd></div>
            <div><dt>Next report (${qlabel(nd.period)})</dt><dd>${dateL(nd.due)}</dd></div>
            <div><dt>Securities held</dt><dd>${v.positions.toLocaleString("en-US")}</dd></div>
          </dl>
          <p class="note">Form 13F covers only U.S.-listed stocks. Bonds, non-U.S. stocks, cash and private funds are not included. The chart and tables below are drawn from Form 13F.</p>
        </div>
        <div class="info-block wide"><h3>About this data</h3>${aboutList()}</div>
      </div>
    </details>`;
  }
  // ---------- rail cards ----------
  function feedTitle(e) {
    if (e.kind === "13f") return [`${MGR_NAME[e.manager]} ${e.form.startsWith("13F-NT") ? "notice: reported by affiliates" : "holdings for " + qlabel(e.period)}`, e.entity];
    if (e.kind === "13g") {
      // Vanguard files some 13Gs per adviser (Vanguard Capital Management): that is one part of the firm, not its whole stake.
      const parent = !e.entity || /^(blackrock,? inc|the vanguard group|vanguard group|state street corp)/i.test(e.entity);
      const who = parent ? MGR_NAME[e.manager] : niceName(e.entity);
      const when = e.form.includes("13D") ? "13D, active stake" : "as of " + dateL(e.eventDate);
      return [`${who} owns ${pct(e.percent, 2, false)} of ${e.tickers[0]}`, parent ? when : `One ${MGR_NAME[e.manager]} adviser, not the whole firm · ${when}`];
    }
    if (e.kind === "8k") return [`${e.tickers.join(" / ")}: ${(e.labels || []).join(", ") || "current report"}`, e.pr ? e.pr.title : `${niceName(e.entity)} · ${e.form}`, !!e.pr];
    if (e.kind === "nport") return [`${e.fund} portfolio as of ${dateL(e.period)}`, `${e.entity}${e.netAssets ? " · " + usd(e.netAssets) + " net assets" : ""}`];
    return [`${e.tickers.join(" / ")} ${e.form.startsWith("10-K") ? "annual report" : "quarterly report"}`, `${niceName(e.entity)} · period ended ${dateL(e.period)}`];
  }
  function feedCard(ticker = null) {
    let items = D.feed || [];
    if (ticker) {
      // Names outside the feed carry their own recent filings (data/co/); merged without duplicates.
      const own = (bySlug(slugOf(ticker)) || {}).filings || [];
      const seen = new Set();
      items = items.filter((e) => (e.tickers || []).includes(ticker)).concat(own)
        .filter((e) => !seen.has(e.accession) && seen.add(e.accession))
        .sort((a, b) => (a.accepted < b.accepted ? 1 : -1));
    }
    else if (state.feedTab !== "all") items = items.filter((e) => e.kind === state.feedTab);
    const shown = items.slice(0, state.feedMore ? 30 : 7);
    const badge = (e) => `<span class="badge ${e.kind === "13f" || e.kind === "nport" ? "f13f" : e.kind === "13g" || (e.kind === "8k" && e.key) ? "f13g" : "frep"}">${esc(e.form.replace("SCHEDULE ", "").replace("SC ", "").replace("NPORT-P", "N-PORT"))}</span>`;
    const rows = shown.map((e) => {
      const [a, b, asFiled] = feedTitle(e);
      return `<a href="${e.url}" target="_blank" rel="noopener">${badge(e)}<span class="nm"><b>${esc(a)}</b><small${asFiled ? ' translate="no" class="pr-t"' : ""}>${esc(b)}</small></span><span class="rt muted">${ago(e.accepted)}</span></a>`;
    }).join("") || `<div class="item"><span></span><span class="nm"><small>No filings in the past year.</small></span><span></span></div>`;
    const tabs = ticker ? "" : `<div class="tabs" role="group" aria-label="Filing type">${[["all", "All"], ["13f", "13F"], ["13g", "13G/D"], ["nport", "N-PORT"], ["8k", "8-K"], ["report", "10-Q/K"]].map(([k, l]) => `<button type="button" class="tab" data-feed="${k}" aria-pressed="${state.feedTab === k}">${l}</button>`).join("")}</div>`;
    return `<section class="card" aria-labelledby="feed-h">
      <div class="card-head"><h2 id="feed-h">${ticker ? "Recent filings" : "Latest SEC filings"}</h2><span class="feed-meta" data-checked></span></div>
      ${tabs}<div class="list wrap">${rows}</div>
      ${items.length > 7 ? `<button type="button" class="more" data-more>${state.feedMore ? "Show fewer" : `Show ${Math.min(30, items.length) - 7} more filings`}</button>` : ""}
    </section>`;
  }
  // ---------- news (pipeline/news.py: company press releases from 8-Ks, Finnhub headlines) ----------
  let NEWS = null, newsLoad = null;
  function needNews() {
    if (NEWS) return true;
    if (!newsLoad) newsLoad = fetch("data/news.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((d) => { NEWS = d || { market: [], companies: {} }; if (["home", "company"].includes(state.page)) render(); });
    return false;
  }
  const isoOf = (t) => new Date(t * 1000).toISOString();
  const newsRow = (n) => `<a href="${esc(n.u)}" target="_blank" rel="noopener"><span class="badge ${n.own ? "f13g" : "fnews"}">${n.own ? "8-K" : "News"}</span><span class="nm"><b translate="no">${esc(n.h)}</b><small${n.own ? "" : ' translate="no"'}>${esc(n.src)}</small></span><span class="rt muted">${ago(n.iso)}</span></a>`;
  /** A company's news: its own press releases (from its 8-Ks) and third-party headlines, newest first. */
  function newsCard(ticker) {
    const filings = ((D.feed || []).filter((e) => (e.tickers || []).includes(ticker))).concat((bySlug(slugOf(ticker)) || {}).filings || []);
    const seen = new Set();
    const own = filings.filter((e) => e.pr && !seen.has(e.accession) && seen.add(e.accession))
      .map((e) => ({ h: e.pr.title, u: e.pr.url, src: "Company release", iso: e.accepted, own: true }));
    const loaded = needNews();
    const fh = loaded ? (((NEWS.companies || {})[ticker] || {}).items || []).map((i) => ({ h: i.h, u: i.u, src: i.s, iso: isoOf(i.t) })) : [];
    const all = own.concat(fh).sort((a, b) => (a.iso < b.iso ? 1 : -1));
    // The company's own latest announcement always shows, even behind newer media headlines.
    const items = own.length && !all.slice(0, 6).some((n) => n.own) && !state.newsMore ? [own[0]].concat(all.filter((n) => n !== own[0]).slice(0, 5)) : all.slice(0, state.newsMore ? 16 : 6);
    const total = own.length + fh.length;
    if (!total && loaded) return "";
    return `<section class="card" aria-labelledby="news-h">
      <div class="card-head"><h2 id="news-h">News</h2><span class="feed-meta">${fh.length ? "Finnhub · SEC EDGAR" : "SEC EDGAR"}</span></div>
      <div class="list wrap">${items.map(newsRow).join("") || '<div class="item"><span></span><span class="nm"><small>Loading news…</small></span><span></span></div>'}</div>
      ${total > 6 ? `<button type="button" class="more" data-news-more>${state.newsMore ? "Show fewer" : `Show ${Math.min(16, total) - 6} more`}</button>` : ""}
    </section>`;
  }
  /** Market headlines on the home page. */
  function marketNewsCard() {
    if (!needNews()) return "";
    const items = (NEWS.market || []).slice(0, 6).map((i) => ({ h: i.h, u: i.u, src: i.s, iso: isoOf(i.t) }));
    if (!items.length) return "";
    return `<section class="card" aria-labelledby="mnews-h">
      <div class="card-head"><h2 id="mnews-h">Market news</h2><span class="feed-meta">Finnhub</span></div>
      <div class="list wrap">${items.map(newsRow).join("")}</div>
    </section>`;
  }
  function wireCommon(root) {
    root.querySelectorAll("[data-news-more]").forEach((b) => b.addEventListener("click", () => { state.newsMore = !state.newsMore; render(); }));
    root.querySelectorAll("[data-feed]").forEach((b) => b.addEventListener("click", () => { state.feedTab = b.dataset.feed; state.feedMore = false; render(); }));
    root.querySelectorAll("[data-more]").forEach((b) => b.addEventListener("click", () => { state.feedMore = !state.feedMore; render(); }));
    root.querySelectorAll("[data-range]").forEach((b) => b.addEventListener("click", () => { state.range = b.dataset.range; render(); }));
  }
  function nextDeadline() {
    const [y, m] = D.meta.latest.split("-").map(Number);
    const end = new Date(Date.UTC(y, m + 3, 0));
    return { period: end.toISOString().slice(0, 10), due: new Date(end.getTime() + 45 * 86400000).toISOString().slice(0, 10) };
  }
  const pxRangeBar = (extra = "") => `<div class="rangebar"><div class="ranges" role="group" aria-label="Price range">${PX_RANGES.map(([k]) => `<button type="button" class="range" data-pxrange="${k}" aria-pressed="${state.pxRange === k}">${k}</button>`).join("")}</div>${extra}</div>`;
  const rangeBar = (extra = "") => `<div class="rangebar"><div class="ranges" role="group" aria-label="Time range">${RANGES.map(([k]) => `<button type="button" class="range" data-range="${k}" aria-pressed="${state.range === k}">${k}</button>`).join("")}</div>${extra}</div>`;

  // ---------- home ----------
  function stats(v) {
    const rows = v.rows;
    const total = v.totals[v.totals.length - 1];
    const top = rows.reduce((a, r) => a + r.value, 0);
    const flow = rows.reduce((a, r) => a + (r.qoq ? r.qoq.trade : 0), 0);
    const move = rows.reduce((a, r) => a + (r.qoq ? r.qoq.priceEffect : 0), 0);
    const added = rows.filter((r) => r.qoq && ["added", "new"].includes(r.qoq.status)).length;
    const trimmed = rows.filter((r) => r.qoq && ["trimmed", "exited"].includes(r.qoq.status)).length;
    const stakes = rows.map((r) => r.ownership).filter((x) => x != null).sort((a, b) => a - b);
    return { total, top, flow, move, added, trimmed, median: stakes.length ? stakes[Math.floor(stakes.length / 2)] : null };
  }

  // ---------- 13F season: a new quarter arriving manager by manager ----------
  function seasonBanner(v) {
    const Qs = D.meta.quarters || {};
    const lines = MGRS.map((id) => {
      const q = Qs[id];
      if (!q) return null;
      const early = D.views[id].early;
      if (early) return { id, text: `<b>${MGR_NAME[id]}</b> filed ${early.label} on ${dateL(early.filed)}`, done: true };
      if (q.progress) return { id, text: `<b>${MGR_NAME[id]}</b> ${q.progress.filed.length} of ${q.progress.filed.length + q.progress.pending.length} filing entities so far`, done: false };
      return null;
    }).filter(Boolean);
    if (!lines.length) return "";
    const nextQ = (D.views[lines[0].id].early || {}).label || qlabel(Qs[lines[0].id].progress.period);
    if (state.view === "big3") {
      return `<div class="season"><span><b>${nextQ} 13F season:</b> ${lines.map((l) => `<a href="#${l.id}">${l.text}</a>`).join(" · ")}. The tables stay at ${qlabel(D.meta.latest)} until all three have filed, so every view compares the same quarter.</span></div>`;
    }
    const mine = lines.find((l) => l.id === state.view);
    if (!mine) return "";
    const q = Qs[state.view];
    if (v.early) {
      return `<div class="season"><span>${mine.text}. The main table stays at ${qlabel(D.meta.latest)} until the other managers file.</span><button type="button" class="btn primary" id="toggle-early">${state.early ? "Hide" : "Show"} ${v.early.label} holdings</button></div>`;
    }
    return `<div class="season"><span>${mine.text} for ${qlabel(q.progress.period)}. It moves to the new quarter when every entity has reported${q.progress.pending.length ? ` (waiting for ${esc(q.progress.pending.slice(0, 3).join(", "))}${q.progress.pending.length > 3 ? "…" : ""})` : ""}.</span></div>`;
  }
  /** Passive or active (pipeline/style.py): a change in shares against the quarter's flow baseline,
   *  the value-weighted median change across the manager's whole 13F book. */
  function styleOf(dPct, status, base) {
    if (status === "new" || status === "exited" || base == null || dPct == null) return null;
    const x = (1 + dPct) / (1 + base) - 1;
    return { kind: Math.abs(x) <= 0.02 ? "flows" : x > 0 ? "more" : "less", excess: x };
  }
  function styleTag(st, base) {
    if (!st || !st.kind || st.kind === "new" || st.kind === "exit") return "";
    const label = { flows: "With the flows", more: "Above the flows", less: "Below the flows" }[st.kind];
    const tip = st.kind === "flows" ? `Moved with the money flowing in or out of its index funds: shares changed about as much as across the whole book (${signed(base).replace(/<[^>]+>/g, "")})`
      : `Shares changed ${pp(st.excess).replace(/ pp$/, " points")} ${st.kind === "more" ? "more" : "less"} than across the whole book (${signed(base).replace(/<[^>]+>/g, "")}): an index weight change or an active decision`;
    return `<span class="sty sty-${st.kind}" title="${esc(tip)}">${label}</span>`;
  }
  /** Largest net buys or sells across the whole book (pipeline/movers.py), linked where a page exists. */
  function wholeBookMoves(v) {
    const list = v.moves[state.movers].slice(0, state.movesMore ? 25 : 8);
    if (!list.length) return '<div class="item"><span></span><span class="nm"><small>None this quarter.</small></span><span></span></div>';
    return list.map((r) => {
      const sl = slugOf(r.ticker);
      const href = coPage(r.ticker) ? `#t-${sl}` : null;
      const tag = r.status === "new" ? '<span class="act new">New</span>' : r.status === "exited" ? '<span class="act out">Sold out</span>'
        : r.status === "converted" ? '<span class="act" title="Net of the listing it replaced (for example ADR to ordinary shares)">Listing change</span>' : pill(r.dSharesPct, { sm: true }) + styleTag(r.style, v.flowBase);
      const inner = `${tkChip(r)}<span class="nm"><b>${esc(niceName(r.name))}</b><small>${numS(r.dShares)} shares</small></span><span class="rt"><b class="${r.flow >= 0 ? "txt-up" : "txt-down"}">${usdS(r.flow)}</b>${tag}</span>`;
      return href ? `<a href="${href}">${inner}</a>` : `<div class="item">${inner}</div>`;
    }).join("");
  }
  function earlySection(v) {
    const e = v.early;
    const t0 = v.totals[v.totals.length - 1];
    const link = (r) => (coPage(r.ticker) ? `#t-${slugOf(r.ticker)}` : null);
    const body = e.rows.map((r) => {
      const href = link(r);
      const mv = r.prevRank ? r.prevRank - r.rank : null;
      const rk = `${r.rank}${mv == null ? '<small class="txt-up">new</small>' : mv > 0 ? `<small class="txt-up">▲${mv}</small>` : mv < 0 ? `<small class="txt-down">▼${-mv}</small>` : ""}`;
      const co = `${tkChip(r)}<span class="co-nm"><b>${esc(niceName(r.name))}</b></span>`;
      return `<tr><td><span class="rk">${rk}</span></td><td class="l fz fz-em">${href ? `<a class="co" href="${href}">${co}</a>` : `<span class="co">${co}</span>`}</td>
        <td><b class="v">${usd(r.value)}</b></td><td>${r.prevValue == null ? "—" : usd(r.prevValue)}</td>
        <td>${r.dSharesPct == null ? '<span class="act new">New</span>' : pill(r.dSharesPct, { sm: true })}${r.split ? ` <small class="muted" title="Share counts adjusted for a ${r.split >= 1 ? r.split + "-for-1 split" : "1-for-" + Math.round(1 / r.split) + " reverse split"}">split-adj.</small>` : ""}</td></tr>`;
    }).join("");
    return `<section class="section early" aria-labelledby="early-h">
      <div class="section-head"><div><h2 id="early-h">${esc(v.name)} ${e.label}: top ${e.rows.length}</h2>
        <p class="note">Filed ${dateL(e.filed)} · book ${usd(e.total)} (${pill(e.total / t0 - 1, { sm: true })} vs ${qlabel(D.meta.latest)}) · ${e.positions.toLocaleString("en-US")} securities · changes against ${esc(v.name)}’s own ${qlabel(D.meta.latest)} filing</p></div></div>
      <div class="table-scroll"><table class="tbl"><thead><tr><th scope="col">#</th><th scope="col" class="l fz fz-em">Company</th><th scope="col">${e.label} value</th><th scope="col">${qlabel(D.meta.latest)} value</th><th scope="col">Shares QoQ</th></tr></thead><tbody>${body}</tbody></table></div>
      <p class="foot">Sources: ${e.sources.map((x) => `<a href="${x.url}" target="_blank" rel="noopener">${esc(x.entity)} ${esc(x.form)}</a>`).join(", ")}</p>
    </section>`;
  }

  function renderHome() {
    const v = view();
    const s = stats(v);
    const per = D.meta.periods;
    const n = per.length;
    const i0 = rangeStart(n);
    const t0 = v.totals[i0], t1 = v.totals[n - 1];
    const lastFiled = v.sources.map((x) => x.filed).sort().pop();
    const nd = nextDeadline();
    const daysToDue = Math.ceil((d0(nd.due) - Date.now()) / 86400000);
    const KV = (kind) => `<span data-live="${kind}" data-t="${state.view}">${liveVal(kind, state.view)}</span>`;
    const toggles = state.view === "big3"
      ? `<div class="toggles" role="group" aria-label="Chart series">${[["combined", "Combined"], ["managers", "By manager"]].map(([k, l]) => `<button type="button" class="chip" data-home-mode="${k}" aria-pressed="${state.homeMode === k}">${l}</button>`).join("")}</div>`
      : "";
    // Three things to know: the largest buy and sale, where the buying went, how concentrated the book is.
    const bf = briefFacts(v, state.view);
    const things = [bf.buysell, bf.sectors, bf.top10, bf.portfolio].filter(Boolean).slice(0, 3);
    const simple = state.density === "simple";
    const kpis = [
      [tm("U.S. stock portfolio", "13F (Form 13F-HR)"), `<b>${KV("b13f")}</b>`, "Form 13F, at today’s prices"],
      [tm("Typical stake", "Stake (ownership)"), pct(s.median, 1, false), `in a top‑${D.meta.topN} company`],
      [tm(`Net buying, top ${D.meta.topN}`, "Net buying (net flow)"), `<span class="${s.flow >= 0 ? "txt-up" : "txt-down"}">${usdS(s.flow)}</span>`, qlabel(D.meta.latest)],
      [tm(`Next report (${qlabel(nd.period)})`, "Filing lag"), dateL(nd.due), daysToDue > 0 ? `in ${daysToDue} days` : "due now, watching EDGAR"],
    ];

    $("app").innerHTML = `
      <div class="main">
        <div class="panel hero-panel">
        <div class="hero">
          ${mgrPicker(state.view, (id) => `#${id}`, "#analytics/big3/managers")}
          <h1>${state.view === "big3" ? "BlackRock, Vanguard and State Street" : esc(v.name)}</h1>
          ${heroFigure(v, t0, t1)}
        </div>
        <div class="kpis home-kpis">${kpis.map(([l, val, sub]) => `<div class="kpi"><span class="kl">${l}</span><span class="kv2">${val}</span><span class="ks">${sub}</span></div>`).join("")}</div>
        </div>
        ${seasonBanner(v)}
        ${v.early && state.early ? earlySection(v) : ""}
        <section class="section things" aria-labelledby="things-h">
          <div class="section-head"><div><h2 id="things-h">3 things to know</h2><p class="note">${qlabel(D.meta.latest)} 13F · ${esc(MGR_NAME[state.view])}</p></div><a class="linkbtn" href="#analytics/${state.view}">Full brief</a></div>
          <ul class="brief">${things.join("")}</ul>
        </section>
        <div class="panel chart-panel">
        <div class="chart-block">
          ${rangeBar(toggles)}
          ${state.view === "big3" && state.homeMode === "managers" ? `<div class="legend">${MGRS.map((id) => `<span><i style="background:${mColor(id)}"></i>${MGR_NAME[id]}</span>`).join("")}</div>` : ""}
          <div class="chart" id="home-chart"></div>
        </div>
        </div>
        <section class="section" aria-labelledby="hold-h">
          <div class="section-head">
            <div><h2 id="hold-h">${simple && !state.homeAll ? "Top 10 company holdings" : `Top ${D.meta.topN} company holdings`}</h2><p class="note">Operating companies only (ETFs and funds excluded), ranked by market value on ${dateL(D.meta.latest)}</p></div>
            <div class="tools">${densityToggle()}${simple ? "" : `<label class="filter"><span class="sr">Filter holdings</span><input id="filter" type="search" placeholder="Filter by ticker, name, sector" value="${esc(state.filter)}"></label><span class="count" id="count"></span>`}${exportBtn("export-home")}</div>
          </div>
          ${simple ? "" : `<div class="tabs" role="group" aria-label="Table view">${[["overview", "Overview"], ["analytics", "Analytics"], ["fundamentals", "Fundamentals"]].map(([k, l]) => `<button type="button" class="tab" data-tab="${k}" aria-pressed="${state.tab === k}">${l}</button>`).join("")}</div>`}
          <div class="table-scroll"><table class="tbl" id="tbl"></table></div>
          ${simple ? `<button type="button" class="more" id="home-all">${state.homeAll ? "Show top 10" : `Show all ${v.rows.length}`}</button>` : ""}
          <p class="foot" id="foot"></p>
        </section>
        ${homeInfo(v, s, t0, t1, lastFiled)}
      </div>
      <aside class="rail" aria-label="Latest">
        ${feedCard()}
        ${marketNewsCard()}
      </aside>`;

    const dates = per.slice(i0);
    const series = state.view === "big3" && state.homeMode === "managers"
      ? MGRS.map((id) => ({ name: MGR_NAME[id], color: mColor(id), values: D.views[id].totals.slice(i0) }))
      : [{ name: "13F book value", color: t1 >= t0 ? "var(--pos-line)" : "var(--neg-line)", values: v.totals.slice(i0) }];
    lineChart($("home-chart"), { series, dates, height: 300 });
    renderTable();

    const app = $("app");
    wireCommon(app);
    wireDensity(app);
    app.querySelectorAll("[data-home-mode]").forEach((b) => b.addEventListener("click", () => { state.homeMode = b.dataset.homeMode; render(); }));
    app.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
      state.tab = b.dataset.tab;
      state.sort = { key: "rank", dir: 1 };
      app.querySelectorAll("[data-tab]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      try { localStorage.setItem("mrfink.tab", state.tab); } catch (e) { /* storage unavailable */ }
      renderTable();
    }));
    $("filter")?.addEventListener("input", (e) => { state.filter = e.target.value; renderTable(); });
    $("home-all")?.addEventListener("click", () => { state.homeAll = !state.homeAll; render(); if (!state.homeAll) $("hold-h")?.scrollIntoView({ block: "start" }); });
    $("export-home").addEventListener("click", exportHome);
    $("toggle-early")?.addEventListener("click", () => { state.early = !state.early; render(); if (state.early) $("early-h")?.scrollIntoView({ behavior: "smooth", block: "start" }); });
  }

  function heatClass(values, v) {
    const sorted = values.filter((x) => x != null).sort((a, b) => a - b);
    if (sorted.length < 4) return "heat";
    const p = sorted.findIndex((x) => x >= v) / (sorted.length - 1);
    const lvl = Math.min(4, Math.floor(p * 5));
    return lvl ? "heat heat-" + lvl : "heat";
  }

  function columns() {
    const big3 = state.view === "big3";
    const total = view().totals[D.meta.periods.length - 1];
    const f = (r) => sec(r.cusip).fundamentals || {};
    const head = [
      { key: "rank", label: "#", cls: "fz fz-0", get: (r) => r.rank, render: (r) => {
        const d = r.prevRank ? r.prevRank - r.rank : null;
        const mv = d == null ? '<small class="txt-up">new</small>' : d > 0 ? `<small class="txt-up" title="Up ${d} places">▲${d}</small>` : d < 0 ? `<small class="txt-down" title="Down ${-d} places">▼${-d}</small>` : "";
        return `<span class="rk">${r.rank}${mv}</span>`;
      } },
      { key: "ticker", label: "Company", cls: "l fz fz-1", get: (r) => sec(r.cusip).ticker, render: (r) => {
        const s = sec(r.cusip);
        const cls = /CL(ASS)?\s*[A-C]\b|CAP STK CL/i.test(s.classTitle) ? " · " + esc(s.classTitle.replace(/^CAP STK /, "").replace(/^CL/, "Class")) : "";
        return `<a class="co" href="#t-${slugOf(s.ticker)}">${tkChip(s)}<span class="co-nm"><b>${esc(niceName(s.name))}</b><small>${esc(s.sector || "")}${cls}</small></span></a>`;
      } },
      { key: "value", label: "Value today", get: (r) => heldNow(sec(r.cusip).ticker, r.shares) || r.value, render: (r) => `<b class="v">${live("val", sec(r.cusip).ticker, r.shares)}</b>` },
    ];
    if (state.density === "simple") {
      // Five columns: company (price and today's move under the name), value, weight, stake, the quarter's move in dollars.
      const tk = (r) => sec(r.cusip).ticker;
      const maxW = Math.max(...view().rows.map((r) => r.value));
      return [
        { key: "ticker", label: "Company", cls: "l c-co", get: (r) => tk(r), render: (r) => {
          const s = sec(r.cusip);
          return `<a class="co" href="#t-${slugOf(s.ticker)}">${tkChip(s)}<span class="co-nm"><b>${esc(niceName(s.name))}</b><small class="px-line">${live("px", s.ticker)} ${live("pill", s.ticker)}</small></span></a>`;
        } },
        { key: "now", label: "Value today", cls: "c-val", get: (r) => heldNow(tk(r), r.shares) || r.value, render: (r) => `<b class="v">${live("val", tk(r), r.shares)}</b>` },
        { key: "weight", label: "% of book", cls: "hide-sm", get: (r) => r.value / total, render: (r) => `${pct(r.value / total, 2, false)}<span class="wbar"><i style="width:${(r.value / maxW) * 100}%"></i></span>` },
        { key: "own", label: big3 ? "Combined stake" : "Stake", cls: "c-own", get: (r) => r.ownership, render: (r) => `<span class="cell-l">${big3 ? "Combined stake" : "Stake"}</span> ${r.ownership == null ? '<span class="na">n/a</span>' : pct(r.ownership, 1, false)}` },
        { key: "flow", label: "Last quarter", cls: "c-q", get: (r) => r.qoq && r.qoq.trade, render: (r) => (r.qoq ? qMove(r.qoq) : "—") },
      ];
    }
    if (state.tab === "overview") {
      const tk = (r) => sec(r.cusip).ticker;
      head[2] = { key: "value", label: "Value", get: (r) => r.value, render: (r) => `<b class="v">${usd(r.value)}</b>` };
      head.splice(2, 0,
        { key: "px", label: "Price", get: (r) => pxOf(tk(r)), render: (r) => live("px", tk(r)) },
        { key: "day", label: "Today", get: (r) => dayChg(tk(r)), render: (r) => live("pill", tk(r)) });
      head[4].label = "13F value";
      head.splice(5, 0, { key: "now", label: "Value today", get: (r) => heldNow(tk(r), r.shares), render: (r) => `<b class="v">${live("val", tk(r), r.shares)}</b>` });
      const maxW = Math.max(...view().rows.map((r) => r.value));
      return [...head,
        { key: "weight", label: "% of book", get: (r) => r.value / total, render: (r) => `${pct(r.value / total, 2, false)}<span class="wbar"><i style="width:${(r.value / maxW) * 100}%"></i></span>` },
        { key: "own", label: big3 ? "Combined stake" : "Stake", get: (r) => r.ownership, render: (r) => (r.ownership == null ? '<span class="na">n/a</span>' : pct(r.ownership, 1, false)) },
        { key: "qoq", label: "QoQ shares", get: (r) => r.qoq && r.qoq.dSharesPct, render: (r) => (r.qoq ? (r.qoq.status === "new" ? '<span class="act new">New</span>' : pill(r.qoq.dSharesPct, { sm: true })) : "—") },
        { key: "flow", label: "QoQ net flow", get: (r) => r.qoq && r.qoq.trade, render: (r) => (r.qoq ? signed(r.qoq.trade, usdS, 5e5) : "—") },
        { key: "style", label: "Passive or active", get: (r) => (r.style && r.style.excess != null ? r.style.excess : null), render: (r) => styleTag(r.style, view().flowBase) || "—" },
        ...(big3 ? [{ key: "mix", label: "By manager", sortable: false, render: (r) => `<span class="mix" data-mix="${r.cusip}" aria-label="${MGRS.map((id) => `${MGR_NAME[id]} ${usd(r.byManager[id].value)}`).join(", ")}">${MGRS.map((id) => `<i style="width:${(r.byManager[id].value / r.value) * 100}%;background:${mColor(id)}"></i>`).join("")}</span>` }] : []),
        ...(big3 ? [] : [{ key: "trend", label: "Value, 3Y", sortable: false, render: (r) => spark((holder(r.cusip, state.view)?.series || []).slice(-13).map((x) => x[1]), r.yoy && r.yoy.dValuePct < 0 ? "var(--neg-line)" : "var(--pos-line)") }]),
      ];
    }
    if (state.tab === "analytics") {
      return [...head,
        { key: "act", group: "q", label: "Action", sep: true, get: (r) => r.qoq && r.qoq.dSharesPct, render: (r) => (r.qoq ? `<span class="act ${r.qoq.status}">${r.qoq.status[0].toUpperCase() + r.qoq.status.slice(1)}</span>` : "—") },
        { key: "qSh", group: "q", label: "Δ shares %", get: (r) => r.qoq && r.qoq.dSharesPct, render: (r) => (r.qoq ? signed(r.qoq.dSharesPct) : "—") },
        { key: "qShN", group: "q", label: "Δ shares", get: (r) => r.qoq && r.qoq.dShares, render: (r) => (r.qoq ? signed(r.qoq.dShares, numS, 0.5) : "—") },
        { key: "qFlow", group: "q", label: "Net flow", get: (r) => r.qoq && r.qoq.trade, render: (r) => (r.qoq ? signed(r.qoq.trade, usdS, 5e5) : "—") },
        { key: "qPx", group: "q", label: "Price", get: (r) => r.qoq && r.qoq.priceChg, render: (r) => (r.qoq ? signed(r.qoq.priceChg) : "—") },
        { key: "ySh", group: "y", label: "Δ shares %", sep: true, get: (r) => r.yoy && r.yoy.dSharesPct, render: (r) => (r.yoy ? signed(r.yoy.dSharesPct) : "—") },
        { key: "yVal", group: "y", label: "Δ value", get: (r) => r.yoy && r.yoy.dValuePct, render: (r) => (r.yoy ? signed(r.yoy.dValuePct) : "—") },
        { key: "yPx", group: "y", label: "Price return", get: (r) => r.yoy && r.yoy.priceChg, render: (r) => (r.yoy ? signed(r.yoy.priceChg) : "—") },
        { key: "iP", group: "i", label: "From", sep: true, get: (r) => r.inception.period, render: (r) => `${qshort(r.inception.period)}${r.inception.atWindowStart ? "<sup>*</sup>" : ""}` },
        { key: "iSh", group: "i", label: "Δ shares %", get: (r) => r.inception.dSharesPct, render: (r) => signed(r.inception.dSharesPct) },
        { key: "iPx", group: "i", label: "Price return", get: (r) => r.inception.priceReturn, render: (r) => signed(r.inception.priceReturn) },
        { key: "iC", group: "i", label: "Price CAGR", get: (r) => r.inception.cagr, render: (r) => signed(r.inception.cagr) },
      ];
    }
    const rows = view().rows;
    const all = (k) => rows.map((r) => f(r)[k]);
    const heat = (k, sgn) => (r) => { const v = f(r)[k]; return v == null ? '<span class="na">n.m.</span>' : `<span class="${heatClass(all(k), v)}">${pct(v, 1, sgn)}</span>`; };
    return [...head,
      { key: "mcap", label: "Market cap", get: (r) => mcapOf(sec(r.cusip).ticker, f(r).sharesOutstanding, f(r).sharesAsOf) || f(r).marketCap, render: (r) => (f(r).sharesOutstanding ? live("mcap", sec(r.cusip).ticker) : '<span class="na">n/a</span>') },
      { key: "rev", label: "Revenue TTM", sep: true, get: (r) => f(r).revenueTTM, render: (r) => usd(f(r).revenueTTM) },
      { key: "revG", label: "Rev. growth", get: (r) => f(r).revenueGrowth, render: heat("revenueGrowth", true) },
      { key: "epsG", label: "EPS growth", get: (r) => f(r).epsGrowth, render: heat("epsGrowth", true) },
      { key: "gm", label: "Gross margin", sep: true, get: (r) => f(r).grossMargin, render: heat("grossMargin", false) },
      { key: "om", label: "Op. margin", get: (r) => f(r).operatingMargin, render: heat("operatingMargin", false) },
      { key: "nm", label: "Net margin", get: (r) => f(r).netMargin, render: heat("netMargin", false) },
      { key: "roe", label: "ROE", get: (r) => f(r).roe, render: heat("roe", false) },
      { key: "pe", label: "P/E", sep: true, get: (r) => f(r).pe, render: (r) => (f(r).pe == null ? mult(null) : live("pe", sec(r.cusip).ticker)) },
      { key: "ps", label: "P/S", get: (r) => f(r).ps, render: (r) => live("ps", sec(r.cusip).ticker) },
      { key: "fcfy", label: "FCF yield", get: (r) => f(r).fcfYield, render: (r) => live("fcfy", sec(r.cusip).ticker) },
      { key: "asof", label: "Results to", get: (r) => f(r).asOf, render: (r) => `<span class="muted">${f(r).asOf ? dateL(f(r).asOf) : "—"}</span>` },
    ];
  }

  /** The holdings table's rows as shown: filtered and sorted. */
  function homeSorted() {
    const cols = columns();
    const q = state.density === "simple" ? "" : state.filter.trim().toLowerCase();  // the filter box is part of Full
    const rows = view().rows.filter((r) => {
      if (!q) return true;
      const s = sec(r.cusip);
      return [s.ticker, niceName(s.name), s.sector, s.industry].some((x) => (x || "").toLowerCase().includes(q));
    });
    const col = cols.find((c) => c.key === state.sort.key) || (state.sort.key === "rank" ? { get: (r) => r.rank } : cols[0]);
    return rows.slice().sort((a, b) => {
      const x = col.get(a), y = col.get(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * state.sort.dir;
    });
  }
  function renderTable() {
    const cols = columns();
    const v = view();
    const simple = state.density === "simple";
    const sorted = homeSorted();
    const rows = simple && !state.homeAll ? sorted.slice(0, 10) : sorted;
    const groups = { q: "Quarter over quarter", y: "Year over year", i: "Since first held" };
    let grp = "";
    if (cols.some((c) => c.group)) {
      const cells = [];
      for (let i = 0; i < cols.length;) {
        const g = cols[i].group;
        let span = 1;
        while (g && i + span < cols.length && cols[i + span].group === g) span++;
        cells.push(g ? `<th colspan="${span}" class="sep" scope="colgroup"><span>${groups[g]}</span></th>` : `<th class="blank ${cols[i].cls || ""}"></th>`);
        i += span;
      }
      grp = `<tr class="grp">${cells.join("")}</tr>`;
    }
    const thead = `<thead>${grp}<tr>${cols.map((c) => {
      const sorted = state.sort.key === c.key;
      const aria = sorted ? ` aria-sort="${state.sort.dir > 0 ? "ascending" : "descending"}"` : "";
      const inner = c.sortable === false ? c.label : `<button type="button" data-sort="${c.key}">${c.label}${sorted ? (state.sort.dir > 0 ? " ↑" : " ↓") : ""}</button>`;
      return `<th scope="col" class="${c.cls || ""}${c.sep ? " sep" : ""}"${aria}>${inner}</th>`;
    }).join("")}</tr></thead>`;
    const tbody = !rows.length ? `<tbody><tr><td colspan="${cols.length}" class="l na" style="height:64px">No holding matches “${esc(state.filter)}”.</td></tr></tbody>` : `<tbody>${rows.map((r) => `<tr data-slug="${slugOf(sec(r.cusip).ticker)}">${cols.map((c) => `<td class="${c.cls || ""}${c.sep ? " sep" : ""}">${c.render(r)}</td>`).join("")}</tr>`).join("")}</tbody>`;
    const t = $("tbl");
    t.classList.toggle("grouped", !!grp);
    t.classList.toggle("simple", simple);
    t.innerHTML = thead + tbody;
    t.style.minWidth = simple ? "" : state.tab === "overview" ? "1040px" : "1240px";
    if ($("count")) $("count").textContent = state.filter.trim() ? `${rows.length} of ${v.rows.length} holdings` : `${v.rows.length} holdings`;
    $("foot").innerHTML = simple ? "Stake is shares held ÷ shares outstanding (all share classes, as-converted). Last quarter is the change in shares valued at the quarter-end price. Full shows every column." : {
      overview: "Stake is shares held ÷ shares outstanding (all share classes, as-converted). QoQ net flow is the change in shares valued at the quarter-end price. Select a company for its full page.",
      analytics: "Added or trimmed means the share count moved by more than 0.5%. For index funds that mostly reflects fund flows and index changes rather than stock picking. Share counts are split-adjusted. Price return is the change in the quarter-end price implied by the filings (value ÷ shares) and excludes dividends and spin-offs. <sup>*</sup> Already held when tracking starts in Q1 2017, so the first purchase was earlier.",
      fundamentals: `Trailing twelve months from 10-K and 10-Q XBRL data. Shading ranks each metric within this list (darker is higher). Market cap, P/E, P/S and FCF yield use the live price against results for periods ending by ${qlabel(D.meta.latest)}. n.m. means not meaningful: a loss-making base, or a bank or insurer where the ratio does not apply.`,
    }[state.tab];
    t.querySelectorAll("[data-sort]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.sort;
      state.sort = state.sort.key === k ? { key: k, dir: -state.sort.dir } : { key: k, dir: ["rank", "ticker", "pe", "ps", "iP"].includes(k) ? 1 : -1 };
      renderTable();
      t.querySelector(`[data-sort="${k}"]`)?.focus();
    }));
    t.querySelectorAll("tbody tr").forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a")) location.hash = "t-" + tr.dataset.slug; }));
    t.querySelectorAll("[data-mix]").forEach((m) => {
      m.addEventListener("pointermove", (ev) => {
        const r = v.rows.find((x) => x.cusip === m.dataset.mix);
        const t = sec(r.cusip).ticker, qe = r.shares ? r.value / r.shares : null;
        showTip(MGRS.map((id) => `<div class="row"><span><i style="background:${mColor(id)}"></i>${MGR_NAME[id]}</span><b>${usd(liveV(t, r.byManager[id].value, qe) || r.byManager[id].value)}</b></div>`).join(""), ev.clientX, ev.clientY);
      });
      m.addEventListener("pointerleave", hideTip);
    });
  }

  function aboutList() {
    return `<ul class="notes">
        <li>Every Form 13F-HR from BlackRock (2 registrants), Vanguard (11 advisers; Vanguard Group has reported through affiliates since Q1 2026) and State Street, Q1 2017 to ${qlabel(D.meta.latest)}, read directly from SEC EDGAR. Restatements replace the original filing and new-holdings amendments add to it. Options and bonds are excluded.</li>
        <li>Stock splits and CUSIP changes are detected from the filings and adjusted, so share counts compare across time. Funds and ETFs are identified with OpenFIGI and excluded.</li>
        <li>Fundamentals come from the XBRL data companies file with their 10-Q and 10-K. Schedule 13G stakes come from the managers’ ownership filings, which arrive between 13F reports.</li>
        <li>The hosted version re-reads EDGAR every 5 minutes and refreshes this page when a new 13F, 13G, 10-Q or 10-K appears. 13F reports lag the quarter by up to 45 days and cover U.S.-listed long positions only. Not investment advice.</li>
        <li>Trintel is an independent project, not affiliated with BlackRock, Vanguard or State Street.</li>
      </ul>
      <p class="foot">${qlabel(D.meta.latest)} filings: ${view().sources.map((x) => `<a href="${x.url}" target="_blank" rel="noopener">${esc(x.entity)}</a>`).join(" · ")}</p>`;
  }

  // ---------- emerging ----------
  const PATTERNS = {
    steady: ["Steady accumulation", "At least three of the last four quarters each added 0.75 points or more"],
    step: ["Step-up", "One quarter added most of the gain (2+ points), typical of an index addition"],
    new: ["New position", "First held within the last year: IPO, spin-off or index entry"],
    rising: ["Rising", "Stake higher than a year ago, without a clear pattern"],
  };
  const FLAGS = {
    "pending-deal": ["Deal pending", "Merger, tender or going-private filing in the last 9 months: the price may be pinned to a deal"],
    "reverse-split": ["Reverse split", "Reverse split in the last year, often a sign of distress"],
    dilution: ["Share count +30%", "Shares outstanding grew more than 30% in a year"],
    "foreign-filer": ["Foreign filer", "Files 20-F/40-F; fewer disclosures"],
    "new-listing": ["Listed < 2 yrs", "Short public history"],
    "price-mismatch": ["Check data", "The managers' filings disagree on the quarter-end price"],
    thin: ["Thin trading", "Under $1M traded per day on average"],
    "approx-shares": ["Approx. shares", "Share count taken from the cover page or a neighbouring quarter, not the balance sheet"],
  };
  const emergingAll = () => (D.emerging ? D.emerging.rows : []);
  /** Identity for an Emerging row: the full security record when profiled, else the row itself. */
  const emSec = (r) => D.securities[r.cusip] || r;
  const emLink = (r) => `#t-${slugOf(r.ticker)}`;
  const edgarLink = (cik) => `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&owner=include&count=40`;
  const liveFlags = (r) => {
    const q = Q[r.ticker];
    return r.flags.concat(q && q.avgDollarVolume != null && q.avgDollarVolume < 1e6 ? ["thin"] : []);
  };
  function emergingRows() {
    const f = state.em;
    return emergingAll().filter((r) => {
      const t = r.ticker;
      const p = pxOf(t) || r.price;
      const mcap = mcapOf(t, r.sharesOutstanding) || r.sharesOutstanding * p;
      const flags = liveFlags(r);
      return p >= f.pmin && p <= f.pmax && mcap >= f.mcapMin && (f.mcap >= 1e10 || mcap <= f.mcap)
        && (f.pattern === "all" || r.pattern === f.pattern)
        && !(f.hideDeals && flags.includes("pending-deal"))
        && !(f.hideThin && flags.includes("thin"))
        && !(f.allThree && r.breadth < 3)
        && !(f.insidersBuying && !(r.insiders && r.insiders.bought > 0))
        && (!f.sector || (emSec(r).sector || r.sector) === f.sector);
    });
  }
  const pp = (x, signed = true) => (x == null ? "—" : (signed && x > 0 ? "+" : "") + (x * 100).toFixed(x * 100 >= 10 || x * 100 <= -10 ? 1 : 2) + " pp");

  const EM_SORT = {
    ticker: (r) => r.ticker,
    px: (r) => pxOf(r.ticker) || r.price,
    day: (r) => dayChg(r.ticker),
    mcap: (r) => mcapOf(r.ticker, r.sharesOutstanding) || r.sharesOutstanding * r.price,
    stake: (r) => r.stake,
    stakeChangeQoQ: (r) => r.stakeChangeQoQ,
    stakeChangeYoY: (r) => r.stakeChangeYoY,
    breadth: (r) => r.breadth,
    flowYoY: (r) => r.flowYoY,
    pattern: (r) => r.pattern,
    rev: (r) => (emSec(r).fundamentals || {}).revenueGrowth,
    ins: (r) => (r.insiders && (r.insiders.bought || r.insiders.sold) ? r.insiders.bought - r.insiders.sold : null),
  };
  const MC_STEPS = [[0, "$0"], [5e7, "$50M"], [1e8, "$100M"], [3e8, "$300M"], [5e8, "$500M"], [1e9, "$1B"], [2e9, "$2B"], [3e9, "$3B"], [5e9, "$5B"], [1e10, "$10B"]];
  const MC_PRESETS = [["all", 0, 1e10, "All sizes"], ["micro", 0, 3e8, "Micro · under $300M"], ["small", 3e8, 2e9, "Small · $300M–$2B"], ["mid", 2e9, 1e10, "Mid · $2B–$10B"]];
  const EM_SORT_LABELS = [["stakeChangeYoY", "Δ Big Three stake, 1 year"], ["stakeChangeQoQ", "Δ Big Three stake, 1 quarter"], ["stake", "Big Three stake"], ["mcap", "Market cap"],
    ["px", "Price"], ["day", "Today’s change"], ["flowYoY", "Net buying, 1 year"], ["ins", "Insider buying, 90 days"], ["rev", "Revenue growth"], ["breadth", "Managers buying"], ["ticker", "Ticker"]];
  /** On phones the sorted column is often off screen: repeat its value under the company name. */
  function sortedValue(r) {
    const k = state.em.sort;
    if (["ticker", "px", "day"].includes(k)) return "";
    const label = (EM_SORT_LABELS.find((x) => x[0] === k) || [])[1] || "";
    const v = {
      mcap: () => live("mcap", r.ticker), stake: () => pct(r.stake, 1, false), stakeChangeQoQ: () => pp(r.stakeChangeQoQ), stakeChangeYoY: () => pp(r.stakeChangeYoY),
      flowYoY: () => usdS(r.flowYoY), ins: () => insNet(r), rev: () => { const g = (emSec(r).fundamentals || {}).revenueGrowth; return g == null ? "n.m." : signed(g); },
      breadth: () => `${r.breadth} of 3`, pattern: () => PATTERNS[r.pattern][0],
    }[k];
    return v ? `<span class="sortval" title="${esc(label)}"><b>${v()}</b></span>` : "";
  }
  function emergingSorted() {
    const f = state.em;
    const get = EM_SORT[f.sort] || EM_SORT.stakeChangeYoY;
    return emergingRows().slice().sort((a, b) => {
      const x = get(a), y = get(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * f.dir;
    });
  }

  /** Median price change since the 13F filing deadline, this list against the Big Three top 50. */
  function trackRecord() {
    if (!H) return '<span class="muted">Loading the track record since the last 13F deadline…</span>';
    const [y, m, d] = D.emerging.asOf.split("-").map(Number);
    const deadline = Date.UTC(y, m - 1, d) + 45 * 86400000;
    const change = (t) => {
      const h = H[t];
      const now = pxOf(t);
      if (!h || !now) return null;
      const i = h.ms.findIndex((ms) => ms >= deadline);
      return i < 0 ? null : now / h.c[i] - 1;
    };
    const median = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? [v[Math.floor(v.length / 2)], v.length] : [null, 0]; };
    const [mine, n] = median(emergingRows().map((r) => change(r.ticker)));
    const [big, nb] = median(D.views.big3.rows.map((r) => change(sec(r.cusip).ticker)));
    if (!n) return "";
    return `<b>Track record.</b> Since the last 13F deadline (${dateL(new Date(deadline).toISOString().slice(0, 10))}), the median stock on this list moved ${signed(mine)} (${n} with price history), against ${signed(big)} for the Big Three top ${nb}. One period is not a backtest, but it is the honest test of following these filings.`;
  }

  // ---------- backtest of the screen (pipeline/backtest.py, data/backtest.json) ----------
  let BT = null, btLoad = null;
  function loadBacktest() {
    if (!btLoad) btLoad = fetch("data/backtest.json").then((r) => (r.ok ? r.json() : null)).then((d) => (BT = d)).catch(() => null);
    return btLoad;
  }
  function backtestSection() {
    if (!BT) return `<h2 id="bt-h">Has this screen worked?</h2><p class="foot">Loading the backtest…</p>`;
    const s = BT.summary, c = BT.cohorts;
    const g = s.growth3;
    const last = (k) => (g[k] && g[k].length ? g[k][g[k].length - 1] : null);
    const money = (x) => dollars(x);
    const pc1 = (x) => (x == null ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(1) + "%");
    const first = c[0], end = c[g.screen.length - 1];
    const rows = [
      ["S&amp;P 500 (SPY)", "spy", "var(--muted)"], ["Russell 2000 (IWM)", "iwm", "var(--c-purple)"], ["This screen", "screen", "var(--accent)"],
      ["All three managers buying", "allThree", "var(--c-gold)"], ["All small caps, no signal", "universe", "var(--line-strong)"], ["Top 25 by stake gain", "top25", "var(--neg-line)"],
    ].filter((r) => g[r[1]] && g[r[1]].length);
    return `<div class="section-head"><div><h2 id="bt-h">Has this screen worked?</h2>
        <p class="note">Backtest ${qlabel(first.period)}–${qlabel(end.period)}: each quarter’s list bought at the first quarter end after its 13F was public, equal weight, rebalanced quarterly</p></div></div>
      <div class="bt-grid">
        <div class="chart" id="bt-chart"></div>
        <div class="list bt-legend">${rows.map(([l, k, col]) => `<div class="item"><span class="sw" style="background:${col}"></span><span class="nm"><b>${l}</b></span><span class="rt"><b>${money(last(k))}</b></span></div>`).join("")}</div>
      </div>
      <p class="bt-verdict"><b>Verdict:</b> $1 in the screen became ${money(last("screen"))}, against ${money(last("universe"))} for all small caps that passed the same price and size filters, and ${money(last("spy"))} for the S&amp;P 500. Over 12-month holds the screen averaged ${pc1(s.avg12)} a year against ${pc1(s.avgUniverse12)} for the small-cap universe and beat it in ${Math.round(s.beatUniverse12 * 100)}% of ${s.cohorts12} quarters: no reliable edge. The strongest version (top 25 by stake gain) did worst, consistent with stocks giving back gains after index inclusion.</p>
      <details class="bt-method"><summary>How it was tested</summary><p>${esc(BT.method).replace(/\n- /g, "<br>• ").replace(/\n/g, " ")}</p></details>`;
  }
  function drawBacktest() {
    const host = $("bt-chart");
    if (!host || !BT || !host.offsetWidth) return;
    const c = BT.cohorts, g = BT.summary.growth3, n = g.screen.length;
    const dates = c.slice(0, n).map((x) => x.entry);
    const y = new Date(dates[n - 1]); y.setUTCMonth(y.getUTCMonth() + 3);
    dates.push(y.toISOString().slice(0, 10));
    const ser = (k, name, color) => ({ name, color, values: [1, ...g[k].slice(0, n)] });
    lineChart(host, {
      series: [ser("spy", "S&P 500", "var(--muted)"), ser("iwm", "Russell 2000", "var(--c-purple)"), ser("universe", "All small caps", "var(--line-strong)"),
        ser("allThree", "All three buying", "var(--c-gold)"), ser("top25", "Top 25", "var(--neg-line)"), ser("screen", "This screen", "var(--accent)")],
      dates, height: 260, fmt: (v) => "$" + v.toFixed(2), axisFmt: (v) => "$" + v.toFixed(1), xLabel: (i) => dates[i].slice(0, 4),
      tipTitle: (i) => `<strong>${dateL(dates[i])}</strong>`,
    });
  }

  // The screen keeps its last filters in this browser.
  const EM_DEFAULT = JSON.parse(JSON.stringify(state.em));
  const emIsDefault = () => Object.keys(EM_DEFAULT).every((k) => k === "limit" || state.em[k] === EM_DEFAULT[k]);
  try { const saved = JSON.parse(localStorage.getItem("mrfink.em") || "null"); if (saved) Object.assign(state.em, saved, { limit: 100 }); } catch (e) { /* storage unavailable */ }
  const saveEm = () => { try { const { limit, ...rest } = state.em; localStorage.setItem("mrfink.em", JSON.stringify(rest)); } catch (e) { /* storage unavailable */ } };

  function renderEmerging() {
    saveEm();
    if (!BT) loadBacktest().then(() => { const el = $("bt"); if (el && state.page === "emerging") { el.innerHTML = backtestSection(); drawBacktest(); } });
    if (!H) loadHistory().then(() => { const el = $("em-track"); if (el && state.page === "emerging") el.innerHTML = trackRecord(); });
    const E = D.emerging;
    const f = state.em;
    const rows = emergingRows();
    const diag = E.diagnostics || {};
    const sorted = emergingSorted();
    const simple = state.density === "simple";
    const mgrDots = (r) => MGRS.map((id) => {
      const m = r.managers[id];
      const up = m && m.stake - (m.stakeYearAgo || 0) > 0.001;
      return `<span class="mdot ${up ? "" : "off"}" style="background:${mColor(id)}" title="${MGR_NAME[id]}: ${m ? pct(m.stake, 2, false) + " now, " + (m.stakeYearAgo == null ? "not held" : pct(m.stakeYearAgo, 2, false)) + " a year ago" : "not held"}"></span>`;
    }).join("");
    const body = sorted.slice(0, f.limit).map((r) => {
      const s = emSec(r);
      const fund = s.fundamentals || {};
      const flags = liveFlags(r);
      return `<tr data-slug="${slugOf(s.ticker)}">
        <td class="l fz fz-em"><a class="co" href="${emLink(r)}">${tkChip(s)}<span class="co-nm"><b>${esc(niceName(s.name))}</b><small>${esc(s.industry || s.sector || "")}</small>${simple ? "" : sortedValue(r)}${simple && flags.length ? `<span class="em-flags">${flags.map((k) => `<span class="flag" title="${esc(FLAGS[k][1])}">${FLAGS[k][0]}</span>`).join(" ")}</span>` : ""}</span></a></td>
        <td>${live("px", s.ticker)}${simple ? `<small class="px-day">${live("pill", s.ticker)}</small>` : ""}</td><td class="fullcol">${live("pill", s.ticker)}</td>
        <td class="fullcol">${live("val", s.ticker, r.sharesOutstanding)}</td>
        <td class="sep"><b class="v">${pct(r.stake, 1, false)}</b></td>
        <td class="fullcol">${signed(r.stakeChangeQoQ, pp, 0.0005)}</td>
        <td>${signed(r.stakeChangeYoY, pp, 0.0005)}</td>
        <td class="c fullcol">${mgrDots(r)}</td>
        <td class="fullcol">${signed(r.flowYoY, usdS, 5e5)}</td>
        <td class="sep"><span class="pat pat-${r.pattern}" title="${esc(PATTERNS[r.pattern][1])}">${PATTERNS[r.pattern][0]}</span></td>
        <td class="fullcol">${fund.revenueGrowth == null ? '<span class="na">n.m.</span>' : signed(fund.revenueGrowth)}</td>
        <td class="fullcol">${insNet(r)}</td>
        <td class="fullcol">${spark(r.stakeHistory, "var(--accent)")}</td>
        <td class="l fullcol">${flags.map((k) => `<span class="flag" title="${esc(FLAGS[k][1])}">${FLAGS[k][0]}</span>`).join(" ") || '<span class="na">—</span>'}</td>
      </tr>`;
    }).join("");
    const th = (key, label, cls = "") => `<th scope="col" class="${cls}"${f.sort === key ? ` aria-sort="${f.dir > 0 ? "ascending" : "descending"}"` : ""}><button type="button" data-emsort="${key}">${label}${f.sort === key ? (f.dir > 0 ? " ↑" : " ↓") : ""}</button></th>`;
    // Tab counts reflect every other filter, so they add up to the rows shown under "All".
    const unpatterned = (() => { const keep = f.pattern; f.pattern = "all"; const r = emergingRows(); f.pattern = keep; return r; })();
    const counts = Object.keys(PATTERNS).map((k) => [k, unpatterned.filter((r) => r.pattern === k).length]);

    const emInfo = `<p>An index fund owns about the same share of every company in its index, so differences in the Big Three’s stake come from index membership, share issuance and corporate events, not from a view on the company. Most gains here are one-quarter step-ups at the June Russell reconstitution, and those additions are announced in May, months before the 13F shows them. Treat this as a map of index money flowing into small caps, not as a buy list: the backtest below finds no reliable edge from buying it.</p>
          <div id="em-track">${trackRecord()}</div>
          <div class="ins-cols">
            <section aria-labelledby="fun-h"><h3 id="fun-h">How the screen narrows</h3>
              <dl class="kv">
                <div><dt>Securities held</dt><dd>${(diag.held || 0).toLocaleString("en-US")}</dd></div>
                <div><dt>Low price, growing position</dt><dd>${(diag.prefilter || 0).toLocaleString("en-US")}</dd></div>
                <div><dt>Operating companies</dt><dd>${(diag.companies || 0).toLocaleString("en-US")}</dd></div>
                <div><dt>No share count (left out)</dt><dd>${(diag.noSharesOutstanding || 0).toLocaleString("en-US")}</dd></div>
                <div><dt>History not linkable (left out)</dt><dd>${(diag.unlinkedHistory || 0).toLocaleString("en-US")}</dd></div>
                <div><dt>Passed: stake up ≥ ${(D.emerging.params.min_stake_change * 100).toFixed(0)} pp in a year</dt><dd>${(diag.passed || 0).toLocaleString("en-US")}</dd></div>
                <div><dt>Matching your filters</dt><dd>${rows.length}</dd></div>
              </dl></section>
            <section aria-labelledby="pat-h"><h3 id="pat-h">Patterns</h3>
              <div class="list prose">${Object.entries(PATTERNS).map(([k, [l, d]]) => `<div class="item"><span class="pat pat-${k}">${l}</span><span class="nm"><small>${esc(d)}</small></span><span></span></div>`).join("")}</div></section>
          </div>
          <section class="section bt" aria-labelledby="bt-h" id="bt">${backtestSection()}</section>`;

    $("app").innerHTML = `
      <div class="main ins-main">
        ${insHead("Emerging holdings", `Small companies trading at $${f.pmin}–$${f.pmax} where BlackRock, Vanguard and State Street together own a growing share of the company. ${rows.length} match · 13F data as of ${dateL(E.asOf)}.`, emInfo)}
        <details class="filter-box" ${!simple || !emIsDefault() ? "open" : ""}><summary><span>Filters</span>${emIsDefault() ? "" : '<span class="filter-on">on</span>'}</summary>
        <div class="filters" role="group" aria-label="Screen filters">
          <label>Price <input id="em-pmin" type="number" min="0" step="1" value="${f.pmin}"> – <input id="em-pmax" type="number" min="1" step="1" value="${f.pmax}"></label>
          <span class="mc-presets" role="group" aria-label="Company size">${MC_PRESETS.map(([k, lo, hi, l]) => `<button type="button" class="chip" data-mc="${k}" aria-pressed="${f.mcapMin === lo && f.mcap === hi}">${l}</button>`).join("")}</span>
          <label>Market cap <select id="em-mcmin" aria-label="Minimum market cap">${MC_STEPS.filter(([v]) => v < 1e10).map(([v, l]) => `<option value="${v}" ${f.mcapMin === v ? "selected" : ""}>${v ? "from " + l : "no minimum"}</option>`).join("")}</select>
            – <select id="em-mcmax" aria-label="Maximum market cap">${MC_STEPS.filter(([v]) => v > 0).map(([v, l]) => `<option value="${v}" ${f.mcap === v ? "selected" : ""}>${v === 1e10 ? "no maximum" : "up to " + l}</option>`).join("")}</select></label>
          <label class="chk"><input id="em-deals" type="checkbox" ${f.hideDeals ? "checked" : ""}> Hide pending deals</label>
          <label class="chk"><input id="em-thin" type="checkbox" ${f.hideThin ? "checked" : ""}> Hide thin trading</label>
          <label class="chk"><input id="em-three" type="checkbox" ${f.allThree ? "checked" : ""}> All three buying</label>
          <label class="chk"><input id="em-ins" type="checkbox" ${f.insidersBuying ? "checked" : ""}> Insiders bought (90 days)</label>
          <label>Sector <select id="em-sector"><option value="">All sectors</option>${[...new Set(emergingAll().map((r) => emSec(r).sector || r.sector).filter(Boolean))].sort().map((x) => `<option ${f.sector === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
          ${emIsDefault() ? "" : '<button type="button" class="linkbtn" id="em-reset">Reset filters</button>'}
        </div></details>
        ${sectorEtfCard(f.sector)}
        <div class="tabs" role="group" aria-label="Pattern">${[["all", `All <small>${unpatterned.length}</small>`], ...counts.map(([k, n]) => [k, `${PATTERNS[k][0]} <small>${n}</small>`])].map(([k, l]) => `<button type="button" class="tab" data-pattern="${k}" aria-pressed="${f.pattern === k}">${l}</button>`).join("")}</div>
        <div class="tools em-tools">
          <label class="sortby">Sort by <select id="em-sortby">${EM_SORT_LABELS.map(([k, l]) => `<option value="${k}" ${f.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <button type="button" class="btn" id="em-sortdir" aria-label="Reverse the order">${f.sort === "ticker" ? (f.dir > 0 ? "A → Z" : "Z → A") : f.dir < 0 ? "High → low" : "Low → high"}</button>
          ${densityToggle()}${exportBtn("export-em")}
        </div>
        <div class="table-scroll"><table class="tbl em-tbl${simple ? " simple" : ""}">
          <thead><tr>${th("ticker", "Company", "l fz fz-em")}${th("px", "Price")}${th("day", "Today", "fullcol")}${th("mcap", "Market cap", "fullcol")}${th("stake", "Big Three stake", "sep")}${th("stakeChangeQoQ", "Δ stake QoQ", "fullcol")}${th("stakeChangeYoY", "Δ stake YoY")}${th("breadth", "Buying", "c fullcol")}${th("flowYoY", "Net buying YoY", "fullcol")}${th("pattern", "Pattern", "sep")}${th("rev", "Rev. growth", "fullcol")}${th("ins", "Insiders 90d", "fullcol")}<th scope="col" class="fullcol">Stake, 2Y</th><th scope="col" class="l fullcol">Flags</th></tr></thead>
          <tbody>${body || `<tr><td colspan="14" class="l na" style="height:80px">No company matches these filters. Widen the price range or market cap.</td></tr>`}</tbody>
        </table></div>
        ${sorted.length > f.limit ? `<button type="button" class="more" id="em-more" style="border:1px solid var(--line);border-radius:var(--radius)">Show all ${sorted.length} companies</button>` : ""}
        <p class="foot">Stake = combined shares held by the three managers ÷ shares outstanding at the quarter end (SEC XBRL balance sheet), so offerings and splits do not count as buying. pp = percentage points. “Buying” shows which managers raised their own stake over the year. Net buying is the change in shares valued at the quarter-end price. Prices and market caps are live. 13F reports lag the quarter by up to 45 days. Not investment advice.</p>
      </div>`;

    const app = $("app");
    const num0 = (id) => parseFloat($(id).value);
    const setRange = () => {
      const a = Math.max(0, isNaN(num0("em-pmin")) ? 0 : num0("em-pmin"));
      const b = Math.max(0, isNaN(num0("em-pmax")) ? 30 : num0("em-pmax"));
      [f.pmin, f.pmax] = a <= b ? [a, b] : [b, a];
      render();
    };
    $("em-pmin").addEventListener("change", setRange);
    $("em-pmax").addEventListener("change", setRange);
    const setMc = (lo, hi) => { [f.mcapMin, f.mcap] = lo <= hi ? [lo, hi] : [hi, lo]; f.limit = 100; render(); };
    $("em-mcmin").addEventListener("change", (e) => setMc(+e.target.value, f.mcap));
    $("em-mcmax").addEventListener("change", (e) => setMc(f.mcapMin, +e.target.value));
    app.querySelectorAll("[data-mc]").forEach((b) => b.addEventListener("click", () => { const [, lo, hi] = MC_PRESETS.find((x) => x[0] === b.dataset.mc); setMc(lo, hi); }));
    $("em-sortby").addEventListener("change", (e) => { f.sort = e.target.value; f.dir = f.sort === "ticker" ? 1 : -1; render(); });
    $("em-sortdir").addEventListener("click", () => { f.dir = -f.dir; render(); });
    $("em-deals").addEventListener("change", (e) => { f.hideDeals = e.target.checked; render(); });
    $("em-thin").addEventListener("change", (e) => { f.hideThin = e.target.checked; render(); });
    $("em-three").addEventListener("change", (e) => { f.allThree = e.target.checked; render(); });
    $("em-ins").addEventListener("change", (e) => { f.insidersBuying = e.target.checked; render(); });
    $("em-sector").addEventListener("change", (e) => { f.sector = e.target.value; f.limit = 100; render(); });
    $("em-reset")?.addEventListener("click", () => { Object.assign(f, EM_DEFAULT); render(); });
    app.querySelectorAll("[data-pattern]").forEach((b) => b.addEventListener("click", () => { f.pattern = b.dataset.pattern; f.limit = 100; render(); }));
    $("em-more")?.addEventListener("click", () => { f.limit = Infinity; render(); });
    $("export-em").addEventListener("click", exportEmerging);
    wireDensity($("app"));
    wireInfo();
    drawBacktest();
    app.querySelectorAll("[data-emsort]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.emsort;
      f.dir = f.sort === k ? -f.dir : k === "ticker" ? 1 : -1;
      f.sort = k;
      render();
    }));
    app.querySelectorAll(".em-tbl tbody tr[data-slug]").forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a")) location.hash = "t-" + tr.dataset.slug; }));
  }

  // ---------- company ----------
  function renderCompany() {
    const s = bySlug(state.slug);
    if (!s) {
      const slug = state.slug;
      const row = emergingAll().find((r) => slugOf(r.ticker) === slug)
        || ((D.meta.coPages || []).filter((t) => slugOf(t) === slug).map((t) => ({ ticker: t, name: t, cik: null }))[0]);
      if (row) {
        $("app").innerHTML = `<div class="main"><p class="empty-state">Loading ${esc(row.ticker)}…</p></div>`;
        loadCompany(slug).then((ok) => {
          if (state.page !== "company" || state.slug !== slug) return;
          if (ok && bySlug(slug)) { render(); return; }
          delete coLoads[slug];
          $("app").innerHTML = `<div class="main"><p class="empty-state">The page for ${esc(niceName(row.name))} could not be loaded. ${row.cik ? `<a href="${edgarLink(row.cik)}" target="_blank" rel="noopener">Open it on SEC EDGAR</a> or ` : ""}<a href="#${row.cik ? "emerging" : "analytics"}">go back to ${row.cik ? "Emerging" : "Analytics"}</a>.</p></div>`;
        });
        return;
      }
      $("app").innerHTML = `<div class="main"><p class="empty-state">That company isn’t among the Big Three’s largest holdings. <a href="#${state.view}">Back to holdings</a></p></div>`;
      return;
    }
    const c = s.cusip;
    const f = s.fundamentals || {};
    const per = D.meta.periods;
    const n = per.length;
    const siblings = Object.values(D.securities).filter((o) => o.cik && o.cik === s.cik && o.cusip !== c);
    const latestG = MGRS.map((id) => (s.stakes13g || []).find((g) => g.manager === id && g.percent > 0)).filter(Boolean);
    const fin = !!f.financialsNote;
    const q = f.quarterly || [];
    const lq = q[q.length - 1], yq = q.length >= 5 ? q[q.length - 5] : null;
    const yoy = (a, b) => (a != null && b ? a / b - 1 : null);

    const ownRow = (label, mark, h, extra = "", vid = null) => {
      const fc = state.density === "full" ? "" : ' class="fullcol"';
      if (!h) return `<tr><td class="l">${mark}${label}</td><td colspan="8" class="na l">Not held</td></tr>`;
      const cur = lastOf(h);
      const q = h.qoq ? (state.density === "full" ? pill(h.qoq.dSharesPct, { sm: true }) + (vid && D.views[vid] ? styleTag(styleOf(h.qoq.dSharesPct, h.qoq.status, D.views[vid].flowBase), D.views[vid].flowBase) : "") : qMove(h.qoq)) : "—";
      return `<tr${extra}><td class="l">${mark}${label}</td><td${fc}>${usd(cur[1])}</td><td>${live("val", s.ticker, cur[0])}</td><td${fc}>${num(cur[0])}</td><td>${h.ownership == null ? "n/a" : pct(h.ownership, 2, false)}</td><td${fc}>${h.rank ? "#" + h.rank : "—"}</td><td>${q}</td><td${fc}>${h.yoy ? pill(h.yoy.dSharesPct, { sm: true }) : "—"}</td><td${fc}>${signed(h.inception.dSharesPct)} <span class="muted">from ${qshort(h.inception.period)}</span></td></tr>`;
    };
    const notes = [];
    (s.splits || []).forEach((sp) => notes.push(sp.ratio >= 1
      ? `${sp.ratio}-for-1 split in ${qlabel(sp.period)}; earlier share counts are multiplied by ${sp.ratio}.`
      : `1-for-${Math.round(1 / sp.ratio)} reverse split in ${qlabel(sp.period)}; earlier share counts are divided by ${Math.round(1 / sp.ratio)}.`));
    (s.predecessors || []).forEach((p) => notes.push(`CUSIP changed from ${p.cusip} after ${qlabel(p.until)}; both lines are joined into one history.`));
    if (siblings.length) notes.push(`${niceName(s.name)} has more than one listed share class (${[s, ...siblings].map((x) => x.ticker).join(", ")}). 13F filings report each separately; stakes here are measured against all classes combined.`);
    if (s.fundamentalsCik) notes.push(`Fundamentals use the predecessor registrant (CIK ${+s.fundamentalsCik}) until the new holding company has a full year of its own reports.`);
    if (f.available && !f.marketCap) notes.push("Shares outstanding are reported only per share class in XBRL, so market cap, stake and P/E are not computed.");
    notes.push("Returns are price-only: dividends and spin-offs are not included.");
    const fye = s.fiscalYearEnd ? new Date(Date.UTC(2000, +s.fiscalYearEnd.slice(0, 2) - 1, +s.fiscalYearEnd.slice(2))).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "—";
    const b3 = holder(c, "big3");

    const tab = CO_TABS.some(([k]) => k === state.coTab) ? state.coTab : "overview";
    const full = state.density === "full";
    const fc = full ? "" : " fullcol";
    const extra = (k) => EXTRA_CO.filter((x) => x.tab === k).map((x) => { try { return x.fn(s) || ""; } catch (e) { return ""; } }).join("");
    const kv = (label, val, key) => `<div><dt>${key ? tm(label, key) : label}</dt><dd>${val}</dd></div>`;
    const panes = {
      overview: () => `
        <section class="section" aria-labelledby="cks-h">
          <h2 id="cks-h" class="sr">Key stats</h2>
          <div class="kpis home-kpis co-kpis">
            <div class="kpi"><span class="kl">${tm("Market cap", "Market capitalization (market cap)")}</span><span class="kv2">${live("mcap", s.ticker)}</span></div>
            <div class="kpi"><span class="kl">${tm("P/E ratio", "P/E ratio")}</span><span class="kv2">${live("pe", s.ticker)}</span></div>
            <div class="kpi"><span class="kl">${tm("Net margin", "Profit margin")}</span><span class="kv2">${pct(f.netMargin, 1, false)}</span></div>
            <div class="kpi"><span class="kl">${tm("Big Three stake", "Stake (ownership)")}</span><span class="kv2">${b3?.ownership == null ? "n/a" : pct(b3.ownership, 1, false)}</span></div>
          </div>
          <details class="info co-more"><summary><span class="info-i">i</span>More data</summary>
            <dl class="kv">
              ${kv("Previous close", price(Q[s.ticker]?.prevClose))}
              <div class="kv-range"><dt>Day range</dt><dd>${live("dayr", s.ticker)}</dd></div>
              <div class="kv-range"><dt>${tm("52-week range", "52-week range")}</dt><dd>${live("yearr", s.ticker)}</dd></div>
              ${kv("Volume", Q[s.ticker]?.volume ? num(Q[s.ticker].volume) : "—", "Volume")}
              ${kv("Price / sales", live("ps", s.ticker), "P/S and FCF yield")}
              ${fin ? "" : kv("FCF yield", live("fcfy", s.ticker), "P/S and FCF yield")}
              ${kv("Revenue (TTM)", usd(f.revenueTTM), "Trailing twelve months (TTM)")}
              ${fin ? "" : kv("Net cash", f.netCash == null ? "—" : usdS(f.netCash))}
              ${kv("Shares outstanding", f.sharesOutstanding ? num(f.sharesOutstanding) : "n/a", "Shares outstanding")}
              ${kv("Fiscal year end", fye)}
              ${kv("CUSIP", esc(c), "CUSIP")}
            </dl>
          </details>
        </section>
        ${emergingSection(s)}
        ${coLatest(s)}`,
      ownership: () => `
        <section class="section" aria-labelledby="own-h">
          <div class="section-head"><h2 id="own-h">Big Three ownership</h2><span class="note">${qlabel(D.meta.latest)} 13F filings</span><div class="tbl-tools">${densityToggle()}</div></div>
          <div class="table-scroll flat"><table class="own-table${full ? "" : " simple"}">
            <thead><tr><th class="l" scope="col">Manager</th><th class="${fc.trim()}" scope="col">13F value</th><th scope="col">Value today</th><th class="${fc.trim()}" scope="col">Shares</th><th scope="col">${tm("Stake", "Stake (ownership)")}</th><th class="${fc.trim()}" scope="col">Rank</th><th scope="col">${full ? "QoQ shares" : "Last quarter"}</th><th class="${fc.trim()}" scope="col">YoY shares</th><th class="${fc.trim()}" scope="col">Since first held</th></tr></thead>
            <tbody>${MGRS.map((id) => ownRow(MGR_NAME[id], dot(id), holder(c, id), "", id)).join("")}${ownRow("Big Three", "", b3, ' class="total"', "big3")}</tbody>
          </table></div>
          ${ownersDonut(c)}
          ${latestG.length ? `<div class="g13"><b>Latest Schedule 13G stakes</b>${latestG.map((g) => `<span>${dot(g.manager)}${esc(g.reporter)}: <b>${pct(g.percent, 2, false)}</b> of the class as of ${dateL(g.eventDate)} · <a href="${g.url}" target="_blank" rel="noopener">filed ${dateL(g.filed)}</a></span>`).join("")}</div>` : ""}
        </section>
        ${fundsSection(s)}
        ${extra("ownership")}`,
      activity: () => `
        ${insidersSection(s)}
        ${extra("activity")}
        <div class="co-grid2">${feedCard(s.ticker)}${newsCard(s.ticker)}</div>`,
      financials: () => `
        ${f.available ? `<section class="section" aria-labelledby="fin-h">
          <div class="section-head"><h2 id="fin-h">Financials</h2><span class="note">From SEC XBRL filings</span></div>
          <div class="fin">
            <div class="fin-chart-wrap"><div class="legend"><span><i style="background:var(--accent)"></i>Revenue</span><span><i style="background:var(--c-gold)"></i>Net income</span></div><div class="chart" id="fin-chart"></div></div>
            <div>
              <table class="fin-table">
                <thead><tr><th class="l" scope="col">Quarter (USD)</th><th scope="col">${lq ? monthL(lq.end) : ""}</th><th scope="col">Y/Y change</th></tr></thead>
                <tbody>
                  <tr><td class="l">${tm("Revenue", "Revenue")}</td><td>${usd(lq?.revenue)}</td><td>${pill(yoy(lq?.revenue, yq?.revenue), { sm: true })}</td></tr>
                  <tr><td class="l">${tm("Net income", "Net income")}</td><td>${usd(lq?.netIncome)}</td><td>${lq?.netIncome > 0 && yq?.netIncome > 0 ? pill(yoy(lq.netIncome, yq.netIncome), { sm: true }) : '<span class="na">n.m.</span>'}</td></tr>
                  <tr><td class="l">${tm("Net margin", "Profit margin")}</td><td>${lq?.netIncome != null ? pct(lq.netIncome / lq.revenue, 1, false) : "—"}</td><td>${lq?.netIncome != null && yq?.netIncome != null ? signed(lq.netIncome / lq.revenue - yq.netIncome / yq.revenue, (x) => (x > 0 ? "+" : "") + (x * 100).toFixed(1) + " pts") : "—"}</td></tr>
                </tbody>
              </table>
              <table class="fin-table">
                <thead><tr><th class="l" scope="col">Trailing 12 months</th><th scope="col">${dateL(f.asOf)}</th><th scope="col">Y/Y change</th></tr></thead>
                <tbody>
                  <tr><td class="l">Revenue</td><td>${usd(f.revenueTTM)}</td><td>${pill(f.revenueGrowth, { sm: true })}</td></tr>
                  <tr><td class="l">${tm("Diluted EPS", "EPS (earnings per share)")}</td><td>${dollars(f.epsTTM)}</td><td>${f.epsGrowth == null ? '<span class="na">n.m.</span>' : pill(f.epsGrowth, { sm: true })}</td></tr>
                  ${fin ? "" : `<tr><td class="l">${tm("Free cash flow", "Free cash flow (FCF)")}</td><td>${usd(f.fcfTTM)}</td><td class="muted">${f.fcfMargin == null ? "" : pct(f.fcfMargin, 1, false) + " margin"}</td></tr>`}
                  ${fin ? "" : `<tr><td class="l">Gross margin</td><td>${pct(f.grossMargin, 1, false)}</td><td></td></tr><tr><td class="l">Operating margin</td><td>${pct(f.operatingMargin, 1, false)}</td><td></td></tr>`}
                  <tr><td class="l">${tm("Return on equity", "Return on equity (ROE)")}</td><td>${pct(f.roe, 1, false)}</td><td></td></tr>
                </tbody>
              </table>
            </div>
          </div>
          ${fin ? '<p class="foot">Bank or insurer: gross margin, free cash flow and leverage are not comparable with industrial companies and are left out.</p>' : ""}
        </section>` : `<section class="section"><h2>Financials</h2><p class="foot">${esc(f.reason || "No XBRL fundamentals found for this issuer.")}</p></section>`}
        <section class="section" aria-labelledby="sim-h">
          <div class="section-head"><h2 id="sim-h">More ${esc(s.sector || "holdings")}</h2></div>
          <div class="list co-sim">${view().rows.filter((r) => sec(r.cusip).sector === s.sector && r.cusip !== c).slice(0, 5).map((r) => { const o = sec(r.cusip); return `<a href="#t-${slugOf(o.ticker)}">${tkChip(o)}<span class="nm"><b>${esc(niceName(o.name))}</b><small>${usd(r.value)} held by ${esc(MGR_NAME[state.view])}</small></span><span class="rt">${r.qoq ? pill(r.qoq.dSharesPct, { sm: true }) : ""}</span></a>`; }).join("") || '<div class="item"><span></span><span class="nm"><small>No other top-${D.meta.topN} holdings in this sector.</small></span><span></span></div>'}</div>
        </section>
        <section class="section" aria-labelledby="notes-h">
          <h2 id="notes-h">Notes</h2>
          <ul class="notes">${notes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
          ${s.cik ? `<p class="foot"><a href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${s.cik}&owner=include&count=40" target="_blank" rel="noopener">All ${esc(s.ticker)} filings on EDGAR</a></p>` : ""}
        </section>`,
    };
    const on = isWatched(s.ticker);

    $("app").innerHTML = `
      <div class="main co-main">
        ${coNav(s)}
        <div class="panel hero-panel co-panel">
        <div class="hero">
          <p class="eyebrow">${tkChip(s)}<span>${esc([s.exchange ? EXCH(s.exchange) : "", s.industry || s.sector || ""].filter(Boolean).join(" · "))}</span></p>
          <div class="co-title"><h1>${esc(niceName(s.name))}</h1><span class="co-acts"><button type="button" class="star follow" data-follow="${esc(s.ticker)}" aria-pressed="${on}" title="${on ? "Starred" : "Star"}" aria-label="${on ? "Starred" : "Star"}">${on ? "★" : "☆"}</button></span></div>
          <div class="figure" id="co-figure">${coFigure(s)}</div>
          <p class="figure-note">${live("stamp", s.ticker)} · 13F quarter-end price ${price(s.price)} on ${dateL(D.meta.latest)}</p>
          <div class="alert-panel" id="alert-panel" hidden>${alertPanel(s)}</div>
          ${coAnswer(s)}
        </div>
        <div class="chart-block">
          ${(state.coMode === "price" ? pxRangeBar : rangeBar)(`<div class="toggles" role="group" aria-label="Chart metric">${[["price", "Price"], ["shares", "Shares held"], ["value", "Value held"]].map(([k, l]) => `<button type="button" class="chip" data-co-mode="${k}" aria-pressed="${state.coMode === k}">${l}</button>`).join("")}${state.coMode === "price" && s.ticker !== "SPY" ? `<button type="button" class="chip cmp" data-cmp aria-pressed="${state.cmp}">vs S&amp;P 500</button>` : ""}</div>`)}
          ${state.coMode !== "price" ? `<div class="legend">${MGRS.filter((id) => holder(c, id)).map((id) => `<span><i style="background:${mColor(id)}"></i>${MGR_NAME[id]}</span>`).join("")}</div>` : ""}
          <div class="chart" id="co-chart"></div>
          ${state.coMode !== "price" && (s.splits || []).length ? `<p class="figure-note">Share counts split-adjusted for ${(s.splits || []).map((sp) => (sp.ratio >= 1 ? `${sp.ratio}:1` : `1:${Math.round(1 / sp.ratio)}`) + " in " + qlabel(sp.period)).join(" and ")}.</p>` : ""}
        </div>
        </div>
        <div class="co-tabs" role="tablist" aria-label="Company sections">${CO_TABS.map(([k, l]) => `<button type="button" role="tab" class="co-tab" data-co-tab="${k}" id="cot-${k}" aria-selected="${tab === k}" aria-controls="co-pane">${l}</button>`).join("")}</div>
        <div class="co-pane" id="co-pane" role="tabpanel" aria-labelledby="cot-${tab}">${panes[tab]()}</div>
      </div>`;

    drawCoChart(s);
    if (f.available && q.length && $("fin-chart")) finChart($("fin-chart"), q);
    const app = $("app");
    wireCommon(app);
    app.querySelectorAll("[data-co-mode]").forEach((b) => b.addEventListener("click", () => { state.coMode = b.dataset.coMode; render(); }));
    wireDensity(app);
    app.querySelectorAll("[data-co-tab]").forEach((b) => b.addEventListener("click", () => {
      state.coTab = b.dataset.coTab;
      const h = `t-${state.slug}${state.coTab === "overview" ? "" : "/" + state.coTab}`;
      history.replaceState(null, "", "#" + h); lastHash = h;
      render();
      const bar = app.querySelector(".co-tabs");
      if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: "start" });
    }));
    $("alert-panel").addEventListener("click", (e) => { if (e.target.closest("[data-open-notify]")) { e.stopPropagation(); openNotify(); } });
    app.querySelector("[data-cmp]")?.addEventListener("click", () => {
      state.cmp = !state.cmp;
      try { localStorage.setItem("mrfink.cmp", state.cmp ? "1" : "0"); } catch (e) { /* storage unavailable */ }
      render();
    });
    app.querySelectorAll("[data-pxrange]").forEach((b) => b.addEventListener("click", () => { state.pxRange = b.dataset.pxrange; render(); }));
    if (!H && !s.lite) loadHistory().then(() => { if (state.page === "company" && state.coMode === "price") { $("co-figure").innerHTML = coFigure(s); drawCoChart(s); } });
  }

  /** Open-market insider trades from Form 4 over the last 90 days. */
  function insidersSection(s) {
    const ins = s.insiders;
    if (!ins) return "";
    const net = ins.bought - ins.sold;
    const rows = ins.trades.map((t) => `<tr>
        <td class="l">${dateL(t.date)}</td><td class="l"><b translate="no">${esc(niceName(t.name))}</b><small class="muted"> ${esc(t.role)}</small></td>
        <td><span class="act ${t.code === "P" ? "new" : "out"}">${t.code === "P" ? "Bought" : "Sold"}</span>${t.plan ? ' <small class="muted" title="Pre-arranged trading plan (Rule 10b5-1)">plan</small>' : ""}</td>
        <td>${num(t.shares)}</td><td>${t.price > 0 ? price(t.price) : '<span class="muted" title="No price in the filing">—</span>'}</td><td>${t.value > 0 ? `<b>${usd(t.value)}</b>` : '<span class="muted">—</span>'}</td><td><a href="${t.url}" target="_blank" rel="noopener">Form 4</a></td></tr>`).join("");
    return `<section class="section" aria-labelledby="ins-h">
      <div class="section-head"><h2 id="ins-h">Insider trades</h2><span class="note">Form 4 · last ${ins.days} days</span></div>
      <div class="ins-sum">
        <span>Bought <b class="txt-up">${ins.bought ? usd(ins.bought) : "none"}</b> <small class="muted">${ins.buys} trade${ins.buys === 1 ? "" : "s"}, ${ins.buyers} insider${ins.buyers === 1 ? "" : "s"}</small></span>
        <span>Sold <b class="txt-down">${ins.sold ? usd(ins.sold) : "none"}</b> <small class="muted">${ins.sells} trade${ins.sells === 1 ? "" : "s"}</small></span>
        <span>Net <b class="${net > 0 ? "txt-up" : net < 0 ? "txt-down" : ""}">${net ? usdS(net) : "none"}</b></span>
      </div>
      ${rows ? `<div class="table-scroll flat"><table class="own-table"><thead><tr><th class="l" scope="col">Date</th><th class="l" scope="col">Insider</th><th scope="col">Trade</th><th scope="col">Shares</th><th scope="col">Price</th><th scope="col">Value</th><th scope="col"><span class="sr">Filing</span></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<p class="foot">No open-market purchases or sales by officers, directors or 10% owners in the last ${ins.days} days.</p>`}
      <p class="foot">Open-market purchases and sales only; stock awards, option exercises, tax withholding and gifts are left out.${ins.pending ? ` ${ins.pending} recent Form 4 filings are still being read and will appear after the next refreshes.` : ""}</p>
    </section>`;
  }
  function fundsSection(s) {
    const funds = s.funds || [];
    if (!funds.length) return "";
    const rows = funds.map((f) => {
      const chg = f.prevShares ? f.shares / f.prevShares - 1 : null;
      return `<tr><td class="l fund-cell">${dot(f.manager)}<b>${esc(f.fund)}</b> <span class="muted fund-name">${esc(f.name)}</span></td><td>${dateL(f.period)}</td><td>${num(f.shares)}</td><td>${usd(f.value)}</td><td>${f.weight < 0.0001 ? "<0.01%" : pct(f.weight, 2, false)}</td><td>${f.prevShares ? pill(chg, { sm: true }) : '<span class="act new">New</span>'}</td><td>${live("val", s.ticker, f.shares)}</td></tr>`;
    }).join("");
    return `<section class="section" aria-labelledby="funds-h">
      <div class="section-head"><h2 id="funds-h">Held in these index funds</h2><span class="note">Form N-PORT, fund by fund</span></div>
      <div class="table-scroll flat"><table class="own-table">
        <thead><tr><th class="l" scope="col">Fund</th><th scope="col">As of</th><th scope="col">Shares</th><th scope="col">Value</th><th scope="col">% of fund</th><th scope="col">vs prior report</th><th scope="col">Value today</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <p class="foot">Flagship index funds of each manager (S&amp;P 500, total market, mid and small cap, Russell 2000). Funds report each quarter-end month about 60 days later; dates differ by fiscal calendar. “vs prior report” compares shares with the fund’s previous public N-PORT.</p>
    </section>`;
  }

  const CO_TABS = [["overview", "Overview"], ["ownership", "Ownership"], ["activity", "Activity"], ["financials", "Financials"]];
  /** The answer to "how much of this do the Big Three own", in one or two plain sentences. */
  function coAnswer(s) {
    const b = holder(s.cusip, "big3");
    if (!b) return "";
    const cur = lastOf(b);
    const v = heldNow(s.ticker, cur[0]) || cur[1];
    const first = b.ownership != null
      ? `The Big Three own ${pct(b.ownership, 1, false)} of the company, worth ${usd(v)} at today’s price.`
      : `The Big Three hold ${usd(v)} of ${s.ticker} at today’s price.`;
    const q = b.qoq;
    const t = q && q.trade;
    const second = !q ? "" : q.status === "new" ? "They first bought it last quarter."
      : Math.abs(t) < 5e5 ? "Last quarter their holding was about unchanged."
      : t > 0 ? `Last quarter they bought more: ${usdS(t)}.` : `Last quarter they sold some: ${usdS(t)}.`;
    return `<p class="co-answer"><span>${esc(first)}</span>${second ? ` <span class="${t > 0 || q.status === "new" ? "txt-up" : t < 0 && Math.abs(t) >= 5e5 ? "txt-down" : ""}">${esc(second)}</span>` : ""}</p>`;
  }
  /** The three newest filings and headlines about the company, with a way to the rest. */
  function coLatest(s) {
    const t = s.ticker;
    const seen = new Set();
    const filings = (D.feed || []).filter((e) => (e.tickers || []).includes(t)).concat((bySlug(slugOf(t)) || {}).filings || [])
      .filter((e) => !seen.has(e.accession) && seen.add(e.accession))
      .map((e) => ({ iso: e.accepted, html: (() => { const [a, b2] = feedTitle(e); return `<a href="${e.url}" target="_blank" rel="noopener"><span class="badge ${e.kind === "13g" || (e.kind === "8k" && e.key) ? "f13g" : "frep"}">${esc(e.form.replace("SCHEDULE ", "").replace("SC ", ""))}</span><span class="nm"><b>${esc(a)}</b><small>${esc(b2)}</small></span><span class="rt muted">${ago(e.accepted)}</span></a>`; })() }));
    const news = needNews() ? (((NEWS.companies || {})[t] || {}).items || []).map((i) => ({ iso: isoOf(i.t), html: newsRow({ h: i.h, u: i.u, src: i.s, iso: isoOf(i.t) }) })) : [];
    const all = filings.concat(news).sort((a, b) => (a.iso < b.iso ? 1 : -1)).slice(0, 3);
    if (!all.length) return "";
    return `<section class="card co-latest" aria-labelledby="cl-h">
      <div class="card-head"><h2 id="cl-h">What’s new</h2><button type="button" class="linkbtn" data-co-tab="activity">All filings and news</button></div>
      <div class="list wrap">${all.map((x) => x.html).join("")}</div>
    </section>`;
  }

  function emergingSection(s) {
    const r = emergingAll().find((x) => x.cusip === s.cusip);
    if (!r) return "";
    const flags = liveFlags(r);
    return `<section class="section callout em-why" aria-labelledby="emw-h">
      <h2 id="emw-h">Why it is on the Emerging list</h2>
      <p>The Big Three own <b>${pct(r.stake, 2, false)}</b> of ${esc(s.ticker)}, ${signed(r.stakeChangeYoY, pp, 0.0005)} over the year and ${signed(r.stakeChangeQoQ, pp, 0.0005)} last quarter. Pattern: <span class="pat pat-${r.pattern}">${PATTERNS[r.pattern][0]}</span> ${esc(PATTERNS[r.pattern][1].toLowerCase())}.</p>
      <div class="legend">${r.stakePeriods.map((p, i) => `<span>${qshort(p)} <b>${r.stakeHistory[i] == null ? "—" : pct(r.stakeHistory[i], 1, false)}</b></span>`).join("")}</div>
      ${flags.length ? `<p>${flags.map((k) => `<span class="flag">${FLAGS[k][0]}</span> ${esc(FLAGS[k][1])}`).join("<br>")}</p>` : ""}
    </section>`;
  }

  /** Price points for the selected range: intraday for 1D/5D, daily closes otherwise, live price appended. */
  function pricePoints(t) {
    const q = Q[t] || {};
    const r = state.pxRange;
    if (r === "1D" || r === "5D") {
      let pts = (q.intraday || []).slice();
      let base = r === "1D" ? q.prevClose : pts.length ? pts[0][1] : null;
      if (r === "1D" && pts.length) {
        const lastDay = dayNY(pts[pts.length - 1][0]);
        const today = pts.filter(([ts]) => dayNY(ts) === lastDay);
        // One live tick on a new day (before the open, or before quotes.json catches up) is not a
        // chart: show the last full session instead, as quote apps do before the open.
        if (today.length < 2 && today.length < pts.length) {
          const prevDay = dayNY(pts[pts.length - today.length - 1][0]);
          pts = pts.filter(([ts]) => dayNY(ts) === prevDay);
          base = pts[0][1];
        } else pts = today;
      }
      return { pts: pts.map(([ts, p]) => [ts * 1000, p]), base, intraday: true };
    }
    const h = histOf(t);
    if (!h) return { pts: [], base: null };
    const now = Date.now();
    const start = r === "YTD" ? Date.UTC(new Date().getUTCFullYear(), 0, 1) : r === "Max" ? 0 : now - PX_RANGES.find(([k]) => k === r)[1] * 86400000;
    const pts = [];
    h.ms.forEach((ms, i) => { if (ms >= start) pts.push([ms, h.c[i]]); });
    if (q.price && q.time && (!pts.length || q.time * 1000 - pts[pts.length - 1][0] > 12 * 3600000)) pts.push([q.time * 1000, q.price]);
    else if (q.price && pts.length) pts[pts.length - 1][1] = q.price;
    return { pts, base: pts.length ? pts[0][1] : null };
  }
  function coFigure(s) {
    const t = s.ticker;
    const label = { "1D": "today", "5D": "past 5 days", "1M": "past month", "6M": "past 6 months", YTD: "year to date", "1Y": "past year", "5Y": "past 5 years", Max: "past 10 years" }[state.pxRange];
    if (!pxOf(t)) return `<span class="figure-value">${price(s.price)}</span><span class="muted">13F quarter-end price</span>`;
    if (state.pxRange === "1D" || state.coMode !== "price") return `<span class="figure-value">${live("px", t)}</span>${live("pillLg", t)}<span class="figure-chg">${live("chgabs", t)}</span><span class="muted">today</span>`;
    const { base } = pricePoints(t);
    const p = pxOf(t);
    if (!base) return `<span class="figure-value">${live("px", t)}</span>${live("pillLg", t)}<span class="muted">today</span>`;
    const pts = pricePoints(t).pts;
    const span = state.pxRange === "Max" ? Infinity : state.pxRange === "YTD" ? null : (PX_RANGES.find(([k]) => k === state.pxRange) || [0, 0])[1];
    const short = pts.length && (state.pxRange === "Max" || (span && pts[0][0] - (Date.now() - span * 86400000) > 7 * 86400000));
    const label2 = short ? `since ${dateL(new Date(pts[0][0]).toISOString().slice(0, 10))}` : label;
    return `<span class="figure-value">${live("px", t)}</span>${pill(p / base - 1)}<span class="figure-chg ${p >= base ? "txt-up" : "txt-down"}">${p >= base ? "+" : "−"}${price(Math.abs(p - base)).slice(1)}</span><span class="muted">${label2}</span>`;
  }
  function drawCoChart(s) {
    const host = $("co-chart");
    if (!host) return;
    lastChartDraw = Date.now();
    const c = s.cusip;
    const per = D.meta.periods;
    if (state.coMode === "price") {
      const intradayRange = ["1D", "5D"].includes(state.pxRange);
      // A live trade can add a point before quotes.json lands; one point is not a chart, so load the day first.
      const hasDay = () => Q[s.ticker] && Q[s.ticker].intraday && Q[s.ticker].intraday.length && (intradayLoaded || pricePoints(s.ticker).pts.length >= 2);
      if (intradayRange && !hasDay()) {
        if (s.lite) { host.innerHTML = '<p class="empty-state">Intraday prices for this company are not available yet. Choose 1M or longer.</p>'; return; }
        host.innerHTML = '<p class="empty-state">Loading today’s prices…</p>';
        loadIntraday().then(() => {
          if (bySlug(state.slug) !== s || state.coMode !== "price") return;
          if (hasDay()) drawCoChart(s);
          else if ($("co-chart")) $("co-chart").innerHTML = '<p class="empty-state">Intraday prices are not available. Choose 1M or longer.</p>';
        });
        return;
      }
      const { pts, base, intraday } = pricePoints(s.ticker);
      if (pts.length < 2) { host.innerHTML = `<p class="empty-state">${H || histOf(s.ticker) ? "No price history for this range." : "Loading price history…"}</p>`; return; }
      if (state.cmp && s.ticker !== "SPY") {
        // The S&P 500 series lives in history.json / quotes.json; fetch them the first time.
        const need = intraday ? !(Q.SPY && Q.SPY.intraday && Q.SPY.intraday.length) : !(H && H.SPY);
        if (need) {
          (intraday ? loadIntraday() : loadHistory()).then(() => { if (bySlug(state.slug) === s && state.cmp) drawCoChart(s); });
          if (!(intraday ? Q.SPY && Q.SPY.intraday : H)) { host.innerHTML = '<p class="empty-state">Loading the S&amp;P 500…</p>'; return; }
        }
        drawCompare(host, s, pts, intraday);
        return;
      }
      const last = pts[pts.length - 1][1];
      const fmtX = intraday
        ? (state.pxRange === "1D" ? (i) => timeNY(pts[i][0] / 1000) : (i) => dayNY(pts[i][0] / 1000))
        : (i) => new Date(pts[i][0]).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", " ’");
      const tip = intraday
        ? (i) => `<strong>${dayNY(pts[i][0] / 1000)}, ${timeNY(pts[i][0] / 1000)} ET</strong>`
        : (i) => `<strong>${dateL(new Date(pts[i][0]).toISOString().slice(0, 10))}</strong>`;
      lineChart(host, {
        series: [{ name: "Price", color: last >= base ? "var(--pos-line)" : "var(--neg-line)", values: pts.map((p) => p[1]) }],
        dates: pts.map((p) => p[0]), height: 280, fmt: price, axisFmt: (v) => "$" + trim(compact(v)), ref: base, xLabel: fmtX, tipTitle: tip,
      });
      return;
    }
    const i0 = rangeStart(per.length);
    const k = state.coMode === "shares" ? 0 : 1;
    const series = MGRS.filter((id) => holder(c, id)).map((id) => ({ name: MGR_NAME[id], color: mColor(id), values: holder(c, id).series.slice(i0).map((x) => (x[0] ? x[k] : null)) }));
    lineChart(host, { series, dates: per.slice(i0), height: 280, fmt: k ? usd : (v) => num(v) + " shares", axisFmt: k ? axisUsd : axisNum });
  }

  // ---------- alerts for one company: Trintel's own notifications ----------
  function alertPanel(s) {
    const on = isWatched(s.ticker);
    const pushOn = !!(nprefs.push && canNotify() && Notification.permission === "granted");
    const browserOn = !!(nprefs.browser && canNotify() && Notification.permission === "granted");
    const t = esc(s.ticker);
    const text = !on ? `Follow ${t} to get a Trintel notification for each of its SEC filings (8-K, 10-Q/10-K, Big Three 13G/13D).`
      : pushOn ? `${t} is in your watchlist: Trintel notifies you of each new filing, even when the site is closed.`
      : browserOn ? `${t} is in your watchlist: new filings show as notifications while Trintel is open. Turn on push notifications to get them with the site closed.`
      : `${t} is in your watchlist. Turn on notifications to hear about each new filing.`;
    const btn = !on ? `<button type="button" class="btn primary" data-follow="${t}" aria-pressed="false">☆ Follow ${t}</button>`
      : (pushOn ? "" : `<button type="button" class="btn primary" data-open-notify>Turn on notifications</button>`) + `<button type="button" class="btn" data-unwatch="${t}">Unfollow</button>`;
    return `<div class="ap-row"><div><b>Notifications for ${t}</b><p>${text}</p></div><div class="ap-btns">${btn}</div></div>`;
  }
  /** Watched companies outside the main feed: check their own file for new filings every 5 minutes. */
  let watchCheckAt = 0;
  async function checkWatchFilings() {
    if (Date.now() - watchCheckAt < 5 * 60000 || !watch.length) return;
    watchCheckAt = Date.now();
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem("mrfink.watchSeen") || "{}"); } catch (e) { seen = {}; }
    const tracked = new Set(Object.values(D.securities).filter((x) => !x.lite).map((x) => x.ticker));
    const fresh = [];
    for (const t of watch.filter((x) => !tracked.has(x) && (emergingAll().some((r) => r.ticker === x) || (D.meta.coPages || []).includes(x)))) {
      try {
        const r = await fetch(`data/co/${slugOf(t)}.json?t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) continue;
        const { security } = await r.json();
        const acc = (security.filings || []).map((e) => e.accession);
        if (seen[t]) fresh.push(...(security.filings || []).filter((e) => !seen[t].includes(e.accession)));
        seen[t] = acc;
        if (D.securities[security.cusip]) D.securities[security.cusip].filings = security.filings;
      } catch (e) { /* try again next time */ }
    }
    try { localStorage.setItem("mrfink.watchSeen", JSON.stringify(seen)); } catch (e) { /* storage unavailable */ }
    if (fresh.length) { browserNotify(fresh, true); toast(`New filing: ${feedTitle(fresh[0])[0]}`); }
    updateBell();
  }

  // ---------- export ----------
  /** Download rows as a CSV file that opens in Excel. cols: [header, value(row)]; numbers stay numbers. */
  function downloadCSV(name, cols, rows) {
    const cell = (v) => {
      if (v == null || (typeof v === "number" && !isFinite(v))) return "";
      if (typeof v === "number") return String(Math.round(v * 1e6) / 1e6);
      const t = String(v);
      return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const lines = [cols.map((c) => cell(c[0])).join(",")].concat(rows.map((r) => cols.map((c) => cell(c[1](r))).join(",")));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `trintel-${name}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast(`Downloaded ${rows.length} rows`);
  }
  const pc = (x) => (x == null ? null : x * 100);  // fractions as percent numbers
  function exportHome() {
    const v = view();
    const total = v.totals[D.meta.periods.length - 1];
    const S = (r) => sec(r.cusip), F = (r) => S(r).fundamentals || {};
    downloadCSV(`${state.view}-top-${v.rows.length}`, [
      ["Rank", (r) => r.rank], ["Ticker", (r) => S(r).ticker], ["Company", (r) => niceName(S(r).name)], ["Sector", (r) => S(r).sector], ["Industry", (r) => S(r).industry],
      ["Price ($)", (r) => pxOf(S(r).ticker)], ["Today (%)", (r) => pc(dayChg(S(r).ticker))], ["Market cap ($)", (r) => mcapOf(S(r).ticker, F(r).sharesOutstanding, F(r).sharesAsOf)],
      [`13F value ${D.meta.latest} ($)`, (r) => r.value], ["Shares held", (r) => r.shares], ["% of book", (r) => pc(r.value / total)], ["Stake (%)", (r) => pc(r.ownership)],
      ["QoQ shares (%)", (r) => pc(r.qoq && r.qoq.dSharesPct)], ["QoQ net flow ($)", (r) => r.qoq && r.qoq.trade],
      ["YoY shares (%)", (r) => pc(r.yoy && r.yoy.dSharesPct)], ["YoY net flow ($)", (r) => r.yoy && r.yoy.trade],
      ["Since first held, shares (%)", (r) => pc(r.inception && r.inception.dSharesPct)], ["First held", (r) => r.inception && r.inception.period],
      ["Revenue TTM ($)", (r) => F(r).revenueTTM], ["Revenue growth (%)", (r) => pc(F(r).revenueGrowth)], ["Net margin (%)", (r) => pc(F(r).netMargin)],
      ["P/E", (r) => { const p = pxOf(S(r).ticker), e = F(r).epsTTM; return p && e > 0 ? p / e : null; }],
    ], homeSorted());
  }
  function exportEmerging() {
    const S = (r) => emSec(r);
    downloadCSV("emerging", [
      ["Ticker", (r) => r.ticker], ["Company", (r) => niceName(S(r).name)], ["Sector", (r) => S(r).sector], ["Industry", (r) => S(r).industry],
      ["Price ($)", (r) => pxOf(r.ticker) || r.price], ["Today (%)", (r) => pc(dayChg(r.ticker))], ["Market cap ($)", (r) => mcapOf(r.ticker, r.sharesOutstanding) || r.marketCap],
      ["Big Three stake (%)", (r) => pc(r.stake)], ["Stake change QoQ (pp)", (r) => pc(r.stakeChangeQoQ)], ["Stake change YoY (pp)", (r) => pc(r.stakeChangeYoY)],
      ["Managers buying", (r) => r.breadth], ["Net buying YoY ($)", (r) => r.flowYoY], ["Pattern", (r) => PATTERNS[r.pattern][0]],
      ["Revenue growth (%)", (r) => pc((S(r).fundamentals || {}).revenueGrowth)],
      ["Insiders bought 90d ($)", (r) => r.insiders && r.insiders.bought], ["Insiders sold 90d ($)", (r) => r.insiders && r.insiders.sold],
      ["Flags", (r) => liveFlags(r).map((k) => FLAGS[k][0]).join("; ")],
    ], emergingSorted());
  }
  function exportWatch() {
    downloadCSV("watchlist", [
      ["Ticker", (s) => s.ticker], ["Company", (s) => niceName(s.name)], ["Price ($)", (s) => pxOf(s.ticker)], ["Today (%)", (s) => pc(dayChg(s.ticker))],
      ["Market cap ($)", (s) => mcapNow(s.ticker)],
      ["Since 13F (%)", (s) => pc(since13F(s.ticker, s.price))],
    ], watchItems().map((r) => anySec(r.cusip)));
  }
  const exportBtn = (id) => `<button type="button" class="btn export" id="${id}"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20h14v-2H5v2zm7-18-5.5 5.5 1.42 1.42L11 5.83V16h2V5.83l3.08 3.09 1.42-1.42L12 2z" transform="rotate(180 12 11)"/></svg>Export to Excel</button>`;


  /** Company page: how much of the company the Big Three own, and everyone else. */
  function ownersDonut(c) {
    const items = MGRS.map((id) => ({ label: MGR_NAME[id], value: (holder(c, id) || {}).ownership || 0, color: mColor(id) })).filter((x) => x.value > 0);
    const b3 = items.reduce((a, x) => a + x.value, 0);
    if (!items.length || b3 <= 0 || b3 > 1) return "";
    return `<div class="owners"><b class="owners-h">Who owns the company</b><span class="note">share of all shares outstanding</span>${donut(items.concat([{ label: "All other holders", value: 1 - b3, color: "#dadce0" }]), { center: pct(b3, 1, false), sub: "Big Three", fmt: () => "" })}</div>`;
  }
  // ---------- analytics: the Big Three's books in charts (all from the live 13F data) ----------
  const AN_TABS = [["brief", "Executive brief"], ["overview", "Overview"], ["activity", "Activity"], ["sectors", "Sectors"], ["flows", "Sector flows (ETFs)"], ["peers", "Peers"], ["managers", "Managers"]];
  state.an = { view: "big3", tab: "brief" };
  const SHORT_SECTOR = { "Information Technology": "Technology", "Communication Services": "Communications", "Consumer Discretionary": "Discretionary", "Consumer Staples": "Staples" };
  const secOf = (r) => (sec(r.cusip) || {}).sector || "Other";
  /** Top-50 rows grouped by sector: value now and a quarter ago, net trading, number of names. */
  function sectorAgg(rows) {
    const m = new Map();
    for (const r of rows) {
      const k = secOf(r);
      const g = m.get(k) || { label: k, value: 0, prev: 0, trade: 0, n: 0 };
      g.value += r.value;
      g.prev += r.value - ((r.qoq && r.qoq.dValue) || 0);
      g.trade += (r.qoq && r.qoq.trade) || 0;
      g.n += 1;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.value - a.value);
  }
  const secColor = (k) => SECTOR_COLOR[k] || "#9aa0a6";
  // Each sector opens a sector fund: the Select Sector SPDR, or in a manager view that issuer's own.
  // [SPDR (State Street), Vanguard, iShares (BlackRock)], as in pipeline/etfs.py
  const SECTOR_ETF = { "Information Technology": ["XLK", "VGT", "IYW"], "Communication Services": ["XLC", "VOX", "IYZ"], "Consumer Discretionary": ["XLY", "VCR", "IYC"],
    "Consumer Staples": ["XLP", "VDC", "IYK"], "Energy": ["XLE", "VDE", "IYE"], "Financials": ["XLF", "VFH", "IYF"], "Health Care": ["XLV", "VHT", "IYH"],
    "Industrials": ["XLI", "VIS", "IYJ"], "Materials": ["XLB", "VAW", "IYM"], "Real Estate": ["XLRE", "VNQ", "IYR"], "Utilities": ["XLU", "VPU", "IDU"] };
  const secHref = (k) => (SECTOR_ETF[k] ? `#etfs/${SECTOR_ETF[k][{ vanguard: 1, blackrock: 2 }[state.an.view] || 0]}` : null);
  /** Donut with a legend. items: [{label, value, color, href?}] */
  function donut(items, { center = "", sub = "", fmt = usd } = {}) {
    const tot = items.reduce((a, x) => a + Math.max(0, x.value), 0) || 1;
    const R = 80, r = 52, C = 100;
    let a0 = -Math.PI / 2;
    const arcs = items.filter((x) => x.value > 0).map((x) => {
      const a1 = a0 + (x.value / tot) * Math.PI * 2 - 0.0001;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad, ang) => `${(C + rad * Math.cos(ang)).toFixed(2)},${(C + rad * Math.sin(ang)).toFixed(2)}`;
      const d = `M${p(R, a0)}A${R},${R} 0 ${large} 1 ${p(R, a1)}L${p(r, a1)}A${r},${r} 0 ${large} 0 ${p(r, a0)}Z`;
      a0 = a1 + 0.0001;
      return `<path d="${d}" fill="${x.color}"><title>${esc(x.label)}: ${pct(x.value / tot, 1, false)}</title></path>`;
    }).join("");
    const legend = items.map((x) => {
      const nm = x.href ? `<a href="${x.href}">${esc(x.label)}</a>` : esc(x.label);
      return `<div class="dl-row"><i style="background:${x.color}"></i><span class="dl-nm">${nm}</span><b>${pct(x.value / tot, 1, false)}</b><span class="muted">${fmt(x.value)}</span></div>`;
    }).join("");
    return `<div class="donut"><svg viewBox="0 0 200 200" role="img" aria-label="${esc(sub)}: ${esc(center)}">${arcs}<text x="100" y="98" text-anchor="middle" class="dn-c">${esc(center)}</text><text x="100" y="118" text-anchor="middle" class="dn-s">${esc(sub)}</text></svg><div class="dl">${legend}</div></div>`;
  }
  /** Horizontal bars. items: [{label, value, href?, color?, title?}]; signed values draw both ways from zero. */
  function hbars(items, { fmt = usdS, color = "var(--accent)" } = {}) {
    const max = Math.max(...items.map((x) => Math.abs(x.value)), 1e-9);
    const signed = items.some((x) => x.value < 0) && items.some((x) => x.value > 0);
    return `<div class="hb">${items.map((x) => {
      const w = (Math.abs(x.value) / max) * (signed ? 50 : 100);
      const left = signed ? (x.value < 0 ? 50 - w : 50) : 0;
      const lab = x.href ? `<a href="${x.href}">${esc(x.label)}</a>` : esc(x.label);
      return `<div class="hb-row"${x.title ? ` title="${esc(x.title)}"` : ""}><span class="hb-k">${lab}</span><span class="hb-t${signed ? " mid" : ""}"><i style="left:${left.toFixed(2)}%;width:${Math.max(0.5, w).toFixed(2)}%;background:${x.color || color}"></i></span><b class="hb-n">${fmt(x.value)}</b></div>`;
    }).join("")}</div>`;
  }
  const panelH = (cls, title, note, body, foot = "") => `<section class="an-p ${cls}"><div class="an-h"><h2>${title}</h2>${note ? `<span class="note">${note}</span>` : ""}</div><div class="an-b">${body}</div>${foot ? `<p class="foot an-f">${foot}</p>` : ""}</section>`;
  const coPage = (t) => !!t && (bySlug(slugOf(t)) || emergingAll().some((x) => x.ticker === t) || (D.meta.coPages || []).includes(t));
  const linkOf = (t) => (coPage(t) ? `#t-${slugOf(t)}` : null);
  function anKpis(v) {
    const rows = v.rows, n = v.totals.length, last = v.totals[n - 1], prev = v.totals[n - 2];
    const top10 = rows.slice(0, 10).reduce((a, r) => a + r.value, 0);
    const flow = rows.reduce((a, r) => a + ((r.qoq && r.qoq.trade) || 0), 0);
    const added = rows.filter((r) => r.qoq && ["added", "new"].includes(r.qoq.status)).length;
    const trimmed = rows.filter((r) => r.qoq && ["trimmed", "exited"].includes(r.qoq.status)).length;
    const secs = sectorAgg(rows), s50 = rows.reduce((a, r) => a + r.value, 0);
    const k = [
      [tm("13F portfolio value", "13F (Form 13F-HR)"), `<span data-live="b13f" data-t="${state.an.view}">${liveVal("b13f", state.an.view)}</span>`, `at today’s prices · ${usd(last)} on ${dateL(D.meta.latest)}, ${signed(last / prev - 1)} vs ${qlabel(D.meta.periods[n - 2])}`],
      ["Positions", v.positions.toLocaleString("en-US"), "securities in the filings"],
      [tm("Top 10 weight", "Concentration"), pct(top10 / last, 1, false), "of the whole portfolio"],
      [tm(`Net buying, top ${D.meta.topN}`, "Net buying (net flow)"), `<span class="${flow >= 0 ? "txt-up" : "txt-down"}">${usdS(flow)}</span>`, "Δ shares × quarter-end price"],
      [tm("Added / trimmed", "Added, trimmed, new, sold out"), `<span class="pair"><span class="txt-up">${added}</span><span class="muted">/</span><span class="txt-down">${trimmed}</span></span>`, `of the top ${D.meta.topN}`],
      [tm("Largest sector", "Sector"), esc(SHORT_SECTOR[secs[0].label] || secs[0].label), `${pct(secs[0].value / s50, 1, false)} of the top ${D.meta.topN}`],
    ];
    return `<div class="kpis">${k.map(([l, val, sub]) => `<div class="kpi"><span class="kl">${l}</span><span class="kv2">${val}</span><span class="ks">${sub}</span></div>`).join("")}</div>`;
  }
  function anOverview(v) {
    const rows = v.rows, n = v.totals.length, total = v.totals[n - 1];
    const secs = sectorAgg(rows);
    const shown = secs.length === 8 ? 8 : 7;  // a single sector left over is named, not "Other sectors"
    const top = secs.slice(0, shown), rest = secs.slice(shown).reduce((a, x) => a + x.value, 0);
    const dItems = top.map((x) => ({ label: x.label, value: x.value, color: secColor(x.label), href: secHref(x.label) })).concat(rest ? [{ label: "Other sectors", value: rest, color: "#bdc1c6" }] : []);
    const prevV = rows.reduce((a, r) => a + r.value - ((r.qoq && r.qoq.dValue) || 0), 0);
    const flow = rows.reduce((a, r) => a + ((r.qoq && r.qoq.trade) || 0), 0);
    const pe = rows.reduce((a, r) => a + ((r.qoq && r.qoq.priceEffect) || 0), 0);
    const now = rows.reduce((a, r) => a + r.value, 0);
    const per = D.meta.periods;
    return `<div class="an-grid">
      ${panelH("w12", "13F portfolio value", `${qlabel(per[0])} to ${qlabel(per[n - 1])}, every reported position`, '<div class="chart" id="an-total"></div>')}
      ${panelH("w6", "Sector mix", `top ${D.meta.topN} holdings by market value`, donut(dItems, { center: usd(secs.reduce((a, x) => a + x.value, 0)), sub: `top ${D.meta.topN}` }))}
      ${panelH("w6", "Top 10 holdings", `${pct(rows.slice(0, 10).reduce((a, r) => a + r.value, 0) / total, 1, false)} of the portfolio`, hbars(rows.slice(0, 10).map((r) => { const c = sec(r.cusip); return { label: c.ticker, value: r.value, href: `#t-${slugOf(c.ticker)}`, color: secColor(c.sector), title: niceName(c.name) }; }), { fmt: usd }))}
      ${panelH("w12", `What moved the top ${D.meta.topN} last quarter`, `${qlabel(per[n - 2])} to ${qlabel(per[n - 1])}`,
        `<div class="bridge4"><div><span class="kl">Value ${qlabel(per[n - 2])}</span><b>${usd(prevV)}</b></div><div><span class="kl">Net buying</span><b class="${flow >= 0 ? "txt-up" : "txt-down"}">${usdS(flow)}</b></div><div><span class="kl">Price effect</span><b class="${pe >= 0 ? "txt-up" : "txt-down"}">${usdS(pe)}</b></div><div><span class="kl">Value ${qlabel(per[n - 1])}</span><b>${usd(now)}</b></div></div>`,
        "Net buying = change in shares × quarter-end price. Price effect = the change in price on the shares held a quarter earlier.")}
    </div>`;
  }
  const tkA = (t) => { const h = linkOf(t); return h ? `<a href="${h}"><b>${esc(t)}</b></a>` : `<b>${esc(t)}</b>`; };
  /** Shares received rather than bought (a stock merger, a spin-off), left out of the largest buys. */
  function notBought(m) {
    const a = m.actions || [];
    if (!a.length) return "";
    return `<span>Not counted as buying, shares received rather than bought:</span> ${a.map((x) => `${tkA(x.ticker)} <span>${x.kind === "merger" ? "in the merger with" : "spun off from"} ${esc(niceName(x.fromName))}${x.fromTicker ? ` (${esc(x.fromTicker)})` : ""}</span>`).join(", ")}.`;
  }
  /** Companies that left every Big Three book (acquired for cash, delisted), left out of the largest sells. */
  function notSold(m) {
    const g = m.gone || [];
    return g.length ? `<span>Not counted as sales:</span> ${g.map((r) => tkA(r.ticker)).join(", ")} <span>left every Big Three book (acquired or delisted).</span>` : "";
  }
  function anActivity(v) {
    const rows = v.rows;
    const fromMoves = !!v.moves;
    const buys = fromMoves ? v.moves.bought.slice(0, 10).map((r) => ({ label: r.ticker, value: r.flow, href: linkOf(r.ticker), title: niceName(r.name) }))
      : rows.filter((r) => r.qoq && r.qoq.trade > 0).sort((a, b) => b.qoq.trade - a.qoq.trade).slice(0, 10).map((r) => ({ label: sec(r.cusip).ticker, value: r.qoq.trade, href: linkOf(sec(r.cusip).ticker) }));
    const sells = fromMoves ? v.moves.sold.slice(0, 10).map((r) => ({ label: r.ticker, value: r.flow, href: linkOf(r.ticker), title: niceName(r.name) }))
      : rows.filter((r) => r.qoq && r.qoq.trade < 0).sort((a, b) => a.qoq.trade - b.qoq.trade).slice(0, 10).map((r) => ({ label: sec(r.cusip).ticker, value: r.qoq.trade, href: linkOf(sec(r.cusip).ticker) }));
    const st = (k) => rows.filter((r) => r.qoq && (Array.isArray(k) ? k.includes(r.qoq.status) : r.qoq.status === k)).length;
    const counts = [["Added", st(["added", "new"]), "var(--pos-line)"], ["Trimmed", st(["trimmed", "exited"]), "var(--neg-line)"], ["Unchanged", st("unchanged"), "#bdc1c6"]].filter((x) => x[1]).map(([label, value, color]) => ({ label, value, color }));
    const movers = rows.filter((r) => r.qoq && r.qoq.dSharesPct != null).sort((a, b) => Math.abs(b.qoq.dSharesPct) - Math.abs(a.qoq.dSharesPct)).slice(0, 10)
      .map((r) => { const c = sec(r.cusip); return { label: c.ticker, value: r.qoq.dSharesPct, href: `#t-${slugOf(c.ticker)}`, color: r.qoq.dSharesPct >= 0 ? "var(--pos-line)" : "var(--neg-line)", title: niceName(c.name) }; });
    const scope = fromMoves ? `whole portfolio, ${v.positions.toLocaleString("en-US")} securities` : `top ${D.meta.topN}`;
    return `<div class="an-grid">
      ${panelH("w6", "Largest buys", `net buying last quarter · ${scope}`, hbars(buys, { color: "var(--pos-line)" }), fromMoves ? notBought(v.moves) : "")}
      ${panelH("w6", "Largest sells", `net selling last quarter · ${scope}`, hbars(sells.map((x) => ({ ...x, value: Math.abs(x.value) })), { color: "var(--neg-line)", fmt: (x) => usdS(-x) }), fromMoves ? notSold(v.moves) : "")}
      ${panelH("w5", "Position actions", `top ${D.meta.topN} holdings`, donut(counts, { center: String(rows.length), sub: "positions", fmt: (x) => `${x} names` }))}
      ${panelH("w7", "Biggest share-count changes", `top ${D.meta.topN}, shares vs the previous quarter`, hbars(movers, { fmt: (x) => pct(x, 2) }))}
      ${fromMoves ? panelH("w12", "Biggest moves last quarter", `all ${v.positions.toLocaleString("en-US")} securities`,
        `<div class="tabs" role="group" aria-label="Direction">${[["bought", "Bought"], ["sold", "Sold"]].map(([k, l]) => `<button type="button" class="tab" data-movers="${k}" aria-pressed="${state.movers === k}">${l}</button>`).join("")}</div>
        <div class="list">${wholeBookMoves(v)}</div>
        <button type="button" class="more" data-moves-more>${state.movesMore ? "Show fewer" : `Show top ${v.moves[state.movers].length}`}</button>`,
        "Net flow = change in shares × quarter-end price. Splits are adjusted, listing changes and spin-offs are netted into one line, shares received in a stock merger or spin-off are not counted as buying, and companies that left every Big Three book (acquired, delisted) are not counted as sales.") : ""}
    </div>`;
  }
  function anSectors(v) {
    const secs = sectorAgg(v.rows), tot = secs.reduce((a, x) => a + x.value, 0), ptot = secs.reduce((a, x) => a + x.prev, 0);
    const per = D.meta.periods, n = per.length;
    const body = secs.map((x) => {
      const w = x.value / tot, pw = x.prev / ptot;
      return `<tr><td class="l"><span class="mdot" style="background:${secColor(x.label)}"></span>${esc(x.label)}</td><td>${x.n}</td><td>${usd(x.value)}</td><td>${pct(w, 1, false)}</td><td>${pct(pw, 1, false)}</td><td>${signed(w - pw, (y) => pp(y))}</td><td>${signed(x.trade, usdS)}</td></tr>`;
    }).join("");
    return `<div class="an-grid">
      ${panelH("w6", "Allocation by sector", `top ${D.meta.topN} holdings`, donut(secs.map((x) => ({ label: x.label, value: x.value, color: secColor(x.label), href: secHref(x.label) })), { center: String(secs.length), sub: "sectors" }))}
      ${panelH("w6", "Net buying by sector", "last quarter", hbars(secs.map((x) => ({ label: SHORT_SECTOR[x.label] || x.label, value: x.trade, color: secColor(x.label), title: x.label, href: secHref(x.label) })).sort((a, b) => b.value - a.value)))}
      ${panelH("w12", "Sector table", "weights compare quarter-end values", `<div class="table-scroll flat"><table class="own-table"><thead><tr><th class="l" scope="col">Sector</th><th scope="col">Companies</th><th scope="col">Value</th><th scope="col">Weight</th><th scope="col">Weight ${qlabel(per[n - 2])}</th><th scope="col">Δ weight</th><th scope="col">Net buying</th></tr></thead><tbody>${body}</tbody></table></div>`)}
    </div>`;
  }
  function anManagers() {
    const per = D.meta.periods, n = per.length;
    const last = MGRS.map((id) => ({ id, v: D.views[id].totals[n - 1], p: D.views[id].totals[n - 2], now: (live13f(id) || {}).now || D.views[id].totals[n - 1] }));
    const sum = last.reduce((a, x) => a + x.now, 0);
    const body = last.map(({ id, v, p }) => {
      const vw = D.views[id], t10 = vw.rows.slice(0, 10).reduce((a, r) => a + r.value, 0), fl = vw.rows.reduce((a, r) => a + ((r.qoq && r.qoq.trade) || 0), 0);
      const src = (vw.sources || []).slice().sort((a, b) => (a.filed < b.filed ? 1 : -1))[0];
      return `<tr><td class="l"><a href="#analytics/${id}">${dot(id)}<b>${MGR_NAME[id]}</b></a></td><td data-live="b13f" data-t="${id}">${liveVal("b13f", id)}</td><td>${signed(v / p - 1)}</td><td>${vw.positions.toLocaleString("en-US")}</td><td>${pct(t10 / v, 1, false)}</td><td>${signed(fl, usdS)}</td><td class="l">${src ? `<a href="${src.url}" target="_blank" rel="noopener">${dateL(src.filed)}</a>${vw.sources.length > 1 ? ` <small class="muted">+${vw.sources.length - 1} filers</small>` : ""}` : "—"}</td></tr>`;
    }).join("");
    return `<div class="an-grid">
      ${panelH("w8", "13F portfolio value by manager", `${qlabel(per[0])} to ${qlabel(per[n - 1])}`, `<div class="legend">${MGRS.map((id) => `<span><i style="background:${mColor(id)}"></i>${MGR_NAME[id]}</span>`).join("")}</div><div class="chart" id="an-mgrs"></div>`)}
      ${panelH("w4", "Share of the Big Three", "at today’s prices", donut(last.map(({ id, now }) => ({ label: MGR_NAME[id], value: now, color: mColor(id), href: `#analytics/${id}` })), { center: usd(sum), sub: "combined" }))}
      ${panelH("w12", "Manager comparison", "", `<div class="table-scroll flat"><table class="own-table"><thead><tr><th class="l" scope="col">Manager</th><th scope="col">13F value today</th><th scope="col">Quarter change</th><th scope="col">Positions</th><th scope="col">Top 10 weight</th><th scope="col">Net buying, top ${D.meta.topN}</th><th class="l" scope="col">Latest filing</th></tr></thead><tbody>${body}</tbody></table></div>`)}
    </div>`;
  }

  // ----- sector money through the Big Three's sector ETFs (each fund's own reported flows, N-PORT) -----
  const flowMgrs = (view) => (view === "big3" ? MGRS : [view]);
  /** Per sector: money into the view's sector funds (all three issuers, or one) in one calendar quarter. */
  function etfSectorFlows(view) {
    if (!ETF) return null;
    return Object.entries(ETF.sectors).map(([sector, by]) => {
      const flows = flowMgrs(view).map((m) => { const f = etfByTicker(by[m]); return { m, f, fl: f && f.flow }; });
      const known = flows.filter((x) => x.fl);
      const total = known.reduce((a, x) => a + x.fl.flow, 0);
      const base = known.reduce((a, x) => a + (x.f.netAssets || 0), 0);
      return { sector, flows, total, pct: known.length && base ? total / base : null, n: known.length };
    }).filter((x) => x.n).sort((a, b) => b.total - a.total);
  }
  const flowScope = (view) => (view === "big3" ? "SPDR, Vanguard and iShares sector funds" : `${ISSUER[view]} sector funds`);
  const flowQ = () => (ETF && ETF.flowQuarter ? qlabel(ETF.flowQuarter) : null);
  function anFlows(v) {
    const view = state.an.view, fl = etfSectorFlows(view);
    if (!fl) return etfMissing();
    const ms = flowMgrs(view), q = flowQ();
    const thirteen = new Map(sectorAgg(v.rows).map((x) => [x.label, x.trade]));
    const cell = (x) => {
      if (!x.f) return '<span class="na">—</span>';
      const val = x.fl ? `<span${x.fl.in != null ? ` title="In ${usd(x.fl.in)} · out ${usd(x.fl.out)}"` : ""}>${signed(x.fl.flow, usdS)}</span>` : '<span class="na">—</span>';
      return `<a href="#etfs/${x.f.ticker}" class="tk-link">${esc(x.f.ticker)}</a> ${val}`;
    };
    const body = fl.map((x) => `<tr><td class="l"><span class="mdot" style="background:${secColor(x.sector)}"></span>${esc(x.sector)}</td>${x.flows.map((y) => `<td>${cell(y)}</td>`).join("")}${ms.length > 1 ? `<td><b>${signed(x.total, usdS)}</b></td>` : ""}<td>${signed(x.pct)}</td><td>${thirteen.has(x.sector) ? signed(thirteen.get(x.sector), usdS) : '<span class="na">—</span>'}</td></tr>`).join("");
    const when = q ? `${q}, as reported by each fund` : "latest reports";
    const other = q && q !== qlabel(D.meta.latest) ? ` <span>The ETF figures are for ${q}, the latest quarter every fund has reported; the 13F column is for ${qlabel(D.meta.latest)}.</span>` : "";
    return `<div class="an-grid">
      ${panelH("w6", "Money into sector ETFs", `${flowScope(view)} · ${when}`, hbars(fl.map((x) => ({ label: SHORT_SECTOR[x.sector] || x.sector, value: x.total, color: x.total >= 0 ? "var(--pos-line)" : "var(--neg-line)", title: x.sector, href: secHref(x.sector) }))))}
      ${panelH("w6", "Flow as % of fund assets", "the quarter’s flow ÷ the funds’ latest reported net assets", hbars(fl.filter((x) => x.pct != null).sort((a, b) => b.pct - a.pct).map((x) => ({ label: SHORT_SECTOR[x.sector] || x.sector, value: x.pct, color: x.pct >= 0 ? "var(--pos-line)" : "var(--neg-line)", title: x.sector, href: secHref(x.sector) })), { fmt: (y) => pct(y, 1) }))}
      ${panelH("w12", "Sector flows, fund by fund", when, `<div class="table-scroll flat"><table class="own-table"><thead><tr><th class="l" scope="col">Sector</th>${ms.map((m) => `<th scope="col" data-etf-issuer>${ISSUER[m]}</th>`).join("")}${ms.length > 1 ? '<th scope="col">Total flow</th>' : ""}<th scope="col">% of assets</th><th scope="col">13F net buying, top ${D.meta.topN}</th></tr></thead><tbody>${body}</tbody></table></div>`,
        `<span>Flow = money investors put into a fund minus what they took out (shares created and dividends reinvested, minus shares redeemed), as the fund reports it month by month on Form N-PORT, added up over the same calendar quarter for every fund. Hover a number for the money in and out. Vanguard figures cover the whole fund, including its mutual fund share classes.</span>${other}`)}
    </div>`;
  }
  // ----- peer group: the largest US banks, side by side -----
  function peerRows(gid) {
    const g = (D.meta.peers || {})[gid];
    return g ? g.rows : [];
  }
  /** A peer row's stake and changes for the view: the Big Three together, or one manager. */
  function peerView(r, view) {
    if (view === "big3") return { own: r.ownership, qoq: r.qoq, yoy: r.yoy };
    return { own: (r.byManager || {})[view], qoq: (r.qoqBy || {})[view] || null, yoy: (r.yoyBy || {})[view] || null };
  }
  const median = (xs) => { const a = xs.filter((x) => x != null).sort((x, y) => x - y); return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : null; };
  function anPeers() {
    const view = state.an.view, who = view === "big3" ? "Big Three" : MGR_NAME[view];
    const rows = peerRows("banks").map((r) => ({ ...r, ...peerView(r, view) }));
    if (!rows.length) return '<p class="empty-state">No peer data yet.</p>';
    const med = median(rows.map((r) => r.own));
    const body = rows.map((r, i) => {
      const href = linkOf(r.ticker);
      const p = pxOf(r.ticker);
      const mc = mcapOf(r.ticker, r.sharesOutstanding);
      const pe = p && r.epsTTM > 0 ? p / r.epsTTM : null;
      const tk = `<span class="tk" style="--tk:${secColor("Financials")}">${esc(r.ticker)}</span>`;
      return `<tr class="${i === 0 ? "focus" : ""}"><td class="l fz fz-em">${href ? `<a class="co" href="${href}">` : '<span class="co">'}${tk}<span class="co-nm"><b>${esc(niceName(r.name))}</b></span>${href ? "</a>" : "</span>"}</td>
        <td>${live("px", r.ticker)}</td><td>${live("pill", r.ticker)}</td><td>${mc ? usd(mc) : '<span class="na">—</span>'}</td>
        <td><b>${pct(r.own, 1, false)}</b></td>${MGRS.map((m) => `<td>${pct(r.byManager[m], 1, false)}</td>`).join("")}
        <td>${r.qoq ? pill(r.qoq.dSharesPct, { sm: true }) : '<span class="na">—</span>'}</td><td>${r.qoq ? signed(r.qoq.trade, usdS) : '<span class="na">—</span>'}</td>
        <td>${r.yoy ? pill(r.yoy.dSharesPct, { sm: true }) : '<span class="na">—</span>'}</td><td>${pe ? mult(pe) : '<span class="na">—</span>'}</td><td>${pct(r.roe, 1, false)}</td></tr>`;
    }).join("");
    const bars = rows.filter((r) => r.own != null).sort((a, b) => b.own - a.own).map((r) => ({ label: r.ticker, value: r.own, href: linkOf(r.ticker), color: r === rows[0] ? "var(--accent)" : "#9aa0a6", title: niceName(r.name) }));
    const flows = rows.filter((r) => r.qoq).sort((a, b) => b.qoq.trade - a.qoq.trade).map((r) => ({ label: r.ticker, value: r.qoq.trade, href: linkOf(r.ticker), color: r.qoq.trade >= 0 ? "var(--pos-line)" : "var(--neg-line)", title: niceName(r.name) }));
    return `<div class="an-grid">
      ${panelH("w6", `${who} stake`, `share of all shares outstanding · median ${pct(med, 1, false)}`, hbars(bars, { fmt: (y) => pct(y, 1, false) }))}
      ${panelH("w6", "Net buying last quarter", `${view === "big3" ? "Big Three combined" : who}, Δ shares × quarter-end price`, hbars(flows))}
      ${panelH("w12", "Largest U.S. banks", `${qlabel(D.meta.latest)} 13F · prices live`, `<div class="table-scroll flat"><table class="tbl peers"><thead><tr><th class="l fz fz-em" scope="col">Bank</th><th scope="col">Price</th><th scope="col">Today</th><th scope="col">Market cap</th><th scope="col">${who} stake</th>${MGRS.map((m) => `<th scope="col">${MGR_NAME[m]}</th>`).join("")}<th scope="col">QoQ shares</th><th scope="col">QoQ net flow</th><th scope="col">YoY shares</th><th scope="col">P/E</th><th scope="col">ROE</th></tr></thead><tbody>${body}</tbody></table></div>`,
        `Stake = shares held at the end of ${qlabel(D.meta.latest)} ÷ the latest shares outstanding the company reported. QoQ and YoY are the ${view === "big3" ? "Big Three’s combined" : `${who}’s`} changes in shares. Market cap and P/E use the live price with the latest reported shares and earnings. The first row is highlighted for comparison.`)}
    </div>`;
  }
  // ----- executive brief: what changed, in a handful of sentences with their numbers -----
  /** The brief's sentences for one manager view, keyed so Home can show the three that matter most. */
  function briefFacts(v, view) {
    const per = D.meta.periods, n = per.length, rows = v.rows;
    const tNow = v.totals[n - 1], tPrev = v.totals[n - 2];
    const flow = rows.reduce((a, r) => a + ((r.qoq && r.qoq.trade) || 0), 0);
    const pe = rows.reduce((a, r) => a + ((r.qoq && r.qoq.priceEffect) || 0), 0);
    const secs = sectorAgg(rows).slice().sort((a, b) => b.trade - a.trade);
    const top10 = rows.slice(0, 10).reduce((a, r) => a + r.value, 0) / tNow;
    const prevRows = rows.map((r) => r.value - ((r.qoq && r.qoq.dValue) || 0)).sort((a, b) => b - a);
    const top10p = prevRows.slice(0, 10).reduce((a, x) => a + x, 0) / tPrev;
    const buy = v.moves && v.moves.bought[0], sell = v.moves && v.moves.sold[0];
    const tk = tkA;
    const f = {};
    f.portfolio = `<li><span>The 13F portfolio is <b>${usd(tNow)}</b>, ${signed(tNow / tPrev - 1)} on the quarter.</span> <span>In the top ${D.meta.topN}, estimated net buying added <b>${usdS(flow)}</b> and prices added <b>${usdS(pe)}</b>.</span></li>`;
    if (secs.length) {
      const lo = secs[secs.length - 1];
      f.sectors = `<li><span>Within the top ${D.meta.topN}, most buying went into <b>${esc(secs[0].label)}</b> (${usdS(secs[0].trade)});</span> <span>${lo.trade < 0 ? "the most selling was in" : "the least buying was in"} <b>${esc(lo.label)}</b> (${usdS(lo.trade)}).</span></li>`;
    }
    if (buy && sell) f.buysell = `<li><span>Largest single buy: ${tk(buy.ticker)} (${usdS(buy.flow)}).</span> <span>Largest single sale: ${tk(sell.ticker)} (${usdS(sell.flow)}).</span></li>`;
    if (v.moves && (v.moves.actions || []).length) f.actions = `<li>${notBought(v.moves)}</li>`;
    f.top10 = `<li><span>The top 10 holdings are <b>${pct(top10, 1, false)}</b> of the portfolio, against ${pct(top10p, 1, false)} a quarter earlier.</span></li>`;
    return f;
  }
  function anBrief(v) {
    const per = D.meta.periods, n = per.length, rows = v.rows;
    const view = state.an.view, fl = etfSectorFlows(view), q = flowQ();
    const tk = tkA;
    const bf = briefFacts(v, view);
    const pts = [bf.portfolio, bf.sectors, bf.buysell, bf.actions, bf.top10].filter(Boolean);
    if (fl && fl.length) {
      const lo = fl[fl.length - 1];
      const via = view === "big3" ? "through their sector ETFs" : `through its ${ISSUER[view]} sector ETFs`;
      pts.push(`<li><span>${q ? `In ${q}, ${via}` : via[0].toUpperCase() + via.slice(1)}, the most money went into <b>${esc(fl[0].sector)}</b> (${usdS(fl[0].total)})</span> <span>${lo.total < 0 ? "and the most came out of" : "and the least into"} <b>${esc(lo.sector)}</b> (${usdS(lo.total)}).</span></li>`);
    }
    const peers = peerRows("banks").map((r) => ({ ...r, ...peerView(r, view) }));
    const p0 = peers[0];
    if (p0 && p0.own != null) {
      const own = peers.map((r) => r.own).filter((x) => x != null);
      const t = p0.qoq && p0.qoq.trade;
      const who = view === "big3" ? "the Big Three own" : `${MGR_NAME[view]} owns`;
      pts.push(`<li><span>Banks: ${who} <b>${pct(p0.own, 1, false)}</b> of ${tk(p0.ticker)}, against a median of ${pct(median(own), 1, false)} for the ${own.length} largest U.S. banks;</span>${t ? ` <span>last quarter ${view === "big3" ? "they" : "it"} ${t >= 0 ? "bought" : "sold"} ${usd(Math.abs(t))} of it.</span>` : ""}</li>`);
    }
    const secItems = sectorAgg(rows).map((x) => ({ label: SHORT_SECTOR[x.label] || x.label, value: x.trade, color: x.trade >= 0 ? "var(--pos-line)" : "var(--neg-line)", title: x.label, href: secHref(x.label) })).sort((a, b) => b.value - a.value);
    return `<div class="an-grid">
      ${panelH("w12", "Executive brief", `${qlabel(per[n - 1])} 13F · ${esc(MGR_NAME[state.an.view])}`, `<ul class="brief">${pts.join("")}</ul>`)}
      ${panelH("w6", "Where the 13F buying went", `net buying by sector, top ${D.meta.topN}`, hbars(secItems))}
      ${panelH("w6", "Where ETF money went", `${flowScope(view)}${q ? ` · ${q}` : ""}`, fl ? hbars(fl.map((x) => ({ label: SHORT_SECTOR[x.sector] || x.sector, value: x.total, color: x.total >= 0 ? "var(--pos-line)" : "var(--neg-line)", title: x.sector, href: secHref(x.sector) }))) : etfMissing())}
    </div>`;
  }
  function renderAnalytics() {
    const a = state.an, v = D.views[a.view];
    const per = D.meta.periods, n = per.length;
    if (["brief", "flows"].includes(a.tab)) needEtf("analytics");
    const body = { brief: anBrief, overview: anOverview, activity: anActivity, sectors: anSectors, flows: anFlows, peers: anPeers, managers: anManagers }[a.tab](v);
    $("app").innerHTML = `<div class="main an-main">
      <div class="hero">
        ${mgrPicker(a.view, (id) => `#analytics/${id}${a.tab === "brief" ? "" : "/" + a.tab}`)}
        <h1>${a.view === "big3" ? "BlackRock, Vanguard and State Street" : esc(v.name)}</h1>
        <p class="hero-sub">13F for ${qlabel(D.meta.latest)} · quarter ended ${dateL(D.meta.latest)}</p>
      </div>
      ${anKpis(v)}
      <div class="tabs" role="group" aria-label="Analytics view">${AN_TABS.map(([k, l]) => `<button type="button" class="tab" data-an-tab="${k}" aria-pressed="${a.tab === k}">${l}</button>`).join("")}</div>
      ${body}
      <p class="foot">From the managers’ Form 13F filings on SEC EDGAR (options positions are left out), the same data as the rest of Trintel, updated with every new filing. Top ${D.meta.topN} = the ${D.meta.topN} largest company holdings; ETFs and funds are left out. Sector ETF flows come from each fund’s Form N-PORT. Not investment advice.</p>
    </div>`;
    const app = $("app");
    app.querySelectorAll("[data-movers]").forEach((b) => b.addEventListener("click", () => { state.movers = b.dataset.movers; render(); }));
    app.querySelector("[data-moves-more]")?.addEventListener("click", () => { state.movesMore = !state.movesMore; render(); });
    app.querySelectorAll("[data-an-tab]").forEach((b) => b.addEventListener("click", () => { location.hash = `analytics/${a.view}${b.dataset.anTab === "brief" ? "" : "/" + b.dataset.anTab}`; }));
    if ($("an-total")) lineChart($("an-total"), { series: [{ name: "13F portfolio value", color: a.view === "big3" ? "var(--accent)" : mColor(a.view), values: v.totals }], dates: per, height: 260 });
    if ($("an-mgrs")) lineChart($("an-mgrs"), { series: MGRS.map((id) => ({ name: MGR_NAME[id], color: mColor(id), values: D.views[id].totals })), dates: per, height: 260 });
  }
  // ---------- watchlist page ----------
  /** Followed companies, as rows with a cusip (full record when loaded, else the Emerging row). */
  function watchItems() {
    return watch.map((t) => {
      const s = bySlug(slugOf(t)) || emergingAll().find((r) => r.ticker === t);
      if (!s && (D.meta.coPages || []).includes(t)) {
        loadCompany(slugOf(t)).then((ok) => { if (ok && ["watch", "home"].includes(state.page)) render(); }).catch(() => {});
      }
      return s || null;
    }).filter(Boolean);
  }
  const anySec = (c) => D.securities[c] || emergingAll().find((r) => r.cusip === c);
  /** Net insider buying, last 90 days: from the full record, else the Emerging row's summary. */
  function insNet(s) {
    const ins = s.insiders || (emergingAll().find((r) => r.cusip === s.cusip) || {}).insiders;
    if (!ins || (!ins.bought && !ins.sold)) return '<span class="na">—</span>';
    const net = ins.bought - ins.sold;
    return `<span class="${net >= 0 ? "txt-up" : "txt-down"}" title="Bought ${usd(ins.bought)} · sold ${usd(ins.sold)}">${usdS(net)}</span>`;
  }
  function renderWatch() {
    const items = watchItems().map((r) => anySec(r.cusip));
    const stake = (s) => { const h = D.securities[s.cusip] && holder(s.cusip, "big3"); const r = emergingAll().find((x) => x.cusip === s.cusip); return h && h.ownership != null ? h.ownership : r ? r.stake : null; };
    const since = (s) => since13F(s.ticker, s.price);
    const body = items.map((s) => `<tr data-slug="${slugOf(s.ticker)}">
        <td class="l fz fz-em"><a class="co" href="#t-${slugOf(s.ticker)}">${tkChip(s)}<span class="co-nm"><b>${esc(niceName(s.name))}</b><small>${esc(s.industry || s.sector || "")}</small></span></a></td>
        <td>${live("px", s.ticker)}</td><td>${live("pill", s.ticker)}</td><td>${live("mcap", s.ticker)}</td>
        <td class="sep">${stake(s) == null ? '<span class="na">n/a</span>' : pct(stake(s), 1, false)}</td>
        <td>${since(s) == null ? "—" : pill(since(s), { sm: true })}</td>
        <td>${insNet(s)}</td>
        <td><button type="button" class="btn" data-unwatch="${esc(s.ticker)}" aria-label="Remove ${esc(s.ticker)}">Remove</button></td>
      </tr>`).join("");
    const blk = WATCH_EXTRA.map((f) => f()).filter(Boolean);
    $("app").innerHTML = `<div class="main fy-main">
        <div class="hero">
          <h1>Watchlist</h1>
          <p class="hero-sub">Companies you follow, with live prices. Kept in this browser.</p>
        </div>
        ${blk.map((b) => b.strip).join("")}
        ${items.length ? `<div class="tools em-tools">${exportBtn("export-watch")}</div>` : ""}
        ${items.length ? `<div class="table-scroll"><table class="tbl">
          <thead><tr><th class="l fz fz-em" scope="col">Company</th><th scope="col">Price</th><th scope="col">Today</th><th scope="col">Market cap</th><th scope="col" class="sep">Big Three stake</th><th scope="col">Since 13F</th><th scope="col" title="Open-market insider buying minus selling, last 90 days (Form 4)">Insiders 90d</th><th scope="col"><span class="sr">Remove</span></th></tr></thead>
          <tbody>${body}</tbody></table></div>
          <p class="foot">Since 13F is the price change from the quarter-end price in the latest 13F (${dateL(D.meta.latest)}). Tap ★ on a company page to add it here; choose what you hear about in Alerts.</p>
          ${blk.length ? blk.map((b) => b.feed).join("") : watchFilings(items)}`
        : `<p class="empty-state">No companies yet. Open any company and tap ☆ to keep it here with a live price.</p>${blk.map((b) => b.feed).join("")}`}
      </div>`;
    $("app").querySelectorAll("tbody tr[data-slug]").forEach((tr) => tr.addEventListener("click", (e) => { if (!e.target.closest("a, button")) location.hash = "t-" + tr.dataset.slug; }));
    $("export-watch")?.addEventListener("click", exportWatch);
  }
  /** Latest filings by followed companies: the feed, plus the own filings of pages opened from data/co/. */
  function watchFilings(items) {
    const set = new Set(items.map((s) => s.ticker));
    const seen = new Set();
    const ev = (D.feed || []).filter((e) => (e.tickers || []).some((t) => set.has(t)))
      .concat(items.flatMap((s) => s.filings || []))
      .filter((e) => !seen.has(e.accession) && seen.add(e.accession))
      .sort((a, b) => (a.accepted < b.accepted ? 1 : -1)).slice(0, 12);
    if (!ev.length) return "";
    return `<section class="section" aria-labelledby="wf-h"><div class="section-head"><h2 id="wf-h">Latest filings from your watchlist</h2></div>
      <div class="list wrap">${ev.map((e) => { const [a, b] = feedTitle(e); return `<a href="${e.url}" target="_blank" rel="noopener"><span class="badge frep">${esc(e.form.replace("SCHEDULE ", "").replace("SC ", ""))}</span><span class="nm"><b>${esc(a)}</b><small>${esc(b)}</small></span><span class="rt muted">${ago(e.accepted)}</span></a>`; }).join("")}</div></section>`;
  }

  // ---------- ETFs from the three issuers (pipeline/etfs.py, data/etfs.json) ----------
  let ETF = null, etfLoad = null;
  const ISSUER = { blackrock: "iShares", vanguard: "Vanguard", statestreet: "SPDR" };
  function loadEtfs() {
    if (!etfLoad) {
      etfLoad = fetch("data/etfs.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((d) => {
        ETF = d;
        // Seed prices so the page is complete before the live feed ticks.
        for (const f of (d && d.funds) || []) if (f.price && !(Q[f.ticker] && Q[f.ticker].price)) Q[f.ticker] = { ...(Q[f.ticker] || {}), price: f.price, prevClose: f.prevClose, time: f.time };
        return d;
      }).catch(() => { etfLoad = null; return null; });
    }
    return etfLoad;
  }
  /** ETF data for a page: true when ready; otherwise starts one load and re-renders that page when it ends. */
  let etfFailed = false;
  function needEtf(page) {
    if (ETF) return true;
    if (!etfFailed && !etfLoad) loadEtfs().then((d) => { if (!d) etfFailed = true; if (["etfs", "analytics", "emerging"].includes(state.page)) { render(); syncSubscriptions(); } });
    return false;
  }
  const etfMissing = () => (etfFailed ? '<p class="empty-state">ETF data could not be loaded. <button type="button" class="btn" data-etf-retry>Try again</button></p>' : '<p class="empty-state">Loading ETFs…</p>');
  state.etf = { issuer: "all", cat: "", q: "", sort: "netAssets", dir: -1, sectorSort: "name", open: null };
  try { const saved = JSON.parse(localStorage.getItem("mrfink.etf") || "null"); if (saved) Object.assign(state.etf, saved, { open: null, secOpen: null }); } catch (e) { /* storage unavailable */ }
  const saveEtf = () => { try { const { open, secOpen, ...rest } = state.etf; localStorage.setItem("mrfink.etf", JSON.stringify(rest)); } catch (e) { /* storage unavailable */ } };
  const ETF_SORT = {
    netAssets: ["Fund size", (f) => f.netAssets && etfAssets(f.ticker, f.netAssets)], ret1y: ["1-year return", (f) => f.ret1y], ytd: ["Year to date", (f) => f.ytd],
    day: ["Today’s change", (f) => dayChg(f.ticker)], px: ["Price", (f) => pxOf(f.ticker) || f.price], ticker: ["Ticker", (f) => f.ticker], name: ["Name", (f) => f.name],
  };
  const etfCore = () => ((ETF && ETF.funds) || []).filter((f) => !f.category.startsWith("Sector:"));
  function etfVisible() {
    const e = state.etf, q = (e.q || "").trim().toLowerCase();
    const get = (ETF_SORT[e.sort] || ETF_SORT.netAssets)[1];
    return etfCore().filter((f) => (e.issuer === "all" || f.manager === e.issuer) && (!e.cat || f.category === e.cat)
        && (!q || f.ticker.toLowerCase().includes(q) || f.name.toLowerCase().includes(q) || f.category.toLowerCase().includes(q)))
      .sort((a, b) => {
        const x = get(a), y = get(b);
        if (x == null && y == null) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        if (typeof x === "string" && typeof y === "string") return x.localeCompare(y, "en", { sensitivity: "base" }) * e.dir;
        return (x < y ? -1 : x > y ? 1 : 0) * e.dir;
      });
  }
  const etfByTicker = (t) => ((ETF && ETF.funds) || []).find((f) => f.ticker === t);
  const etfChip = (f) => `<span class="tk" style="background:${mColor(f.manager)}">${esc(f.ticker)}</span>`;
  /** Top holdings of one fund, linked to company pages where they exist. */
  function etfTop(f) {
    if (!f.top || !f.top.length) return `<p class="foot">${f.note ? esc(f.note) + (f.noteUrl ? ` <a href="${f.noteUrl}" target="_blank" rel="noopener">The fund’s own page (gold held, bar list)</a>` : "") : f.series ? "No N-PORT report found for this fund yet." : "Holdings are not available for this fund right now."}</p>`;
    const page = (c) => Object.values(D.securities).find((x) => x.cusip === c) || emergingAll().find((x) => x.cusip === c);
    const issuers = f.individual && f.issuers ? `<p class="foot">By issuer: ${f.issuers.map((i) => `${esc(niceName(i.name))} ${pct(i.pct, 1, false)} (${Number(i.lines).toLocaleString("en-US")} bonds)`).join(" · ")}. The largest individual bonds:</p>` : "";
    return `<div class="etf-top"><b>Largest holdings</b> <span class="muted">as of ${dateL(f.period)} · ${Number(f.holdings).toLocaleString("en-US")} positions · <a href="${f.filing}" target="_blank" rel="noopener">${esc(f.source || "N-PORT")}</a></span>
      ${issuers}<ol>${f.top.map((h) => {
        const s0 = h.lines > 1 ? null : page(h.cusip);
        const many = h.lines > 1 ? ` <small class="muted">(${h.lines} ${/bond|treasury|aggregate/i.test(f.category + f.name) ? "bonds" : "lines"} combined)</small>` : "";
        return `<li>${s0 ? `<a href="#t-${slugOf(s0.ticker)}">${esc(niceName(h.name))}</a>` : esc(niceName(h.name))}${many} <span class="muted">${pct(h.pct, 2, false)}</span></li>`;
      }).join("")}</ol>
      <p class="foot">${f.individual ? "Each bond is listed separately with its coupon and maturity." : "Holdings of one issuer are added together (for a bond fund, every bond of that issuer; for Alphabet, both share classes)."} Cash collateral and money-market sweep vehicles are left out.</p></div>`;
  }
  function renderEtfs() {
    saveEtf();
    if (!needEtf("etfs")) {
      $("app").innerHTML = `<div class="main">${etfMissing()}</div>`;
      return;
    }
    const e = state.etf;
    const cats = [...new Set(etfCore().map((f) => f.category))];
    const rows = etfVisible();
    const ret = (x) => (x == null ? '<span class="na">—</span>' : pill(x, { sm: true }));
    const simple = state.density === "simple";
    const body = rows.map((f) => `<tr data-etf="${f.ticker}" tabindex="0" aria-expanded="${e.open === f.ticker}" class="${e.open === f.ticker ? "open" : ""}">
        <td class="l fz fz-em"><span class="co">${etfChip(f)}<span class="co-nm"><b>${esc(f.name)}</b><small>${esc(ISSUER[f.manager])} · ${esc(f.category)}</small></span></span></td>
        <td>${live("px", f.ticker)}${simple ? `<small class="px-day">${live("pill", f.ticker)}</small>` : ""}</td><td class="fullcol">${live("pill", f.ticker)}</td><td class="fullcol">${ret(f.ytd)}</td><td>${ret(f.ret1y)}</td>
        <td class="fullcol">${spark(f.spark || [], f.ret1y >= 0 ? "var(--pos-line)" : "var(--neg-line)")}</td>
        <td>${f.netAssets ? live("etfna", f.ticker, f.netAssets) : '<span class="na">—</span>'}</td>
      </tr>${e.open === f.ticker ? `<tr class="etf-detail"><td colspan="7" class="l etf-wrap">${etfTop(f)}</td></tr>` : ""}`).join("") || '<tr><td colspan="7" class="l empty-state">No fund matches. Try a ticker such as VTI or a word from the name.</td></tr>';
    const secEntries = Object.entries(ETF.sectors);
    if (e.sectorSort !== "name") {
      const avg1y = (by) => { const v = Object.values(by).map((t) => (etfByTicker(t) || {}).ret1y).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : -Infinity; };
      secEntries.sort((a, b) => (e.sectorSort === "best" ? avg1y(b[1]) - avg1y(a[1]) : avg1y(a[1]) - avg1y(b[1])));
    }
    const sectorRows = secEntries.map(([sec, by]) => {
      const fs = ["statestreet", "vanguard", "blackrock"].map((m) => etfByTicker(by[m]));
      const open = fs.find((f) => f.ticker === e.secOpen);
      return `<tr><td class="l"><b>${esc(sec)}</b></td>${fs.map((f) => `<td class="l"><button type="button" class="etf-cell etf-pick" data-etf-sec="${f.ticker}" aria-expanded="${f === open}" title="${esc(f.name)}: largest holdings">${etfChip(f)} ${live("pill", f.ticker)} <small class="muted">1Y</small> ${ret(f.ret1y)} <span class="etf-caret" aria-hidden="true">${f === open ? "▴" : "▾"}</span></button></td>`).join("")}</tr>`
        + (open ? `<tr class="etf-detail" id="etf-open"><td colspan="4" class="l etf-wrap"><div class="etf-top etf-name"><b>${esc(open.name)}</b> <small class="muted">${esc(ISSUER[open.manager])} · ${open.netAssets ? usd(etfAssets(open.ticker, open.netAssets)) + " fund size" : ""}</small></div>${etfTop(open)}</td></tr>` : "");
    }).join("");
    $("app").innerHTML = `<div class="main">
        <div class="hero">
          <h1>ETFs from the Big Three</h1>
          <p class="hero-sub">iShares (BlackRock), Vanguard and SPDR (State Street): the core funds, and each issuer’s fund for every sector</p>
        </div>
        <div class="tabs" role="group" aria-label="Issuer">${[["all", "All"], ["blackrock", "iShares"], ["vanguard", "Vanguard"], ["statestreet", "SPDR"]].map(([k, l]) => `<button type="button" class="tab" data-etf-issuer="${k}" aria-pressed="${e.issuer === k}">${l}</button>`).join("")}</div>
        <div class="filters">
          <label class="filter"><span class="sr">Find a fund</span><input id="etf-q" type="search" placeholder="Find a fund: ticker, name, category" value="${esc(e.q || "")}"></label>
          <label>Category <select id="etf-cat"><option value="">All categories</option>${cats.map((c) => `<option ${e.cat === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
        </div>
        <div class="tools em-tools">
          <label class="sortby">Sort by <select id="etf-sortby">${Object.entries(ETF_SORT).map(([k, [l]]) => `<option value="${k}" ${e.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <button type="button" class="btn" id="etf-sortdir" aria-label="Reverse the order">${["ticker", "name"].includes(e.sort) ? (e.dir > 0 ? "A → Z" : "Z → A") : e.dir < 0 ? "High → low" : "Low → high"}</button>
          <span class="muted">${rows.length} funds · tap one for its largest holdings</span>
          ${densityToggle()}
        </div>
        <div class="table-scroll"><table class="tbl etf-tbl${simple ? " simple" : ""}">
          <thead><tr>${[["name", "Fund", "l fz fz-em"], ["px", "Price"], ["day", "Today", "fullcol"], ["ytd", "YTD, price", "fullcol"], ["ret1y", "1 year, price"], [null, "1-year chart", "fullcol"], ["netAssets", "Fund size (all classes)"]].map(([k, l, cls]) => k
            ? `<th scope="col" class="${cls || ""}"${e.sort === k ? ` aria-sort="${e.dir > 0 ? "ascending" : "descending"}"` : ""}><button type="button" data-etf-sort="${k}">${l}${e.sort === k ? (e.dir > 0 ? " ↑" : " ↓") : ""}</button></th>`
            : `<th scope="col" class="${cls || ""}">${l}</th>`).join("")}</tr></thead>
          <tbody>${body}</tbody></table></div>
        <section class="section" aria-labelledby="sec-h">
          <div class="section-head"><h2 id="sec-h">Sector ETFs, side by side</h2>
            <label class="sortby">Order <select id="etf-secsort"><option value="name" ${e.sectorSort === "name" ? "selected" : ""}>A to Z</option><option value="best" ${e.sectorSort === "best" ? "selected" : ""}>Best year first</option><option value="worst" ${e.sectorSort === "worst" ? "selected" : ""}>Worst year first</option></select></label></div>
          <p class="note">Select Sector SPDR · Vanguard sector · iShares U.S. sector. Tap a fund for its full name and largest holdings. “Best year” ranks sectors by the three funds’ average 1-year return.</p>
          <div class="table-scroll flat"><table class="own-table etf-sectors"><thead><tr><th class="l" scope="col">Sector</th><th class="l" scope="col">SPDR</th><th class="l" scope="col">Vanguard</th><th class="l" scope="col">iShares</th></tr></thead><tbody>${sectorRows}</tbody></table></div>
        </section>
        <p class="foot">Fund size and holdings: each fund’s latest Form N-PORT on SEC EDGAR (the whole fund, all share classes; published quarterly with a delay of about 60 days). Prices and returns: Yahoo Finance; returns are price returns, so distributions are not included (for a bond fund such as TLT the total return is noticeably higher). Fund size is the whole fund across all share classes (for VTI, the Vanguard Total Stock Market Index Fund including its mutual fund classes). SPY and MDY are unit trusts that do not file N-PORT: their holdings come from State Street’s daily holdings file. GLD holds gold bullion. The iShares communication fund (IYZ) covers telecom only. Not investment advice.</p>
      </div>`;
    const app = $("app");
    app.querySelectorAll("[data-etf-issuer]").forEach((b) => b.addEventListener("click", () => { e.issuer = b.dataset.etfIssuer; render(); }));
    wireDensity(app);
    $("etf-cat").addEventListener("change", (ev) => { e.cat = ev.target.value; render(); });
    $("etf-q").addEventListener("input", (ev) => { e.q = ev.target.value; const pos = ev.target.selectionStart; render(); const qi = $("etf-q"); qi.focus(); qi.setSelectionRange(pos, pos); });
    $("etf-sortby").addEventListener("change", (ev) => { e.sort = ev.target.value; e.dir = ["ticker", "name"].includes(e.sort) ? 1 : -1; render(); });
    $("etf-sortdir").addEventListener("click", () => { e.dir = -e.dir; render(); });
    $("etf-secsort").addEventListener("change", (ev) => { e.sectorSort = ev.target.value; render(); });
    app.querySelectorAll("[data-etf-sort]").forEach((b) => b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const k = b.dataset.etfSort;
      e.dir = e.sort === k ? -e.dir : ["ticker", "name"].includes(k) ? 1 : -1;
      e.sort = k;
      render();
    }));
    app.querySelectorAll("tr[data-etf]").forEach((tr) => {
      const toggle = () => { e.open = e.open === tr.dataset.etf ? null : tr.dataset.etf; render(); };
      tr.addEventListener("click", toggle);
      tr.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(); } });
    });
    app.querySelectorAll("[data-etf-sec]").forEach((b) => b.addEventListener("click", () => { e.secOpen = e.secOpen === b.dataset.etfSec ? null : b.dataset.etfSec; render(); }));
    if (etfWant) {
      openEtf(etfWant);
      etfWant = null;
      render();
      const row = $("etf-open") || document.querySelector("tr.etf-detail");
      if (row) row.scrollIntoView({ block: "center" });
    }
  }
  /** Open one fund's holdings, wherever it is listed (main table or sector table). */
  let etfWant = null;
  function openEtf(t) {
    const e = state.etf;
    if (etfCore().some((f) => f.ticker === t)) {
      e.open = t;
      e.secOpen = null;
      if (!etfVisible().some((f) => f.ticker === t)) { e.issuer = "all"; e.cat = ""; e.q = ""; }
    } else { e.secOpen = t; e.open = null; }
  }
  /** On Emerging, the three issuers' ETFs for the sector being filtered. */
  function sectorEtfCard(sector) {
    if (!sector) return "";
    if (!needEtf("emerging")) return "";
    const by = ETF.sectors[sector];
    if (!by) return "";
    return `<div class="sector-etfs"><b>${esc(sector)} ETFs from the Big Three:</b> ${["statestreet", "vanguard", "blackrock"].map((m) => {
      const f = etfByTicker(by[m]);
      return `<a href="#etfs/${f.ticker}" class="etf-cell" title="${esc(f.name)}: largest holdings">${etfChip(f)} ${live("px", f.ticker)} ${live("pill", f.ticker)}<small class="muted">1Y ${f.ret1y == null ? "—" : signed(f.ret1y)}</small></a>`;
    }).join("")}</div>`;
  }

  // ---------- company navigation: back to the list, previous / next in it ----------
  function originList() {
    if (state.from === "analytics") return { hash: listHash || "analytics", label: "Analytics", tickers: [] };
    if (state.from === "etfs") return { hash: listHash || "etfs", label: "ETFs", tickers: [] };
    if (state.from === "emerging") return { hash: "emerging", label: "Emerging", tickers: emergingSorted().slice(0, state.em.limit).map((r) => r.ticker) };
    if (state.from === "watch") return { hash: "watchlist", label: "Watchlist", tickers: watch.slice() };
    return { hash: state.view, label: MGR_NAME[state.view], tickers: homeSorted().map((r) => sec(r.cusip).ticker) };
  }
  function coNav(s) {
    const L = originList();
    const i = L.tickers.indexOf(s.ticker);
    const link = (t, dir) => t ? `<a class="pn" href="#t-${slugOf(t)}" data-replace aria-label="${dir === -1 ? "Previous" : "Next"}: ${esc(t)}">${dir === -1 ? "‹ " + esc(t) : esc(t) + " ›"}</a>` : `<span class="pn off">${dir === -1 ? "‹" : "›"}</span>`;
    return `<div class="co-nav">
      <a class="back" href="#${L.hash}" data-back><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>${esc(L.label)}</a>
      ${i >= 0 ? `<span class="pns">${link(L.tickers[i - 1], -1)}<small>${i + 1} of ${L.tickers.length}</small>${link(L.tickers[i + 1], 1)}</span>` : ""}
    </div>`;
  }
  // Back returns to the list where it was left (scroll position), not to its top.
  const scrollMem = {};
  let arrivedFromList = false;
  let listHash = "";       // the exact list or tab a company was opened from
  let replacing = false;   // previous / next replace the history entry

  /** Price change of the company against the S&P 500 (SPY) over the selected range, both from 0%. */
  function drawCompare(host, s, pts, intraday) {
    const ref = pricePoints("SPY").pts;
    const key = (ms) => (intraday ? ms : Math.floor(ms / 86400000));
    const spy = [];
    let j = 0, last = null;
    for (const [ms] of pts) {
      while (j < ref.length && key(ref[j][0]) <= key(ms)) last = ref[j++][1];
      spy.push(last);
    }
    // 1D measures from the previous close, like the price figure; longer ranges from the first point.
    const oneDay = state.pxRange === "1D";
    const b0 = (oneDay && Q[s.ticker] && Q[s.ticker].prevClose) || pts[0][1];
    const s0 = (oneDay && Q.SPY && Q.SPY.prevClose) || spy.find((v) => v != null);
    if (!s0) { host.innerHTML = '<p class="empty-state">No S&amp;P 500 prices for this range.</p>'; return; }
    const mine = pts.map((p) => p[1] / b0 - 1);
    const idx = spy.map((v) => (v == null ? null : v / s0 - 1));
    const fmtX = intraday
      ? (state.pxRange === "1D" ? (i) => timeNY(pts[i][0] / 1000) : (i) => dayNY(pts[i][0] / 1000))
      : (i) => new Date(pts[i][0]).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", " ’");
    const tip = intraday
      ? (i) => `<strong>${dayNY(pts[i][0] / 1000)}, ${timeNY(pts[i][0] / 1000)} ET</strong>`
      : (i) => `<strong>${dateL(new Date(pts[i][0]).toISOString().slice(0, 10))}</strong>`;
    const pctFmt = (v) => (v == null ? "—" : (v >= 0 ? "+" : "") + (v * 100).toFixed(Math.abs(v) < 0.1 ? 2 : 1) + "%");
    lineChart(host, {
      series: [{ name: s.ticker, color: "var(--accent)", values: mine }, { name: "S&P 500", color: "var(--muted)", values: idx }],
      dates: pts.map((p) => p[0]), height: 280, fmt: pctFmt, axisFmt: (v) => Math.round(v * 100) + "%", ref: 0, signedAxis: true, xLabel: fmtX, tipTitle: tip,
    });
    const a = mine[mine.length - 1], b = idx[idx.length - 1];
    const note = document.createElement("p");
    note.className = "cmp-note";
    note.innerHTML = `<span><i style="background:var(--accent)"></i>${esc(s.ticker)} <b class="${a >= 0 ? "txt-up" : "txt-down"}">${pctFmt(a)}</b></span><span><i style="background:var(--muted)"></i>S&amp;P 500 <b class="${b >= 0 ? "txt-up" : "txt-down"}">${pctFmt(b)}</b></span><span class="muted">${a - b >= 0 ? "Ahead of" : "Behind"} the index by ${(Math.abs(a - b) * 100).toFixed(1)} points</span>`;
    host.appendChild(note);
  }

  // ---------- routing ----------
  function render() {
    hideTip();
    renderNav();
    if (state.page === "company") renderCompany();
    else if (state.page === "emerging") renderEmerging();
    else if (state.page === "watch") renderWatch();
    else if (state.page === "etfs") renderEtfs();
    else if (state.page === "analytics") renderAnalytics();
    else if (EXTRA[state.page]) EXTRA[state.page].render($("app"));
    else renderHome();
    syncSubscriptions();
    renderLive();
  }
  const pageKey = () => (state.page === "home" ? "home:" + state.view : state.page === "company" ? "co:" + state.slug : state.page);
  let lastHash = "";
  function route() {
    const prevHash = lastHash;
    lastHash = location.hash.slice(1);
    if ($("npanel") && !$("npanel").hidden) { $("npanel").hidden = true; $("bell").setAttribute("aria-expanded", "false"); }
    let h = decodeURIComponent(location.hash.replace("#", ""));
    // Old addresses that moved: Israeli companies are ordinary companies now, and Today lives in For You.
    const MOVED = { israel: "emerging", today: "watchlist" };
    if (MOVED[h]) { h = MOVED[h]; history.replaceState(null, "", "#" + h); lastHash = h; }
    const before = state.page + state.slug;
    const leaving = pageKey();
    if (state.page !== "company") scrollMem[leaving] = window.scrollY;
    if (h.startsWith("t-")) {
      if (state.page !== "company") { state.from = state.page; arrivedFromList = true; listHash = prevHash; }
      else if (!replacing) arrivedFromList = false;  // a link from one company to another: Back goes to the list itself
      state.page = "company";
      const [sl, ct] = h.slice(2).split("/");
      if (CO_TABS.some(([k]) => k === ct)) state.coTab = ct;
      else if (!replacing) state.coTab = "overview";  // previous / next keep the tab being read
      state.slug = sl;
    } else if (h === "emerging" && D.emerging) {
      state.page = "emerging";
      state.slug = null;
    } else if (h === "watchlist") {
      state.page = "watch";
      state.slug = null;
    } else if (h === "analytics" || h.startsWith("analytics/")) {
      state.page = "analytics";
      state.slug = null;
      const [, v, t] = h.split("/");
      state.an.view = VIEWS.includes(v) ? v : state.view || state.an.view || "big3";
      if (state.an.view !== state.view) { state.view = state.an.view; state.sort = { key: "rank", dir: 1 }; state.homeAll = false; }
      state.an.tab = AN_TABS.some(([k]) => k === t) ? t : "brief";
    } else if (h === "etfs" || h.startsWith("etfs/")) {
      state.page = "etfs";
      state.slug = null;
      if (h.startsWith("etfs/")) etfWant = h.slice(5).toUpperCase();
    } else if (Object.keys(EXTRA).some((k) => EXTRA[k].match(h))) {
      state.page = Object.keys(EXTRA).find((k) => EXTRA[k].match(h));
      state.slug = null;
      if (EXTRA[state.page].onRoute) EXTRA[state.page].onRoute(h);
    } else {
      state.page = "home";
      state.slug = null;
      if (VIEWS.includes(h) && h !== state.view) { state.view = h; state.sort = { key: "rank", dir: 1 }; state.homeAll = false; }
      state.an.view = state.view;
    }
    render();
    if (before === state.page + state.slug) return;
    const back = leaving.startsWith("co:") && state.page !== "company" ? scrollMem[pageKey()] : null;
    window.scrollTo(0, back || 0);
    if (state.page !== "company") arrivedFromList = false;
    replacing = false;
  }

  // ---------- live updates ----------
  // ---------- notifications ----------
  // Every notification comes from Trintel: push notifications through the Trintel push server
  // (worker/, works with the site closed) or browser notifications while a tab is open.
  const NKINDS = [
    ["13f", "13F holdings", "BlackRock, Vanguard or State Street files its quarterly holdings"],
    ["13g", "13G / 13D stakes", "A manager reports owning more than 5% of a tracked company"],
    ["8k", "Material 8-K events", "Deals, bankruptcy, delisting, financings or executive changes at tracked companies"],
    ["report", "10-Q / 10-K", "A tracked company files its quarterly or annual report"],
    ["nport", "Fund holdings (N-PORT)", "A flagship index fund (IWM, VTI, SPSM…) publishes its portfolio"],
    ["health", "Site health", "Trintel stops updating or recovers, or a data check finds something to review (push only)"],
    ["digest", "Weekly digest", "The week’s most important changes, every Friday after the U.S. close (push only)"],
  ];
  const nprefs = (() => {
    try { return JSON.parse(localStorage.getItem("mrfink.notify") || "null"); } catch (e) { return null; }
  })() || { kinds: ["13f", "13g", "8k", "digest"], browser: false };
  const saveN = () => { try { localStorage.setItem("mrfink.notify", JSON.stringify(nprefs)); } catch (e) { /* storage unavailable */ } };
  const canNotify = () => "Notification" in window;
  function browserNotify(events, watchedOnly = false) {
    if (!nprefs.browser || !canNotify() || Notification.permission !== "granted") return;
    const watched = (e) => (e.tickers || []).some(isWatched);
    events.filter((e) => watched(e) || (!watchedOnly && nprefs.kinds.includes(e.kind) && (e.kind !== "8k" || e.key))).slice(0, 5).forEach((e) => {
      const [title, body] = feedTitle(e);
      try {
        const n = new Notification(title, { body, tag: e.accession });
        n.onclick = () => {
          window.focus();
          const t = (e.tickers || [])[0];
          if (t && coPage(t)) location.hash = "t-" + slugOf(t);
          else location.hash = e.manager || "big3";
        };
      } catch (err) { /* some mobile browsers only notify from a service worker */ }
    });
  }
  // ---------- push notifications through the Trintel push server (worker/) ----------
  let PUSH_URL = null;
  const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && canNotify();
  const b64uBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  async function pushSubscription(create) {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub && create) {
      const { publicKey } = await (await fetch(PUSH_URL + "/vapid")).json();
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(publicKey) });
    }
    return sub;
  }
  /** Register or update this browser with the push server: filing types and watchlist. */
  async function pushSync(create = false) {
    if (!PUSH_URL || !pushSupported()) return false;
    const sub = await pushSubscription(create);
    if (!sub) return false;
    const r = await fetch(PUSH_URL + "/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON(), kinds: nprefs.kinds, tickers: watch, lang: (() => { try { return localStorage.getItem("mrfink.lang") || "en"; } catch (e) { return "en"; } })() }) });
    return r.ok;
  }
  let pushTimer = null;
  const pushPrefsChanged = () => { if (nprefs.push) { clearTimeout(pushTimer); pushTimer = setTimeout(() => pushSync().catch(() => {}), 800); } };
  // ---------- install as an app ----------
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; if (!$("npanel").hidden) renderNotifyPanel(); });
  const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  // ---------- notification center: an inbox of SEC events, read state kept in this browser ----------
  state.np = { view: "inbox", tab: "all" };
  const nread = (() => {
    try { return JSON.parse(localStorage.getItem("mrfink.nread") || "null"); } catch (e) { return null; }
  })() || { base: new Date(Date.now() - 864e5).toISOString(), ids: [] };  // first visit: the last day counts as new
  const saveRead = () => { try { localStorage.setItem("mrfink.nread", JSON.stringify(nread)); } catch (e) { /* storage unavailable */ } };
  const isUnread = (e) => e.accepted > nread.base && !nread.ids.includes(e.accession);
  function markRead(acc) {
    if (nread.ids.includes(acc)) return;
    nread.ids = nread.ids.concat(acc).slice(-400);
    saveRead();
    updateBell();
  }
  /** Notifications for this browser: the chosen filing types, plus everything about watchlist companies. */
  function inbox() {
    const all = (D.feed || []).slice();
    for (const t of watch) { const s = bySlug(slugOf(t)); if (s && s.filings) all.push(...s.filings); }
    const seen = new Set();
    const watchedE = (e) => (e.tickers || []).some(isWatched);
    return all.filter((e) => e.accession && !seen.has(e.accession) && seen.add(e.accession))
      .filter((e) => watchedE(e) || (nprefs.kinds.includes(e.kind) && (e.kind !== "8k" || e.key)))
      .sort((a, b) => (a.accepted < b.accepted ? 1 : -1)).slice(0, 80);
  }
  function updateBell() {
    const n = D ? inbox().filter(isUnread).length : 0;
    const c = $("bell-count");
    if (!c) return;
    c.hidden = !n;
    c.textContent = n > 9 ? "9+" : String(n);
    $("bell").setAttribute("aria-label", n ? `Notifications, ${n} new` : "Notifications");
  }
  const NICON = {  // small badge on each avatar: what kind of filing it is
    "13f": '<path d="M5 9h3v10H5zm5.5-5h3v15h-3zM16 13h3v6h-3z"/>',
    "13g": '<path d="M11 2v20c-5.07-.5-9-4.79-9-10s3.93-9.5 9-10zm2.03 0v8.99H22c-.47-4.74-4.24-8.52-8.97-8.99zm0 11.01V22c4.74-.47 8.5-4.25 8.97-8.99h-8.97z"/>',
    "8k": '<path d="M7 2v11h3v9l7-12h-4l4-8z"/>',
    "report": '<path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/>',
    "nport": '<path d="M12 2 1 7l11 5 9-4.09V17h2V7L12 2zM5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82z"/>',
  };
  function nAvatar(e) {
    const t = (e.tickers || [])[0];
    const co = t && (bySlug(slugOf(t)) || emergingAll().find((r) => r.ticker === t));
    const face = e.manager
      ? `<span class="nb-face" style="background:${mColor(e.manager)}">${esc(MGR_NAME[e.manager][0])}</span>`
      : `<span class="nb-face${t && t.length > 3 ? " sm" : ""}" style="background:${secColor((co && co.sector) || "")}" translate="no">${esc((t || "?").slice(0, 5))}</span>`;
    return `<span class="nb-av">${face}<span class="nb-kind nb-${e.kind}"><svg viewBox="0 0 24 24" aria-hidden="true">${NICON[e.kind] || NICON.report}</svg></span></span>`;
  }
  function nItem(e) {
    const [a, b, asFiled] = feedTitle(e);
    const t = (e.tickers || [])[0];
    const href = t && coPage(t) ? `#t-${slugOf(t)}` : e.manager ? `#${e.manager}` : e.url;
    const ext = !href.startsWith("#");
    const un = isUnread(e);
    return `<div class="ni${un ? " unread" : ""}">
      <a class="ni-main" href="${esc(href)}" data-acc="${esc(e.accession)}"${ext ? ' target="_blank" rel="noopener"' : ""}>
        ${nAvatar(e)}
        <span class="ni-txt"><b>${esc(a)}</b><span class="ni-body"${asFiled ? ' translate="no"' : ""}>${esc(b)}</span><span class="ni-time">${ago(e.accepted)}</span></span>
      </a>
      <a class="ni-ext" href="${esc(e.url)}" target="_blank" rel="noopener" data-acc="${esc(e.accession)}" title="Open the filing on SEC EDGAR" aria-label="Open the filing on SEC EDGAR"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg></a>
      ${un ? '<span class="ni-dot" aria-label="Unread"></span>' : ""}
    </div>`;
  }
  const npIcon = (id, label, path) => `<button type="button" class="np-icon" id="${id}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`;
  const P_CLOSE = "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z";
  const P_GEAR = "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87a.47.47 0 0 0 .12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.47.47 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z";
  const P_BACK = "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z";
  const pushOn = () => !!(nprefs.push && canNotify() && Notification.permission === "granted");
  const browserOn = () => !!(nprefs.browser && canNotify() && Notification.permission === "granted");
  function inboxView(page = false) {
    const items = inbox();
    const tab = state.np.tab;
    const shown = tab === "unread" ? items.filter(isUnread) : tab === "watch" ? items.filter((e) => (e.tickers || []).some(isWatched)) : items;
    const unread = items.filter(isUnread).length;
    const fresh = shown.filter(isUnread), older = shown.filter((e) => !isUnread(e));
    const empty = tab === "unread" ? "You’re all caught up." : tab === "watch" ? (watch.length ? "No recent filings from your watchlist." : "Follow companies (☆ on a company page) to get every one of their filings here.") : "No notifications yet.";
    const offer = PUSH_URL && pushSupported() && !pushOn() && Notification.permission !== "denied"
      ? `<div class="np-offer"><span>Get these on this device, even when Trintel is closed.</span><button type="button" class="btn primary" id="np-offer-on">Turn on</button></div>` : "";
    return `
      ${page ? '<div class="np-top"><h2>Recent alerts</h2></div>' : `<div class="np-top"><h2 id="np-h">Notifications</h2>${npIcon("np-settings", "Notification settings", P_GEAR)}${npIcon("np-close", "Close", P_CLOSE)}</div>`}
      <div class="np-tabs" role="group" aria-label="Show">${[["all", "All"], ["unread", unread ? `Unread · ${unread}` : "Unread"], ["watch", "Watchlist"]].map(([k, l]) => `<button type="button" class="np-tab" data-np-tab="${k}" aria-pressed="${tab === k}">${l}</button>`).join("")}</div>
      <div class="np-list">
        ${shown.length ? `${fresh.length ? `<div class="np-grow"><h3 class="np-group">New</h3><button type="button" class="np-link" id="np-readall">Mark all as read</button></div>${fresh.map(nItem).join("")}` : ""}${older.length ? `<h3 class="np-group">Earlier</h3>${older.map(nItem).join("")}` : ""}`
          : `<p class="np-empty">${empty}</p>`}
      </div>
      ${offer}`;
  }
  const sw = (id, on, attrs = "") => `<input type="checkbox" class="np-sw" role="switch" id="${id}" ${on ? "checked" : ""} ${attrs}>`;
  function settingsView(page = false) {
    const perm = canNotify() ? Notification.permission : "unsupported";
    const pushRow = !PUSH_URL ? "" : !pushSupported()
      ? `<div class="np-row"><span><b>Push notifications</b><small>${isIOS() && !standalone() ? "On iPhone, install Trintel first (below), open it from the home screen, then turn this on." : "This browser does not support push notifications."}</small></span></div>`
      : `<label class="np-row"><span><b>Push notifications</b><small>${perm === "denied" ? "Blocked in your browser settings for this site." : "On this device, even when Trintel is closed."}${pushOn() ? ' <button type="button" class="np-link" id="np-push-test">Send a test</button>' : ""}</small></span>${sw("np-push", pushOn(), perm === "denied" ? "disabled" : "")}</label>`;
    const browserRow = `<label class="np-row"><span><b>While Trintel is open</b><small>${perm === "unsupported" ? "This browser cannot show notifications." : perm === "denied" ? "Blocked in your browser settings for this site." : "A notification from this tab, on desktop and Android."}${browserOn() ? ' <button type="button" class="np-link" id="np-test">Send a test</button>' : ""}</small></span>${sw("np-browser", browserOn(), perm === "unsupported" || perm === "denied" ? "disabled" : "")}</label>`;
    const installRow = standalone() ? `<div class="np-row"><span><b>App</b><small>Installed on this device.</small></span></div>`
      : `<div class="np-row"><span><b>Install the app</b><small>${installPrompt ? "An icon on your home screen, full screen, the last data offline." : isIOS() ? "In Safari: Share, then Add to Home Screen." : "In Chrome or Edge: the browser menu, then Install app."}</small></span>${installPrompt ? '<button type="button" class="btn" id="np-install">Install</button>' : ""}</div>`;
    return `
      ${page ? '<div class="np-top"><h2>Settings</h2></div>' : `<div class="np-top">${npIcon("np-back", "Back", P_BACK)}<h2 id="np-h">Notification settings</h2>${npIcon("np-close", "Close", P_CLOSE)}</div>`}
      <div class="np-list">
        <h3 class="np-group">Notify me about</h3>
        ${NKINDS.map(([k, l, d]) => `<label class="np-row"><span><b>${l}</b><small>${d}</small></span>${sw("nk-" + k, nprefs.kinds.includes(k), `data-nkind="${k}"`)}</label>`).join("")}
        <p class="np-note">Companies in your watchlist always notify you, whatever the filing type.</p>
        <h3 class="np-group">Where</h3>
        ${pushRow}${browserRow}${installRow}
      </div>`;
  }
  async function pushTurnOn() {
    try {
      if ((await Notification.requestPermission()) !== "granted") throw new Error("permission");
      if (!(await pushSync(true))) throw new Error("server");
      nprefs.push = true; saveN(); toast("Push notifications are on.");
    } catch (err) { toast(err.message === "permission" ? "Notifications were not allowed." : "Could not reach the push server. Try again later."); }
  }
  async function pushTurnOff() {
    try {
      const sub = await pushSubscription(false);
      if (sub) {
        await fetch(PUSH_URL + "/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
    } catch (err) { /* already gone */ }
    nprefs.push = false; saveN();
  }
  /** The notification centre: the bell's panel, or the Alerts page in For You (page = true). */
  function renderNotifyPanel(np = $("npanel"), page = false) {
    const q = (id) => np.querySelector("#" + id);
    const again = () => renderNotifyPanel(np, page);
    const keep = np.querySelector(".np-list") ? np.querySelector(".np-list").scrollTop : 0;
    np.innerHTML = page ? alertsPage() : state.np.view === "settings" ? settingsView() : inboxView();
    if (np.querySelector(".np-list")) np.querySelector(".np-list").scrollTop = keep;
    q("np-close")?.addEventListener("click", closeNotify);
    q("np-settings")?.addEventListener("click", () => { state.np.view = "settings"; again(); q("np-back").focus(); });
    q("np-back")?.addEventListener("click", () => { state.np.view = "inbox"; again(); q("np-settings").focus(); });
    np.querySelectorAll("[data-np-tab]").forEach((b) => b.addEventListener("click", () => { state.np.tab = b.dataset.npTab; again(); np.querySelector(".np-list").scrollTop = 0; }));
    q("np-readall")?.addEventListener("click", () => {
      const top = inbox()[0];
      const now = new Date().toISOString();
      nread.base = top && top.accepted > now ? top.accepted : now;
      nread.ids = [];
      saveRead(); updateBell(); again();
    });
    np.querySelectorAll("[data-acc]").forEach((a) => a.addEventListener("click", () => {
      markRead(a.dataset.acc);
      if (page) { if (!a.getAttribute("href").startsWith("#")) again(); }
      else if (a.classList.contains("ni-main") && a.getAttribute("href").startsWith("#")) closeNotify(false);
      else again();
    }));
    q("np-offer-on")?.addEventListener("click", async (e) => { e.target.disabled = true; await pushTurnOn(); again(); });
    np.querySelectorAll("[data-nkind]").forEach((c) => c.addEventListener("change", () => {
      nprefs.kinds = NKINDS.map(([k]) => k).filter((k) => np.querySelector(`[data-nkind="${k}"]`).checked);
      saveN(); pushPrefsChanged(); updateBell();
    }));
    q("np-push")?.addEventListener("change", async (e) => {
      e.target.disabled = true;
      if (e.target.checked) await pushTurnOn(); else await pushTurnOff();
      again();
    });
    q("np-push-test")?.addEventListener("click", async (e) => {
      e.preventDefault();
      try {
        const sub = await pushSubscription(false);
        const r = await fetch(PUSH_URL + "/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub && sub.endpoint }) });
        toast(r.ok ? "Test sent. It should arrive in a few seconds." : "The push server did not accept the test.");
      } catch (err) { toast("Could not reach the push server."); }
    });
    q("np-browser")?.addEventListener("change", async (e) => {
      if (!e.target.checked) { nprefs.browser = false; saveN(); again(); return; }
      const res = await Notification.requestPermission();
      nprefs.browser = res === "granted";
      saveN(); again();
      if (nprefs.browser) toast("Browser notifications are on.");
    });
    q("np-test")?.addEventListener("click", (e) => {
      e.preventDefault();
      try { new Notification("Trintel notifications are on", { body: "You will hear about new SEC filings while this site is open." }); }
      catch (err) { toast("This browser shows notifications only from installed apps."); }
    });
    q("np-install")?.addEventListener("click", async () => {
      installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      installPrompt = null;
      if (outcome === "accepted") toast("Trintel is installed.");
      again();
    });
  }
  function alertsPage() {
    return `<div class="main fy-main">
      <div class="hero"><h1>Alerts</h1><p class="hero-sub">New SEC filings for the companies you follow, and what we tell you about.</p></div>
      <div class="al-grid"><section class="np-card" aria-label="Recent alerts">${inboxView(true)}</section><section class="np-card" aria-label="Settings">${settingsView(true)}</section></div>
    </div>`;
  }
  function placeNotify() {
    // Just under the bell (on a second header row on phones), down to the bottom of the screen.
    const top = Math.round($("bell").getBoundingClientRect().bottom + 8);
    const tb = $("tabbar");  // the bottom navigation on phones: the panel ends above it
    const tbr = tb && getComputedStyle(tb).display !== "none" ? tb.getBoundingClientRect() : null;
    const tbTop = tbr && tbr.height && tbr.top > top ? tbr.top : innerHeight;
    $("npanel").style.top = top + "px";
    $("npanel").style.maxHeight = `${Math.max(240, Math.round(Math.min(tbTop, innerHeight) - top - 10))}px`;
  }
  function openNotify() {
    state.np.view = "inbox";
    renderNotifyPanel();
    placeNotify();
    $("npanel").hidden = false;
    $("bell").setAttribute("aria-expanded", "true");
    $("npanel").querySelector(".np-tab[aria-pressed=true]").focus();
  }
  function closeNotify(focusBell = true) {
    $("npanel").hidden = true;
    $("bell").setAttribute("aria-expanded", "false");
    if (focusBell) $("bell").focus();
  }
  function setupNotify() {
    $("bell").addEventListener("click", () => ($("npanel").hidden ? openNotify() : closeNotify()));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("npanel").hidden) closeNotify(); });
    document.addEventListener("click", (e) => { if (!$("npanel").hidden && document.contains(e.target) && !e.target.closest("#npanel, #bell")) closeNotify(false); });
    window.addEventListener("resize", () => { if (!$("npanel").hidden) placeNotify(); });
    updateBell();
  }

  async function poll() {
    try {
      const r = await fetch("data/status.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return;
      status = await r.json();
      if (status.fingerprint && status.fingerprint !== D.meta.fingerprint) {
        const known = new Set((D.feed || []).map((e) => e.accession));
        const fresh = await (await fetch("data/dashboard.json?t=" + Date.now(), { cache: "no-store" })).json();
        const added = (fresh.feed || []).filter((x) => !known.has(x.accession));
        const e = added[0];
        // Company pages opened from data/co/ are not in the main file: keep them across the reload.
        for (const [c, sec0] of Object.entries(D.securities)) if (sec0.lite && !fresh.securities[c]) fresh.securities[c] = sec0;
        D = fresh;
        Object.values(D.securities || {}).forEach(learnLegal);
        emSO = null;
        render();
        updateBell();
        if (!$("npanel").hidden && state.np.view === "inbox") renderNotifyPanel();
        toast(e ? `New SEC filing: ${feedTitle(e)[0]}. Data updated.` : "Updated with the latest SEC data.");
        browserNotify(added);
      } else {
        renderLive();
      }
      checkWatchFilings();
    } catch (e) { /* offline or opened from disk: keep the snapshot */ }
  }

  // ---------- pages added by pro.js (window.TRINTEL) ----------
  const EXTRA = {}, EXTRA_CO = [], ON_BOOT = [], WATCH_EXTRA = [];
  // "Since your last visit": the time this browser last left the site, read once per visit.
  const PREV_VISIT = (() => { try { return +localStorage.getItem("mrfink.seen") || 0; } catch (e) { return 0; } })();
  const markSeen = () => { try { localStorage.setItem("mrfink.seen", String(Date.now())); } catch (e) { /* storage unavailable */ } };
  addEventListener("pagehide", markSeen);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") markSeen(); });
  EXTRA.alerts = { match: (h) => h === "alerts", render: (app) => { if ($("npanel")) { $("npanel").hidden = true; $("npanel").innerHTML = ""; } renderNotifyPanel(app, true); } };
  let pendingAsk = null;  // a question typed in the search box, for the Ask page to send
  window.TRINTEL = {
    get D() { return D; }, get Q() { return Q; }, get watch() { return watch; }, state,
    $, esc, usd, usdS, num, pct, pp, signed, pill, dateL, ago, qlabel, niceName, tkChip, live, pxOf, dayChg, mColor, dot, liveV, benchMove,
    styleOf, styleTag, MGR_NAME, MGRS, VIEWS, aumOf, holder, anySec, isWatched, toggleWatch, toast, render, exportBtn, slugOf,
    secByTicker: (t) => Object.values(D.securities).find((s) => s.ticker === t) || emergingAll().find((r) => r.ticker === t),
    get pushUrl() { return PUSH_URL; }, page(name, def) { EXTRA[name] = def; }, feedTitle, takeAsk() { const x = pendingAsk; pendingAsk = null; return x; }, company(fn, tab = "ownership") { EXTRA_CO.push({ fn, tab }); }, insHead, wireInfo, tm, watchBlock(fn) { WATCH_EXTRA.push(fn); }, get prevVisit() { return PREV_VISIT; }, onBoot(fn) { if (D) fn(); else ON_BOOT.push(fn); },
    rerender(pages) { if (!pages || pages.includes(state.page)) render(); },
  };
  function boot(data) {
    D = data;
    Object.values(D.securities || {}).forEach(learnLegal);
    Q = JSON.parse(JSON.stringify((D.quotes && D.quotes.quotes) || {}));
    try { const t = localStorage.getItem("mrfink.tab"); if (["overview", "analytics", "fundamentals"].includes(t)) state.tab = t; } catch (e) { /* storage unavailable */ }
    setupSearch();
    setupNotify();
    window.addEventListener("hashchange", route);
    if (HOSTED && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { /* offline mode unavailable */ });
    // Dictionary terms: a tap (or Enter) opens a short definition next to the word.
    const termPop = (el) => {
      const old = $("term-pop");
      if (old) { old.remove(); if (old.dataset.for === (el && el.dataset.term)) return; }
      if (!el) return;
      const DICT = window.MRFINK_DICT;
      const x = DICT && DICT.TERMS.find((r) => r[1] === el.dataset.term);
      if (!x) return;
      const he = DICT.he;
      const pop = document.createElement("div");
      pop.id = "term-pop"; pop.className = "term-pop"; pop.dataset.for = el.dataset.term;
      pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", he ? x[3] : x[1]); pop.setAttribute("translate", "no"); pop.lang = he ? "he" : "en";
      pop.innerHTML = `<b>${esc(he ? x[3] : x[1])}</b><p>${esc(he ? x[4] : x[2])}</p><a href="#dictionary/${encodeURIComponent(he ? x[3] : x[1])}">${he ? "למילון המלא" : "Open the dictionary"}</a>`;
      document.body.appendChild(pop);
      const r = el.getBoundingClientRect(), w = pop.offsetWidth;
      const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
      const below = r.bottom + 8 + pop.offsetHeight < innerHeight;
      pop.style.left = left + "px";
      pop.style.top = (below ? r.bottom + 8 : Math.max(8, r.top - 8 - pop.offsetHeight)) + scrollY + "px";
    };
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") termPop(null);
      else if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(".term")) { e.preventDefault(); termPop(e.target); }
    });
    addEventListener("hashchange", () => termPop(null));
    document.addEventListener("click", (e) => {
      const term = e.target.closest(".term");
      if (term) { e.preventDefault(); e.stopPropagation(); termPop(term); return; }
      if ($("term-pop") && !e.target.closest("#term-pop")) termPop(null);
      const sc = e.target.closest("[data-scroll]");
      if (sc) { const h = $(sc.dataset.scroll); if (h) h.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      if (e.target.closest("[data-feed-link]")) {
        e.preventDefault();
        const go = () => { const h = $("feed-h"); if (h) h.scrollIntoView({ behavior: "smooth", block: "start" }); };
        if ($("feed-h")) go(); else { location.hash = "big3"; setTimeout(go, 300); }
        return;
      }
      if (e.target.closest("[data-etf-retry]")) { etfFailed = false; render(); return; }
      const same = e.target.closest('a[href^="#"]');
      if (same && same.getAttribute("href") === location.hash && !same.matches("[data-back], [data-replace]")) { window.scrollTo({ top: 0, behavior: "smooth" }); }
      const a = e.target.closest("[data-back], [data-replace], [data-follow], [data-unwatch]");
      if (!a) return;
      if (a.matches("[data-back]")) {
        // Opened from the list in this tab: go back in history, so the list keeps its place.
        if (arrivedFromList) { e.preventDefault(); history.back(); }
      } else if (a.matches("[data-replace]")) {
        // Previous / next replace the history entry, so Back still returns to the list.
        e.preventDefault();
        replacing = true;
        location.replace(a.getAttribute("href"));
      } else {
        e.preventDefault();
        const t = a.dataset.follow || a.dataset.unwatch;
        const panel = $("alert-panel"), s0 = bySlug(state.slug);
        toggleWatch(t);
        if (a.matches(".star")) {
          // The star on a company page: tap to star (follow), tap again to unstar.
          const on = isWatched(t);
          document.querySelectorAll(".co-acts .star").forEach((b) => { b.setAttribute("aria-pressed", on); b.textContent = on ? "★" : "☆"; b.setAttribute("aria-label", on ? "Starred" : "Star"); b.title = on ? "Starred" : "Star"; });
          toast(on ? `${t} is in your watchlist.` : `${t} was removed from your watchlist.`);
        } else if (a.matches("[data-unwatch]") && panel && panel.contains(a)) {
          if (s0) { panel.innerHTML = alertPanel(s0); panel.hidden = true; }
        } else render();
      }
    });
    let rt, lastW = innerWidth;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (innerWidth !== lastW) { lastW = innerWidth; render(); } }, 150); });
    route();
    ON_BOOT.splice(0).forEach((f) => { try { f(); } catch (e) { console.error(e); } });
    if (HOSTED) {
      poll();
      setInterval(poll, POLL_MS);
      fetch("data/config.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((cfg) => {
        PUSH_URL = (cfg && cfg.pushUrl) || null;
        if (!$("npanel").hidden) renderNotifyPanel();
        if (EXTRA[state.page]) render();  // pages that use the push server (Ask, the digest)
        if (cfg && cfg.finnhubKey) { startRealtime(cfg.finnhubKey); setInterval(pollQuotes, POLL_MS * 5); }
        else { priceMode = "delayed"; setInterval(pollQuotes, POLL_MS); }
        flush();
      });
    }
    setInterval(() => { document.querySelectorAll('[data-live="stamp"]').forEach((n) => { n.innerHTML = liveVal("stamp", n.dataset.t); }); }, 30_000);
    setInterval(renderLive, 30_000);
  }

  if (window.MRFINK_DATA) boot(window.MRFINK_DATA);
  else fetch("data/dashboard.json", { cache: "no-store" }).then((r) => r.json()).then(boot).catch((e) => {
    $("app").innerHTML = `<p class="empty-state">Could not load data/dashboard.json (${esc(e.message)}). Run <code>python -m pipeline.build</code>, then serve the web folder.</p>`;
  });
})();
