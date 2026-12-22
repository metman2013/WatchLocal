import base64
import json
import sqlite3
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import zipfile
from datetime import date
from http.server import ThreadingHTTPServer
from pathlib import Path
from zoneinfo import ZoneInfo

from tests.fake_export import build
from watchlocal import report, server, store

NOW = 1_700_000_000
UTC = ZoneInfo("UTC")


class Base(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.dir = Path(t.name)
        self.export = self.dir / "Gadgetbridge"
        build(self.export, NOW, days=3)
        self.db = store.connect(self.dir / "watchlocal.db")
        self.addCleanup(self.db.close)

    def count(self, table):
        return self.db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]


class Importing(Base):
    def test_reimport_adds_nothing(self):
        store.import_export(self.db, self.export)
        before = [self.count(t) for t in ("device", "minute", "metric", "sleep_session")]
        store.import_export(self.db, self.export)
        self.assertEqual(before, [self.count(t) for t in ("device", "minute", "metric", "sleep_session")])
        self.assertEqual(before[1], 3 * 1440)

    def test_history_survives_trimmed_export(self):
        store.import_export(self.db, self.export)
        with sqlite3.connect(self.export) as gb:
            gb.execute("DELETE FROM HUAMI_EXTENDED_ACTIVITY_SAMPLE")
        gb.close()
        store.import_export(self.db, self.export)
        self.assertEqual(self.count("minute"), 3 * 1440)

    def test_zip_export(self):
        z = self.dir / "export.zip"
        with zipfile.ZipFile(z, "w") as f:
            f.writestr("other.json", "{}")
            f.write(self.export, "database/Gadgetbridge")
        self.assertGreater(store.import_export(self.db, z), 0)

    def test_bad_files_are_refused_and_logged(self):
        cut = self.dir / "cut"
        cut.write_bytes(self.export.read_bytes()[:20000])
        junk = self.dir / "junk"
        junk.write_text("hello")
        for f in (cut, junk):
            with self.assertRaises(store.ImportFailed):
                store.import_export(self.db, f)
        self.assertEqual(self.count("minute"), 0)
        self.assertIsNotNone(report.status(self.db)["last_import"]["error"])


class Reporting(Base):
    def test_no_reading_values_do_not_reach_heart_rate(self):
        store.import_export(self.db, self.export)
        d = report.daily(self.db, 1, date(2023, 11, 14), 1, UTC)[0]
        self.assertLess(d["hr_max"], 150)
        self.assertEqual(d["sleep_min"], 390)
        # 00:00-06:30 is four full cycles plus 30 minutes (20 deep, 10 light)
        self.assertEqual((d["sleep_deep"], d["sleep_light"], d["sleep_rem"]), (100, 210, 80))

    def test_day_length_follows_dst(self):
        d = report.one_day(self.db, 1, date(2023, 11, 5), ZoneInfo("America/New_York"))
        self.assertEqual(d["end"] - d["start"], 25 * 3600)


class Http(Base):
    def setUp(self):
        super().setUp()
        self.old = server.DATA, server.PASSWORD, server.INBOX
        server.DATA, server.PASSWORD = self.dir, ""
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        server.DATA, server.PASSWORD, server.INBOX = self.old

    def call(self, path, data=None, **headers):
        req = urllib.request.Request(f"http://127.0.0.1:{self.httpd.server_port}{path}", data, headers)
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            with e:
                return e.code, None

    def test_without_password_only_local_names_and_no_upload(self):
        self.assertEqual(self.call("/api/status")[0], 200)
        self.assertEqual(self.call("/api/status", Host="evil.example")[0], 403)
        self.assertEqual(self.call("/api/import", b"x")[0], 403)

    def test_password_and_upload(self):
        server.PASSWORD = "s3cret"
        good = "Basic " + base64.b64encode(b"me:s3cret").decode()
        bad = "Basic " + base64.b64encode(b"me:nope").decode()
        self.assertEqual(self.call("/api/status")[0], 401)
        self.assertEqual(self.call("/api/status", Authorization=bad)[0], 401)
        data = self.export.read_bytes()
        self.assertEqual(self.call("/api/import", data, Authorization=good)[0], 200)
        self.assertEqual(self.call("/api/import", data, Authorization=good, Origin="http://x")[0], 403)
        self.assertEqual(self.call("/api/import", b"junk", Authorization=good)[0], 422)
        self.assertEqual(len(self.call("/api/daily?days=3", Authorization=good)[1]), 3)
        self.assertEqual(self.call("/api/daily?date=nope", Authorization=good)[0], 400)

    def test_inbox_waits_for_a_file_to_settle(self):
        server.INBOX = self.dir / "in"
        server.INBOX.mkdir()
        (server.INBOX / "Gadgetbridge").write_bytes(self.export.read_bytes())
        seen = {}
        server.scan_inbox(seen)
        self.assertEqual(self.count("minute"), 0)
        server.scan_inbox(seen)
        self.assertEqual(self.count("minute"), 3 * 1440)
        server.scan_inbox(seen)
        self.assertEqual(self.count("import_log"), 1)


if __name__ == "__main__":
    unittest.main()
