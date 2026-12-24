"""Alertmanager webhook 기록기. 실제 메신저 대신 수신처별로 받은 알림을 기록한다.
POST /hook/<수신처>  알림 기록
GET  /log            기록 전체 (JSON Lines)
GET  /metrics        수신처별 수신 건수와 현재 알림 묶음을 Prometheus 형식으로 제공
"""
import json
import time
from collections import defaultdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock

LOG = Path("/data/notifications.jsonl")
lock = Lock()
alerts_total = defaultdict(int)      # (receiver, alertname, equipment) -> 알림 안의 경보 수 누적
batches_total = defaultdict(int)     # (receiver, group) -> 받은 알림(묶음) 수
group_size = {}                      # (receiver, group) -> (마지막 묶음의 경보 수, 받은 시각)


def esc(s):
    return str(s).replace("\\", "\\\\").replace('"', '\\"')


def equip(a):
    lb = a.get("labels", {})
    return lb.get("equipment_id") or lb.get("instance") or "-"


class H(BaseHTTPRequestHandler):
    def reply(self, code, body, ctype="text/plain; charset=utf-8"):
        b = body.encode() if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        receiver = self.path.rsplit("/", 1)[-1]
        now = time.time()
        firing = [a for a in body.get("alerts", []) if a.get("status") == "firing"]
        group = ",".join(f"{k}={v}" for k, v in sorted(body.get("groupLabels", {}).items()))
        with lock:
            for a in firing:
                alerts_total[(receiver, a["labels"].get("alertname", ""), equip(a))] += 1
            batches_total[(receiver, group)] += 1
            group_size[(receiver, group)] = (len(firing), now)
            with LOG.open("a", encoding="utf-8") as f:
                f.write(json.dumps({"received_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)),
                                    "receiver": receiver, "groupLabels": body.get("groupLabels", {}),
                                    "alerts": [{"status": a.get("status"), "labels": a.get("labels"),
                                                "startsAt": a.get("startsAt")} for a in body.get("alerts", [])]},
                                   ensure_ascii=False) + "\n")
        self.reply(200, "ok")

    def do_GET(self):
        if self.path == "/log":
            with lock:
                data = LOG.read_bytes() if LOG.exists() else b""
            return self.reply(200, data, "application/x-ndjson; charset=utf-8")
        if self.path == "/metrics":
            out = ["# TYPE recorder_alerts_received_total counter"]
            with lock:
                for (r, an, eq), v in alerts_total.items():
                    out.append(f'recorder_alerts_received_total{{receiver="{esc(r)}",alertname="{esc(an)}",equipment="{esc(eq)}"}} {v}')
                out.append("# TYPE recorder_notifications_total counter")
                for (r, g), v in batches_total.items():
                    out.append(f'recorder_notifications_total{{receiver="{esc(r)}",group="{esc(g)}"}} {v}')
                out.append("# TYPE recorder_group_alerts gauge")
                out.append("# TYPE recorder_group_last_seconds gauge")
                for (r, g), (n, t) in group_size.items():
                    out.append(f'recorder_group_alerts{{receiver="{esc(r)}",group="{esc(g)}"}} {n}')
                    out.append(f'recorder_group_last_seconds{{receiver="{esc(r)}",group="{esc(g)}"}} {t}')
            return self.reply(200, "\n".join(out) + "\n")
        self.reply(404, "not found")

    def log_message(self, *a):
        pass


ThreadingHTTPServer(("0.0.0.0", 5001), H).serve_forever()
