"""AlertLens Console 실행 진입점.

    python server.py
    python server.py --port 8080 --config config.json

Python 3.9 이상, 표준 라이브러리만 사용한다.
"""

import argparse
import json
import mimetypes
import os
import sys
import time
import traceback
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from console import __version__
from console import config as config_mod
from console import model
from console.history import Tracker
from console.live import FetchError, LiveSource
from console.reports import ReportStore

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(ROOT, "web")

RANGES = {"15m": 900, "1h": 3600, "3h": 10800, "6h": 21600, "12h": 43200, "24h": 86400}

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("font/woff2", ".woff2")


class App:
    def __init__(self, cfg):
        self.cfg = cfg
        self.src = LiveSource(cfg)
        self.tracker = Tracker(cfg, self.src)
        self.reports = ReportStore(cfg)

    def meta(self):
        fams = {k: {"name": f["name"], "unit": f.get("unit", ""), "metric_name": f.get("metric_name", ""),
                    "threshold": f.get("threshold"), "alert": f.get("alert"), "query": f["value"]}
                for k, f in self.cfg["families"].items()}
        out = {
            "version": __version__, "title": self.cfg["title"], "org": self.cfg["org"],
            "sites": self.cfg["sites"], "receivers": self.cfg["receivers"],
            "families": fams, "group_by": self.cfg.get("group_by"),
            "endpoints": {"prometheus": self.cfg["prometheus_url"],
                          "alertmanager": self.cfg["alertmanager_url"],
                          "recorder": self.cfg.get("recorder_url") or None},
            "poll_seconds": self.cfg.get("poll_seconds", 10),
            "links": {"prometheus_ui": self.cfg.get("prometheus_public_url") or self.cfg["prometheus_url"],
                      "alertmanager_ui": self.cfg.get("alertmanager_public_url") or self.cfg["alertmanager_url"],
                      "grafana": self.cfg.get("grafana_url") or None},
        }
        return out

    def alerts_view(self):
        def safe(fn, default):
            try:
                return fn()
            except FetchError as e:
                return {"error": str(e)} if default is None else default
        rules = safe(self.src.rules, [])
        groups = safe(self.src.am_groups, [])
        ov = model.build_overview(self.cfg, self.src, self.tracker)
        try:
            deliveries = self.src.recorder_log()
        except FetchError as e:
            deliveries = {"error": str(e)}
        return {"ts": time.time(), "rules": rules, "groups": ov["groups"] or groups,
                "group_issues": ov["group_issues"], "alarms": ov["alarms"],
                "devices": ov["devices"], "events": self.tracker.events(300),
                "deliveries": deliveries, "errors": ov["errors"]}

    def reviews_path(self):
        return os.path.join(self.cfg["state_dir"], "reviews.json")

    def reviews_load(self):
        try:
            with open(self.reviews_path(), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}

    def reviews_save(self, key, status, note, who):
        data = self.reviews_load()
        data[key] = {"status": status, "note": note, "by": who, "ts": time.time()}
        tmp = self.reviews_path() + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(tmp, self.reviews_path())
        return data

    def system_view(self):
        out = {"ts": time.time(), "health": self.src.health()}
        for key, fn in (("targets", self.src.targets), ("prom", self.src.prom_status),
                        ("am", self.src.am_status), ("rules", self.src.rules)):
            try:
                out[key] = fn()
            except FetchError as e:
                out[key] = {"error": str(e)}
        if isinstance(out.get("am"), dict):
            cfg = out["am"].get("config") or {}
            out["am"] = {k: v for k, v in out["am"].items() if k != "config"}
            out["am"]["config_lines"] = len((cfg.get("original") or "").splitlines())
        return out


class Handler(BaseHTTPRequestHandler):
    server_version = "AlertLensConsole/" + __version__
    app: App = None

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            return
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    def _json(self, obj, status=200):
        body = json.dumps(obj, ensure_ascii=False, default=str).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _file(self, path, ctype=None):
        try:
            with open(path, "rb") as f:
                data = f.read()
        except OSError:
            return self._json({"error": "not found"}, 404)
        self.send_response(200)
        self.send_header("Content-Type", ctype or mimetypes.guess_type(path)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        if "/assets/" in path or "/fonts/" in path:
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        app = self.app
        try:
            if u.path == "/api/meta":
                return self._json(app.meta())
            if u.path == "/api/health":
                hl = app.src.health()
                try:
                    tg = app.src.targets()
                    hl["collect"] = {"targets": len(tg), "up": sum(1 for t in tg if t.get("health") == "up"),
                                     "last": max((model._iso_ts(t.get("lastScrape")) or 0 for t in tg), default=None) or None}
                except FetchError as e:
                    hl["collect"] = {"error": str(e)}
                return self._json(hl)
            if u.path == "/api/alert-trace":
                return self._json(model.build_alert_trace(app.cfg, app.src, app.tracker))
            if u.path == "/api/reviews":
                return self._json(app.reviews_load())
            if u.path == "/api/overview":
                return self._json(model.build_overview(app.cfg, app.src, app.tracker))
            if u.path == "/api/series":
                rng = RANGES.get(q.get("range", ["6h"])[0], 21600)
                return self._json(model.build_series(app.cfg, app.src, rng, app.tracker))
            if u.path == "/api/alerts":
                return self._json(app.alerts_view())
            if u.path == "/api/deliveries":
                try:
                    return self._json({"deliveries": app.src.recorder_log()})
                except FetchError as e:
                    return self._json({"deliveries": None, "error": str(e)})
            if u.path == "/api/changes":
                return self._json({"changes": list(reversed(app.tracker.all()))})
            if u.path.startswith("/api/changes/"):
                c = app.tracker.change(u.path.rsplit("/", 1)[1])
                return self._json(c) if c else self._json({"error": "not found"}, 404)
            if u.path == "/api/reports":
                return self._json({"reports": app.reports.list(), "dir": app.cfg["reports_dir"]})
            if u.path.startswith("/api/reports/"):
                r = app.reports.get(urllib.parse.unquote(u.path.rsplit("/", 1)[1]))
                return self._json(r) if r else self._json({"error": "not found"}, 404)
            if u.path.startswith("/reports/"):
                p = app.reports.raw_path(urllib.parse.unquote(u.path[len("/reports/"):]))
                return self._file(p, "text/html; charset=utf-8") if p else self._json({"error": "not found"}, 404)
            if u.path == "/api/system":
                return self._json(app.system_view())
            if u.path.startswith("/api/"):
                return self._json({"error": "unknown endpoint"}, 404)
            # 정적 파일
            rel = u.path.lstrip("/") or "index.html"
            path = os.path.normpath(os.path.join(WEB, rel))
            if not path.startswith(WEB) or not os.path.isfile(path):
                path = os.path.join(WEB, "index.html")
            return self._file(path)
        except BrokenPipeError:
            pass
        except Exception as e:
            traceback.print_exc()
            return self._json({"error": f"{type(e).__name__}: {e}"}, 500)



def _do_post(self):
    u = urllib.parse.urlparse(self.path)
    n = int(self.headers.get("Content-Length") or 0)
    try:
        body = json.loads(self.rfile.read(n) or b"{}")
    except ValueError:
        return self._json({"error": "invalid json"}, 400)
    if u.path == "/api/reviews":
        key = str(body.get("key") or "")[:200]
        status = body.get("status")
        if not key or status not in ("pending", "accepted", "rejected"):
            return self._json({"error": "key 와 status(pending|accepted|rejected) 가 필요합니다"}, 400)
        return self._json(self.app.reviews_save(key, status, str(body.get("note") or "")[:500], str(body.get("by") or "operator")[:40]))
    return self._json({"error": "unknown endpoint"}, 404)


Handler.do_POST = _do_post


def auto_detect(cfg):
    """설정을 따로 고치지 않아도 실험 PC에서 바로 쓰도록 흔한 위치를 찾아본다.

    - 보고서: 콘솔 폴더 근처의 alertlens/reports 에 .html 이 있으면 그 폴더를 쓴다 (없으면 동봉한 S1~S4).
    - webhook 기록기: recorder_url 이 비어 있으면 http://localhost:9000/log 를 한 번 확인한다.
    """
    here = ROOT
    for rel in ("../alertlens/reports", "../../alertlens/reports", "../lab-power/alertlens/reports",
                "../reports", "../../reports"):
        cand = os.path.normpath(os.path.join(here, rel))
        try:
            if any(n.lower().endswith(".html") for n in os.listdir(cand)):
                if os.path.normpath(cfg["reports_dir"]) == os.path.normpath(os.path.join(here, "data/reports")):
                    cfg["reports_dir"] = cand
                    print(f"[자동] 실험 보고서 폴더를 찾았습니다: {cand}")
                break
        except OSError:
            continue
    if not cfg.get("recorder_url"):
        from console.live import FetchError, _get, normalize_recorder
        for url in ("http://localhost:9000/log", "http://localhost:9000/"):
            try:
                data = _get(url, timeout=1.5)
                if isinstance(data, (list, dict)):
                    normalize_recorder(data)
                    cfg["recorder_url"] = url
                    print(f"[자동] webhook 기록기를 찾았습니다: {url}")
                    break
            except (FetchError, ValueError, TypeError, AttributeError):
                continue


def main():
    if sys.version_info < (3, 8):
        print("Python 3.8 이상이 필요합니다. 현재:", sys.version.split()[0])
        sys.exit(1)
    ap = argparse.ArgumentParser(description="AlertLens Console")
    ap.add_argument("--config", default=os.path.join(ROOT, "config.json"))
    ap.add_argument("--port", type=int)
    ap.add_argument("--host")
    ap.add_argument("--open", action="store_true", help="서버가 뜨면 브라우저를 연다")
    args = ap.parse_args()

    cfg = config_mod.load(args.config)
    auto_detect(cfg)
    probe = LiveSource(cfg).health()
    if not probe["prometheus"]["ok"]:
        print(f"[알림] Prometheus({cfg['prometheus_url']}) 에 아직 연결되지 않았습니다. 실험 환경을 띄우면 자동으로 연결됩니다.")

    host, port = cfg["listen"].rsplit(":", 1)
    host = args.host or host
    port = args.port or int(port)

    app = App(cfg)
    app.tracker.start()
    Handler.app = app
    httpd = None
    for p in range(port, port + 10):   # 포트가 사용 중이면 다음 포트로
        try:
            httpd = ThreadingHTTPServer((host, p), Handler)
            if p != port:
                print(f"[알림] {port} 포트가 사용 중이라 {p} 포트로 엽니다.")
            port = p
            break
        except OSError:
            continue
    if httpd is None:
        print(f"[오류] {port}~{port + 9} 포트를 모두 열 수 없습니다. 다른 프로그램을 닫거나 --port 로 지정하세요.")
        sys.exit(1)
    httpd.daemon_threads = True
    print(f"AlertLens Console {__version__}")
    print(f"  Prometheus   {cfg['prometheus_url']}")
    print(f"  Alertmanager {cfg['alertmanager_url']}")
    print(f"  보고서 폴더   {cfg['reports_dir']}")
    print(f"  → http://{'localhost' if host in ('0.0.0.0', '127.0.0.1') else host}:{port}")
    if args.open:
        import threading
        import webbrowser
        threading.Timer(0.8, lambda: webbrowser.open(f"http://localhost:{port}")).start()
    print("  이 창을 닫으면 대시보드가 꺼집니다.")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n종료합니다.")


if __name__ == "__main__":
    main()
