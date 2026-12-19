"""Whether a refresh run should publish the site, printed as "true" or "false".

GitHub Pages stops serving new versions when it gets a deployment every five minutes around
the clock: the deployments report success while the site keeps an old copy. So a run publishes
only when something a visitor would see has changed, or the live copy is getting old.

Usage: LIVE='<live status.json>' EVENT=<github event> python -m pipeline.deploy_gate web/data/status.json
"""
from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timedelta, timezone

from . import quotes

OPEN_MAX_AGE = timedelta(minutes=10)    # prices move while the market is open
CLOSED_MAX_AGE = timedelta(minutes=30)  # otherwise only the "checked" time changes


def _ts(s: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")) if s else None
    except ValueError:
        return None


def should_deploy(new: dict, live: dict, event: str = "", now: datetime | None = None) -> bool:
    now = now or datetime.now(timezone.utc)
    if event == "push":  # new code
        return True
    if new.get("commit") and live.get("commit") != new.get("commit"):
        return True  # new code that the push run did not get to publish (a refresh cancelled it)
    if not live or live.get("fingerprint") != new.get("fingerprint") or live.get("latest") != new.get("latest"):
        return True  # a new filing, or the live site could not be read
    if (live.get("warnings") or 0) != (new.get("warnings") or 0):
        return True
    checked = _ts(live.get("checkedAt"))
    if checked is None:
        return True
    max_age = OPEN_MAX_AGE if quotes.market_open(now) else CLOSED_MAX_AGE
    return now - checked >= max_age


def main() -> None:
    new = json.load(open(sys.argv[1]))
    try:
        live = json.loads(os.environ.get("LIVE") or "{}")
    except json.JSONDecodeError:
        live = {}
    print("true" if should_deploy(new, live, os.environ.get("EVENT", "")) else "false")


if __name__ == "__main__":
    main()
