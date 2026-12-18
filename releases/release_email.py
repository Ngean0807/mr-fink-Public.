"""Trintel release email: one fixed layout for every release.

Usage:
  python3 releases/release_email.py releases/0032   # writes email.html, email.txt, README.md there
  python3 releases/release_email.py --index         # rebuilds the table in releases/README.md

Each release folder holds release.json and its screenshots. In the email the
screenshots are inline attachments in the order they are listed in "shots"
(cid:att0, cid:att1, ...); see releases/README.md for how to send it.
"""
import html, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))

ACCENT = "#0071e3"
INK = "#1d1d1f"
MUTED = "#6e6e73"
LINE = "#e5e5ea"
BG = "#f5f5f7"

KINDS = {  # key: (Hebrew label, badge colour, badge text colour)
    "feature": ("✨ חדש", "#e8f1fd", "#0058b0"),
    "fix": ("🐞 תוקן", "#fdecec", "#b42318"),
    "improve": ("⚡ שופר", "#eaf7ee", "#1a7f37"),
    "tech": ("🔧 תשתית", "#f2f2f7", "#48484a"),
}
SECTION_TITLES = {
    "feature": "פיצ'רים חדשים",
    "improve": "שיפורים ושינויים",
    "fix": "באגים שתוקנו",
    "tech": "שינויים טכניים ותשתית",
}


def e(s):
    return html.escape(str(s), quote=True)


def badge(kind):
    label, bg, fg = KINDS[kind]
    return (f'<span style="display:inline-block;padding:2px 9px;border-radius:999px;'
            f'background:{bg};color:{fg};font-size:12px;font-weight:600;white-space:nowrap">{label}</span>')


def h2(text):
    return (f'<h2 style="margin:28px 0 10px;font-size:17px;line-height:1.3;color:{INK};'
            f'border-bottom:1px solid {LINE};padding-bottom:8px">{text}</h2>')


def item_row(kind, it):
    where = (f'<div style="margin-top:4px;font-size:13px;color:{MUTED}">📍 איפה: {e(it["where"])}</div>'
             if it.get("where") else "")
    before = (f'<div style="margin-top:4px;font-size:13px;color:{MUTED}">לפני: {e(it["before"])}</div>'
              if it.get("before") else "")
    return (f'<tr><td style="padding:10px 0;border-bottom:1px solid {LINE};vertical-align:top">'
            f'<div>{badge(kind)} <b style="font-size:15px;color:{INK}">{e(it["title"])}</b></div>'
            f'<div style="margin-top:5px;font-size:14px;line-height:1.55;color:{INK}">{e(it["text"])}</div>'
            f'{before}{where}</td></tr>')


def shots_block(shots):
    """Phones two per row, desktop shots full width."""
    for i, s in enumerate(shots):
        s.setdefault("att", i)
    out, phones = [], [s for s in shots if s.get("phone")]
    for i in range(0, len(phones), 2):
        cells = ""
        for s in phones[i:i + 2]:
            cells += (f'<td width="50%" style="padding:6px;vertical-align:top;text-align:center">'
                      f'<img src="cid:att{s["att"]}" width="270" alt="{e(s["caption"])}" '
                      f'style="width:100%;max-width:270px;height:auto;border:1px solid {LINE};border-radius:14px">'
                      f'<div style="font-size:12.5px;color:{MUTED};margin-top:6px;line-height:1.4">{e(s["caption"])}</div></td>')
        out.append(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>{cells}</tr></table>')
    for s in shots:
        if s.get("phone"):
            continue
        out.append(f'<div style="margin:10px 0;text-align:center"><img src="cid:att{s["att"]}" width="600" '
                   f'alt="{e(s["caption"])}" style="width:100%;max-width:600px;height:auto;border:1px solid {LINE};border-radius:10px">'
                   f'<div style="font-size:12.5px;color:{MUTED};margin-top:6px">{e(s["caption"])}</div></div>')
    return "".join(out)


def bullets(items):
    lis = "".join(f'<li style="margin:4px 0">{e(x)}</li>' for x in items)
    return f'<ul style="margin:6px 0;padding-right:20px;padding-left:0;font-size:14px;line-height:1.55;color:{INK}">{lis}</ul>'


def history_table(rows):
    trs = ""
    for r in rows:
        trs += (f'<tr><td style="padding:9px 0;border-bottom:1px solid {LINE}">'
                f'<div><b style="font-size:14px;color:{INK}">גרסה {r["n"]}</b> '
                f'<span style="font-size:12.5px;color:{MUTED}">· {e(r["date"])}</span> {badge(r["kind"])}</div>'
                f'<div style="margin-top:4px;font-size:14px;line-height:1.55;color:{INK}">{e(r["text"])}</div></td></tr>')
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">{trs}</table>'


def build(spec):
    counts = {k: len(spec.get("items", {}).get(k, [])) for k in KINDS}
    if spec.get("history"):
        for r in spec["history"]:
            counts[r["kind"]] += 1
    pills = "".join(
        f'<td style="padding:0 4px 0 0"><div style="background:#fff;border:1px solid {LINE};border-radius:12px;padding:8px 12px;text-align:center">'
        f'<div style="font-size:20px;font-weight:700;color:{INK}">{counts[k]}</div>'
        f'<div style="font-size:12px;color:{MUTED}">{SECTION_TITLES[k]}</div></div></td>'
        for k in ("feature", "improve", "fix", "tech"))

    meta = " · ".join(e(x) for x in spec["meta"])
    status = spec.get("status", "")
    parts = [
        f'<div dir="rtl" lang="he" style="background:{BG};padding:20px 10px;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif">',
        f'<div style="max-width:640px;margin:0 auto;background:#fff;border-radius:18px;padding:24px 22px;text-align:right">',
        f'<div style="font-size:12px;letter-spacing:.08em;color:{MUTED};font-weight:600">TRINTEL · יומן גרסאות</div>',
        f'<h1 style="margin:6px 0 6px;font-size:26px;line-height:1.25;color:{INK}">{e(spec["title"])}</h1>',
        f'<div style="font-size:13px;color:{MUTED}">{meta}</div>',
    ]
    if status:
        parts.append(f'<div style="margin-top:10px;display:inline-block;background:#eaf7ee;color:#1a7f37;border-radius:999px;'
                     f'padding:4px 12px;font-size:13px;font-weight:600">● {e(status)}</div>')
    parts.append(h2("בקצרה"))
    parts.append(f'<p style="margin:0;font-size:15px;line-height:1.6;color:{INK}">{e(spec["summary"])}</p>')
    parts.append(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px"><tr>{pills}</tr></table>')

    for k in ("feature", "improve", "fix", "tech"):
        its = spec.get("items", {}).get(k, [])
        if its:
            parts.append(h2(SECTION_TITLES[k]))
            rows = "".join(item_row(k, it) for it in its)
            parts.append(f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows}</table>')

    if spec.get("history"):
        parts.append(h2(spec.get("history_title", "כל הגרסאות")))
        parts.append(history_table(spec["history"]))

    if spec.get("shots"):
        parts.append(h2("📸 צילומי מסך"))
        parts.append(shots_block(spec["shots"]))

    for key, title in (("tested", "✅ איך נבדק"), ("known", "⚠️ ידוע ופתוח"), ("next", "💡 הצעות לגרסה הבאה")):
        if spec.get(key):
            parts.append(h2(title))
            parts.append(bullets(spec[key]))

    links = " · ".join(f'<a href="{e(u)}" style="color:{ACCENT};text-decoration:none">{e(t)}</a>' for t, u in spec["links"])
    parts.append(f'<div style="margin-top:28px;padding-top:14px;border-top:1px solid {LINE};font-size:13px;color:{MUTED};line-height:1.7">'
                 f'{links}<br>{e(spec.get("footer", ""))}</div>')
    parts.append("</div></div>")
    return "".join(parts)


def plain(spec):
    lines = [spec["title"], " · ".join(spec["meta"]), spec.get("status", ""), "", "בקצרה: " + spec["summary"], ""]
    for k in ("feature", "improve", "fix", "tech"):
        its = spec.get("items", {}).get(k, [])
        if its:
            lines.append(SECTION_TITLES[k] + ":")
            lines += [f"- {it['title']}: {it['text']}" for it in its]
            lines.append("")
    for r in spec.get("history", []):
        lines.append(f"#{r['n']} {r['date']} [{KINDS[r['kind']][0]}] {r['text']}")
    for key, title in (("tested", "איך נבדק"), ("known", "ידוע ופתוח"), ("next", "הצעות לגרסה הבאה")):
        if spec.get(key):
            lines += ["", title + ":"] + [f"- {x}" for x in spec[key]]
    lines += [""] + [f"{t}: {u}" for t, u in spec["links"]]
    return "\n".join(lines)


def markdown(spec):
    """The same release as a page GitHub renders, with the screenshots beside it."""
    L = ['<div dir="rtl">', "", f"# {spec['title']}", "", " · ".join(spec["meta"]), ""]
    if spec.get("status"):
        L += [f"**● {spec['status']}**", ""]
    L += ["## בקצרה", "", spec["summary"], ""]
    for k in ("feature", "improve", "fix", "tech"):
        its = spec.get("items", {}).get(k, [])
        if its:
            L += [f"## {SECTION_TITLES[k]}", ""]
            for it in its:
                extra = "".join(f" _{lbl}: {it[key]}_" for key, lbl in (("before", "לפני"), ("where", "איפה")) if it.get(key))
                L.append(f"- {KINDS[k][0]} **{it['title']}**: {it['text']}{extra}")
            L.append("")
    if spec.get("history"):
        L += [f"## {spec.get('history_title', 'כל הגרסאות')}", ""]
        L += [f"- **גרסה {r['n']}** · {r['date']} · {KINDS[r['kind']][0]} · {r['text']}" for r in spec["history"]]
        L.append("")
    if spec.get("shots"):
        L += ["## 📸 צילומי מסך", ""]
        for sh in spec["shots"]:
            w = 270 if sh.get("phone") else 600
            L += [f'<img src="{sh["file"]}" width="{w}" alt="{e(sh["caption"])}"><br>', f"_{sh['caption']}_", ""]
    for key, title in (("tested", "✅ איך נבדק"), ("known", "⚠️ ידוע ופתוח"), ("next", "💡 הצעות לגרסה הבאה")):
        if spec.get(key):
            L += [f"## {title}", ""] + [f"- {x}" for x in spec[key]] + [""]
    L += [" · ".join(f"[{t}]({u})" for t, u in spec["links"]), "", "</div>", ""]
    return "\n".join(L)


def index():
    rows = []
    for d in sorted(os.listdir(HERE), reverse=True):
        f = os.path.join(HERE, d, "release.json")
        if os.path.isfile(f):
            sp = json.load(open(f, encoding="utf-8"))
            rows.append(f"| [{d}]({d}/) | {sp['meta'][0]} | {sp['title']} | {sp.get('sent', '')} |")
    table = "\n".join(["| גרסה | תאריך | מה | מייל נשלח |", "|---|---|---|---|"] + rows)
    p = os.path.join(HERE, "README.md")
    txt = open(p, encoding="utf-8").read()
    txt = re.sub(r"<!-- index -->.*?<!-- /index -->", lambda m: "<!-- index -->\n" + table + "\n<!-- /index -->", txt, flags=re.S)
    open(p, "w", encoding="utf-8").write(txt)


if __name__ == "__main__":
    if sys.argv[1] == "--index":
        index()
        sys.exit(0)
    folder = sys.argv[1]
    spec = json.load(open(os.path.join(folder, "release.json"), encoding="utf-8"))
    open(os.path.join(folder, "email.html"), "w", encoding="utf-8").write(build(json.loads(json.dumps(spec))))
    open(os.path.join(folder, "email.txt"), "w", encoding="utf-8").write(plain(spec))
    open(os.path.join(folder, "README.md"), "w", encoding="utf-8").write(markdown(spec))
    for i, sh in enumerate(spec.get("shots", [])):
        print(f"cid:att{i}\t{os.path.join(folder, sh['file'])}")
