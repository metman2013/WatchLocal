"""HTTP server and inbox watcher. Standard library only; makes no outbound requests."""
import base64
import hmac
import json
import os
import tempfile
import threading
import time
from contextlib import closing
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

from . import report, store

DATA = Path(os.getenv("WATCHLOCAL_DATA", "data"))
INBOX = Path(os.getenv("WATCHLOCAL_INBOX", "inbox"))
PASSWORD = os.getenv("WATCHLOCAL_PASSWORD", "")
PORT = int(os.getenv("WATCHLOCAL_PORT", "8080"))
TZ = ZoneInfo(os.getenv("TZ") or "UTC")
MAX_UPLOAD = 1024**3
POLL_SECONDS = 15
STATIC = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
          "/style.css": ("style.css", "text/css")}
import_lock = threading.Lock()


def open_db():
    return closing(store.connect(DATA / "watchlocal.db"))


def import_file(path, label=None):
    with import_lock, open_db() as db:
        return store.import_export(db, path, label)


def scan_inbox(seen):
    """Import new or changed files once their size and mtime hold still for one poll."""
    for path in sorted(p for p in INBOX.rglob("*") if p.is_file()):
        if any(part.startswith(".") for part in path.relative_to(INBOX).parts):
            continue  # Syncthing keeps temporary files and versions in dot-paths
        try:
            st = path.stat()
            stamp = (st.st_size, st.st_mtime_ns)
            previous, done = seen.get(path, (None, False))
            if stamp != previous:
                seen[path] = (stamp, False)
            elif not done:
                seen[path] = (stamp, True)
                print(f"imported {path.name}: {import_file(path)} rows")
        except (store.ImportFailed, OSError) as e:
            print(f"could not import {path.name}: {e}")


def watch_inbox():
    seen = {}
    while True:
        try:
            scan_inbox(seen)
        except Exception as e:  # keep watching whatever one scan hits
            print(f"inbox scan failed: {e!r}")
        time.sleep(POLL_SECONDS)


class Handler(BaseHTTPRequestHandler):
    timeout = 60

    def reply(self, code, body, ctype="application/json", extra=()):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'")
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        if not PASSWORD:
            # Without a password, answer only local names, so that a web page
            # cannot reach the data by pointing its own domain at this machine.
            host = urlsplit("//" + self.headers.get("Host", "")).hostname
            if host in ("localhost", "127.0.0.1", "::1"):
                return True
            self.reply(403, {"error": "Set WATCHLOCAL_PASSWORD to use this from other devices"})
            return False
        try:
            scheme, _, value = self.headers.get("Authorization", "").partition(" ")
            given = base64.b64decode(value).split(b":", 1)[1] if scheme.lower() == "basic" else b""
        except (ValueError, IndexError):
            given = b""
        if hmac.compare_digest(given, PASSWORD.encode()):
            return True
        self.reply(401, {"error": "password required"},
                   extra=[("WWW-Authenticate", 'Basic realm="WatchLocal"')])
        return False

    def do_GET(self):
        if not self.allowed():
            return
        url = urlsplit(self.path)
        if url.path in STATIC:
            name, ctype = STATIC[url.path]
            return self.reply(200, (Path(__file__).parent / "static" / name).read_bytes(), ctype)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        with open_db() as db:
            if url.path == "/api/status":
                return self.reply(200, {**report.status(db), "tz": str(TZ)})
            if url.path not in ("/api/daily", "/api/day"):
                return self.reply(404, {"error": "not found"})
            try:
                device = int(q["device"]) if "device" in q else report.default_device(db)
                day = date.fromisoformat(q["date"]) if "date" in q else report.latest_day(db, device, TZ)
                days = min(max(int(q.get("days", 30)), 1), 366)
                if url.path == "/api/daily":
                    return self.reply(200, report.daily(db, device, day, days, TZ))
                return self.reply(200, report.one_day(db, device, day, TZ))
            except (ValueError, OverflowError):
                return self.reply(400, {"error": "bad parameter"})

    def do_POST(self):
        self.close_connection = True
        if not self.allowed():
            return
        if self.path != "/api/import":
            return self.reply(404, {"error": "not found"})
        if not PASSWORD:
            return self.reply(403, {"error": "Set WATCHLOCAL_PASSWORD to enable uploads"})
        # Browsers send Origin on cross-site posts; the uploaders this is for do not.
        if self.headers.get("Origin"):
            return self.reply(403, {"error": "browser uploads are not accepted"})
        try:
            left = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.reply(411, {"error": "Content-Length required"})
        if not 0 < left <= MAX_UPLOAD:
            return self.reply(413, {"error": "empty or too large"})
        with tempfile.NamedTemporaryFile() as f:
            while left and (chunk := self.rfile.read(min(left, 1 << 20))):
                f.write(chunk)
                left -= len(chunk)
            f.flush()
            if left:
                return self.reply(400, {"error": "upload was cut off"})
            try:
                self.reply(200, {"rows": import_file(f.name, "upload")})
            except store.ImportFailed as e:
                self.reply(422, {"error": str(e)})

    do_PUT = do_POST


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=watch_inbox, daemon=True).start()
    print(f"WatchLocal on port {PORT}, time zone {TZ}, watching {INBOX}")
    ThreadingHTTPServer(("", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
