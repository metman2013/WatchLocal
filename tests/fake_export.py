"""Writes a synthetic Gadgetbridge-like export. Invented data, for tests and demos only.

Usage: python tests/fake_export.py inbox/demo.sqlite
"""
import math
import random
import sqlite3
import sys
import time


def build(path, now=None, days=30):
    rnd = random.Random(1)
    now = int(now or time.time()) // 60 * 60
    db = sqlite3.connect(path)
    db.executescript("""
    CREATE TABLE DEVICE(_id INTEGER PRIMARY KEY, NAME TEXT, IDENTIFIER TEXT, ALIAS TEXT);
    INSERT INTO DEVICE VALUES(7, 'Demo watch (synthetic)', '00:00:00:00:00:00', NULL);
    CREATE TABLE HUAMI_EXTENDED_ACTIVITY_SAMPLE(TIMESTAMP INTEGER, DEVICE_ID INTEGER,
      USER_ID INTEGER, RAW_INTENSITY INTEGER, STEPS INTEGER, RAW_KIND INTEGER,
      HEART_RATE INTEGER, SLEEP INTEGER, DEEP_SLEEP INTEGER, REM_SLEEP INTEGER);
    CREATE TABLE HUAMI_STRESS_SAMPLE(TIMESTAMP INTEGER, DEVICE_ID INTEGER, STRESS INTEGER);
    CREATE TABLE HUAMI_SPO2_SAMPLE(TIMESTAMP INTEGER, DEVICE_ID INTEGER, SPO2 INTEGER);
    CREATE TABLE HUAMI_HEART_RATE_RESTING_SAMPLE(TIMESTAMP INTEGER, DEVICE_ID INTEGER, HEART_RATE INTEGER);
    CREATE TABLE BATTERY_LEVEL(TIMESTAMP INTEGER, DEVICE_ID INTEGER, LEVEL INTEGER, BATTERY_INDEX INTEGER);
    CREATE TABLE HUAMI_SLEEP_SESSION_SAMPLE(TIMESTAMP INTEGER, DEVICE_ID INTEGER, DATA BLOB);
    """)
    for ts in range(now - days * 86400, now, 60):
        hour = ts % 86400 / 3600
        asleep = hour < 6.5
        hr = 52 if asleep else 72 + 18 * math.sin((hour - 7) / 5)
        steps = 0 if asleep or rnd.random() < .85 else rnd.randint(5, 110)
        db.execute("INSERT INTO HUAMI_EXTENDED_ACTIVITY_SAMPLE VALUES(?,7,1,?,?,?,?,?,?,?)", (
            ts, steps, steps, 120 if asleep else 1,
            255 if rnd.random() < .05 else int(hr + rnd.gauss(0, 4)), 60 if asleep else 0,
            # Each 90-minute cycle: 20 deep, 50 light, 20 REM. 128 is a flag bit to ignore.
            128 + (80 if asleep and ts % 5400 < 1200 else 10),
            128 + (90 if asleep and ts % 5400 >= 4200 else 10)))
        if ts % 300 == 0 and not asleep:
            db.execute("INSERT INTO HUAMI_STRESS_SAMPLE VALUES(?,7,?)", (ts * 1000, rnd.randint(15, 60)))
        if ts % 3600 == 0:
            db.execute("INSERT INTO HUAMI_SPO2_SAMPLE VALUES(?,7,?)", (ts * 1000, rnd.randint(94, 99)))
        if ts % 86400 == 28800:
            db.execute("INSERT INTO HUAMI_HEART_RATE_RESTING_SAMPLE VALUES(?,7,?)", (ts * 1000, rnd.randint(52, 58)))
            db.execute("INSERT INTO HUAMI_SLEEP_SESSION_SAMPLE VALUES(?,7,?)", (ts * 1000, b"\x01"))
    db.execute("INSERT INTO BATTERY_LEVEL VALUES(?,7,64,0)", (now,))
    db.commit()
    db.close()


if __name__ == "__main__":
    build(sys.argv[1])
