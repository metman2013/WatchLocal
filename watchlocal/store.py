"""WatchLocal's own database, and the importer that fills it from Gadgetbridge.

Every import is an upsert, so re-importing the same export is harmless and
history survives even if Gadgetbridge is reinstalled or its data is trimmed.
"""
import shutil
import sqlite3
import tempfile
import zipfile
from contextlib import closing
from pathlib import Path

SQLITE_MAGIC = b"SQLite format 3\0"
MAX_DB_BYTES = 4 * 1024**3

SCHEMA = """
CREATE TABLE IF NOT EXISTS device(
  id INTEGER PRIMARY KEY, identifier TEXT UNIQUE NOT NULL, name TEXT);
CREATE TABLE IF NOT EXISTS minute(
  device INTEGER, ts INTEGER, steps INTEGER, hr INTEGER, intensity INTEGER,
  kind INTEGER, sleep INTEGER, deep INTEGER, rem INTEGER,
  PRIMARY KEY(device, ts)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS metric(
  device INTEGER, name TEXT, ts INTEGER, value REAL,
  PRIMARY KEY(device, name, ts)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sleep_session(
  device INTEGER, ts INTEGER, data BLOB, PRIMARY KEY(device, ts));
CREATE TABLE IF NOT EXISTS import_log(
  at INTEGER DEFAULT (unixepoch()), source TEXT, rows INTEGER, error TEXT);
"""

# metric name: (table, column, timestamp divisor to seconds, min, max)
METRICS = {
    "spo2": ("HUAMI_SPO2_SAMPLE", "SPO2", 1000, 1, 100),
    "stress": ("HUAMI_STRESS_SAMPLE", "STRESS", 1000, 0, 100),
    "hr_resting": ("HUAMI_HEART_RATE_RESTING_SAMPLE", "HEART_RATE", 1000, 10, 250),
    "hr_max": ("HUAMI_HEART_RATE_MAX_SAMPLE", "HEART_RATE", 1000, 10, 250),
    "hr_manual": ("HUAMI_HEART_RATE_MANUAL_SAMPLE", "HEART_RATE", 1000, 10, 250),
    "respiratory_rate": ("HUAMI_SLEEP_RESPIRATORY_RATE_SAMPLE", "RATE", 1000, 1, 100),
    "pai_today": ("HUAMI_PAI_SAMPLE", "PAI_TODAY", 1000, 0, 1000),
    "pai_total": ("HUAMI_PAI_SAMPLE", "PAI_TOTAL", 1000, 0, 10000),
    "battery": ("BATTERY_LEVEL", "LEVEL", 1, 0, 100),
}
# Zepp OS / newer Huami first; the older table fills devices that lack it.
MINUTE_TABLES = ("HUAMI_EXTENDED_ACTIVITY_SAMPLE", "MI_BAND_ACTIVITY_SAMPLE")


class ImportFailed(Exception):
    pass


def connect(path):
    db = sqlite3.connect(path, timeout=30)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.executescript(SCHEMA)
    return db


def _is_sqlite(path):
    with open(path, "rb") as f:
        return f.read(16) == SQLITE_MAGIC


def _snapshot(source, workdir):
    """Copy the export (or the database inside a zip export) into workdir."""
    out = Path(workdir) / "export.sqlite"
    if zipfile.is_zipfile(source) and not _is_sqlite(source):
        with zipfile.ZipFile(source) as z:
            for info in z.infolist():
                if info.is_dir() or info.file_size > MAX_DB_BYTES:
                    continue
                with z.open(info) as f:
                    if f.read(16) != SQLITE_MAGIC:
                        continue
                with z.open(info) as f, open(out, "wb") as o:
                    shutil.copyfileobj(f, o)
                return out
        raise ImportFailed("zip contains no SQLite database")
    if not _is_sqlite(source):
        raise ImportFailed("not a Gadgetbridge database or zip export")
    shutil.copyfile(source, out)
    return out


def _columns(gb, table):
    return {r[1] for r in gb.execute(f'PRAGMA table_info("{table}")')}


def import_export(db, source, label=None):
    """Import one Gadgetbridge export. Returns the number of rows read."""
    label = label or Path(source).name
    try:
        with tempfile.TemporaryDirectory() as tmp:
            with closing(sqlite3.connect(_snapshot(source, tmp))) as gb:
                if gb.execute("PRAGMA quick_check(1)").fetchone()[0] != "ok":
                    raise ImportFailed("database is damaged or only partly copied")
                with db:
                    rows = _copy(gb, db)
                    db.execute("INSERT INTO import_log(source,rows) VALUES(?,?)", (label, rows))
                    return rows
    except (sqlite3.DatabaseError, zipfile.BadZipFile, ImportFailed) as e:
        with db:
            db.execute("INSERT INTO import_log(source,rows,error) VALUES(?,0,?)", (label, str(e)))
        raise ImportFailed(str(e)) from e


def _copy(gb, db):
    if not {"_id", "IDENTIFIER", "NAME"} <= _columns(gb, "DEVICE"):
        raise ImportFailed("no Gadgetbridge DEVICE table found")
    alias = "ALIAS" if "ALIAS" in _columns(gb, "DEVICE") else "NULL"
    ids = {}
    for gid, ident, name in gb.execute(
            f"SELECT _id, IDENTIFIER, COALESCE(NULLIF({alias},''), NAME) FROM DEVICE"):
        db.execute("INSERT INTO device(identifier,name) VALUES(?,?) ON CONFLICT(identifier) "
                   "DO UPDATE SET name=excluded.name", (ident, name))
        ids[gid] = db.execute("SELECT id FROM device WHERE identifier=?", (ident,)).fetchone()[0]

    count = 0

    def counted(rows):
        nonlocal count
        for row in rows:
            if row[0] in ids:
                count += 1
                yield (ids[row[0]], *row[1:])

    # Older table first, so the richer one wins where both hold a minute.
    for table in reversed(MINUTE_TABLES):
        cols = _columns(gb, table)
        if not {"DEVICE_ID", "TIMESTAMP"} <= cols:
            continue
        pick = ", ".join(c if c in cols else "NULL" for c in (
            "STEPS", "HEART_RATE", "RAW_INTENSITY", "RAW_KIND", "SLEEP", "DEEP_SLEEP", "REM_SLEEP"))
        db.executemany("INSERT OR REPLACE INTO minute VALUES(?,?,?,?,?,?,?,?,?)",
                       counted(gb.execute(f"SELECT DEVICE_ID, TIMESTAMP, {pick} FROM {table}")))

    for name, (table, col, div, lo, hi) in METRICS.items():
        if not {"DEVICE_ID", "TIMESTAMP", col} <= _columns(gb, table):
            continue
        db.executemany(
            f"INSERT OR REPLACE INTO metric VALUES(?,'{name}',?,?)",
            counted(gb.execute(f"SELECT DEVICE_ID, TIMESTAMP/{div}, {col} FROM {table} "
                               f"WHERE {col} BETWEEN {lo} AND {hi}")))

    # Kept undecoded, so nights already synced can be decoded later.
    if {"DEVICE_ID", "TIMESTAMP", "DATA"} <= _columns(gb, "HUAMI_SLEEP_SESSION_SAMPLE"):
        db.executemany("INSERT OR REPLACE INTO sleep_session VALUES(?,?,?)", counted(gb.execute(
            "SELECT DEVICE_ID, TIMESTAMP/1000, DATA FROM HUAMI_SLEEP_SESSION_SAMPLE")))
    return count
