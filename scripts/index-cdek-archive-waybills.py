"""Build the lookup for unmatched receipts from complete LV order export pages; no CRM orders are created."""
import argparse
import json
import re
import sqlite3
from decimal import Decimal
from pathlib import Path

WAYBILL = re.compile(r"[0-9]{10,11}")
PAGE = re.compile(r"orders-[0-9]+-[0-9]+\.json")


def read_links(folder):
    links = {}
    ambiguous = set()
    pages = [p for p in folder.iterdir() if PAGE.fullmatch(p.name)]
    if not pages:
        raise ValueError("No LV order export pages found")
    for page in pages:
        orders = json.loads(page.read_bytes())
        if orders == []:
            continue
        for external_id, order in orders.items():
            if not external_id.isdecimal() or "statusGroup" not in order:
                raise ValueError("Invalid LV order page: " + page.name)
            track = str(order.get("cdekTrack") or "").strip()
            note = str(order.get("additional16") or "")
            # Only use a standalone numeric line in a CDEK / pickup note.
            lines = {s.strip() for s in note.splitlines() if WAYBILL.fullmatch(s.strip())}
            if not WAYBILL.fullmatch(track):
                if len(lines) != 1 or not re.search(r"\b(?:сд[эе]к|cdek|пвз)\b", note, re.I):
                    continue
                track = lines.pop()
            amount = Decimal(str(order.get("total") or 0)) * 100
            value = (external_id, int(amount))
            if amount <= 0 or amount != value[1] or track in links and links[track] != value:
                ambiguous.add(track)
            links[track] = value
    return [(t, *value) for t, value in links.items() if t not in ambiguous]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("database", type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    links = read_links(args.archive)
    if not links:
        raise ValueError("No verified waybills in export")
    print("Unique waybills:", len(links))
    if args.apply:
        with sqlite3.connect(args.database.resolve().as_uri() + "?mode=rw", uri=True, timeout=30) as db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("CREATE TABLE IF NOT EXISTS cdek_archive_waybills (tracking TEXT PRIMARY KEY,external_id TEXT NOT NULL,amount_cents INTEGER NOT NULL)")
            db.execute("DELETE FROM cdek_archive_waybills")
            db.executemany("INSERT INTO cdek_archive_waybills VALUES(?,?,?)", links)
