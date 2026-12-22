"""Turns stored samples into the numbers the dashboard shows."""
from datetime import date, datetime, time, timedelta

# Raw values outside this range mean "no reading" (0, 254 and 255 are common).
HR_OK = "hr BETWEEN 10 AND 249"
# The watch marks every sleep minute as kind 120. Stages come from its REM and deep
# scores (low 7 bits), with the same thresholds Gadgetbridge uses. Gadgetbridge calls
# those thresholds arbitrary, so stages are estimates.
SLEEP = "kind=120"
REM = f"{SLEEP} AND COALESCE(rem,0)&127 > 55"
DEEP = f"{SLEEP} AND NOT COALESCE(rem,0)&127 > 55 AND COALESCE(deep,0)&127 > 42"


def day_start(day, tz, hour=0):
    return int(datetime.combine(day, time(hour), tz).timestamp())


def default_device(db):
    row = db.execute("SELECT d.id FROM device d ORDER BY "
                     "(SELECT MAX(ts) FROM minute WHERE device=d.id) DESC LIMIT 1").fetchone()
    return row[0] if row else None


def status(db):
    devices = [dict(r) for r in db.execute(
        "SELECT id, name, (SELECT MAX(ts) FROM minute WHERE device=d.id) AS last_sample, "
        "(SELECT value FROM metric WHERE device=d.id AND name='battery' "
        " ORDER BY ts DESC LIMIT 1) AS battery FROM device d ORDER BY last_sample DESC")]
    last = db.execute("SELECT * FROM import_log ORDER BY rowid DESC LIMIT 1").fetchone()
    return {"devices": devices, "last_import": dict(last) if last else None}


def daily(db, device, end, days, tz):
    out = []
    for n in range(days - 1, -1, -1):
        day = end - timedelta(days=n)
        a, b = day_start(day, tz), day_start(day + timedelta(days=1), tz)
        m = db.execute(
            f"SELECT SUM(MAX(steps,0)) steps, ROUND(AVG(CASE WHEN {HR_OK} THEN hr END)) hr_avg, "
            f"MIN(CASE WHEN {HR_OK} THEN hr END) hr_min, MAX(CASE WHEN {HR_OK} THEN hr END) hr_max "
            "FROM minute WHERE device=? AND ts>=? AND ts<?", (device, a, b)).fetchone()
        row = {"date": day.isoformat(), **dict(m)}
        for name, agg in (("hr_resting", "AVG"), ("spo2", "AVG"), ("stress", "AVG"),
                          ("pai_total", "MAX")):
            row[name] = db.execute(
                f"SELECT ROUND({agg}(value)) FROM metric WHERE device=? AND name=? "
                "AND ts>=? AND ts<?", (device, name, a, b)).fetchone()[0]
        # A night belongs to the day you wake up on: 18:00 to 18:00.
        total, rem, deep = db.execute(
            f"SELECT COUNT(*), SUM({REM}), SUM({DEEP}) FROM minute "
            f"WHERE device=? AND ts>=? AND ts<? AND {SLEEP}",
            (device, day_start(day - timedelta(days=1), tz, 18), day_start(day, tz, 18))).fetchone()
        row.update(sleep_min=total or None, sleep_rem=rem, sleep_deep=deep,
                   sleep_light=total - rem - deep if total else None)
        out.append(row)
    return out


def one_day(db, device, day, tz):
    a, b = day_start(day, tz), day_start(day + timedelta(days=1), tz)
    hr = [list(r) for r in db.execute(
        f"SELECT ts/300*300 t, ROUND(AVG(hr)) FROM minute WHERE device=? AND ts>=? AND ts<? "
        f"AND {HR_OK} GROUP BY t ORDER BY t", (device, a, b))]
    metrics = {name: [list(r) for r in db.execute(
        "SELECT ts, value FROM metric WHERE device=? AND name=? AND ts>=? AND ts<? ORDER BY ts",
        (device, name, a, b))] for name in ("stress", "spo2")}
    return {"start": a, "end": b, "hr": hr, **metrics}


def latest_day(db, device, tz):
    ts = db.execute("SELECT MAX(ts) FROM minute WHERE device=?", (device,)).fetchone()[0]
    return datetime.fromtimestamp(ts, tz).date() if ts else date.today()
