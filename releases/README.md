# Release history

Every release of Trintel gets a folder here and an email in the owner's
Gmail folder **Trintel/Releases**. The release number is the number of the
pull request that shipped it.

<!-- index -->
| גרסה | תאריך | מה | מייל נשלח |
|---|---|---|---|
| [0041](0041/) | 19.12.2026 15:42 | גרסה 41 · כוכב פשוט וחיפוש רחב בטלפון | 2026-12-19 |
| [0040](0040/) | 19.12.2026 14:37 | גרסה 40 · עמוד חברה בלשוניות, תובנות ובשבילך מאוחדים | 2026-12-19 |
| [0037](0037/) | 19.12.2026 08:01 | גרסה 37 · דף בית חדש וטבלאות פשוטות | 2026-12-19 |
| [0036](0036/) | 19.12.2026 07:10 | גרסה 36 · שמות חדשים לחלקים: תובנות ובשבילך | 2026-12-19 |
| [0035](0035/) | 18.12.2026 22:24 | גרסה 35 · אודיט מלא והתאמה לכל טלפון | 2026-12-18 |
| [0034](0034/) | 18.12.2026 21:29 | גרסה 34 · ניווט בחמישה חלקים | 2026-12-18 |
| [0032](0032/) | 18.12.2026 20:29 | גרסה 32 · המילון כעמוד נפרד | 2026-12-18 |
| [0001-0031](0001-0031/) | 31.10.2026 – 18.12.2026 | היסטוריית גרסאות: 1–31 | 2026-12-18 |
<!-- /index -->

## What a release folder holds

```
releases/0032/
  release.json   the release: everything the email and the page are built from
  *.jpg          screenshots of the live site
  README.md      the release as a page GitHub renders (generated)
```

`email.html` and `email.txt` are generated next to it and not committed.

## The email (always the same layout, in Hebrew)

Subject: `Trintel · גרסה N · DD.MM.YYYY · <short title>`

1. Header: version, merge time (Israel time), PR, commit, previous version,
   and when it went live and was checked on the live site.
2. **בקצרה**: one sentence, then four counters (features, improvements,
   fixes, technical).
3. Sections, each item with a title, one or two plain sentences, and where to
   see it or what it was before:
   - ✨ **פיצ'רים חדשים** (`feature`)
   - ⚡ **שיפורים ושינויים** (`improve`)
   - 🐞 **באגים שתוקנו** (`fix`)
   - 🔧 **שינויים טכניים ותשתית** (`tech`)
4. 📸 **צילומי מסך** from the live site: phone shots two to a row, desktop
   full width, each with a caption.
5. ✅ **איך נבדק**, ⚠️ **ידוע ופתוח**, 💡 **הצעות לגרסה הבאה**.
6. Links: site, PR, commit.

## Shipping a release, step by step

After the PR is merged and the live site shows the change:

1. `mkdir releases/NNNN` and write `release.json` (copy the last one). Leave out
   sections that are empty.
2. `node releases/shoot.js releases/NNNN` takes the screenshots from the live site.
3. `python3 releases/release_email.py releases/NNNN` writes `email.html`,
   `email.txt` and `README.md`, and prints which file is `cid:att0`, `cid:att1`...
4. Send `email.html` to the owner from the connected Gmail account, with the
   screenshots as inline attachments in that order, then add the label
   `Trintel/Releases` to the sent thread.
5. Set `"sent"` in `release.json`, run `python3 releases/release_email.py --index`,
   and commit the folder.

Keep personal details (email addresses, names) out of this folder: the
repository is public.
