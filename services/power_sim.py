"""전력설비 모의 계측기.
/metrics/ups    UPS 배터리 잔량 (설비가 스스로 소속 라벨을 적어 게시)
/metrics/panel  분전반 상별 전류와 정격전류
/snmp?target=X  SNMP exporter처럼 장비 주소를 받아 그 장비의 PDU 계측값을 돌려줌 (장비 식별 라벨 없음)
POST /set?id=UPS-A1&value=80  이상 입력을 바꿈 (회복 시연용)
"""
import random
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

UPS = {  # equipment_id: [site, team, battery %]
    "UPS-A1": ["A", "electrical-A", 15.0],
    "UPS-B1": ["B", "electrical-B", 86.0],
}
PANEL = {  # (equipment_id, phase): [site, team, current A, rated A]
    ("PNL-A1", "L1"): ["A", "electrical-A", 95.0, 100.0],
    ("PNL-A1", "L2"): ["A", "electrical-A", 61.0, 100.0],
    ("PNL-A1", "L3"): ["A", "electrical-A", 58.0, 100.0],
    ("PNL-B1", "L1"): ["B", "electrical-B", 42.0, 100.0],
}
PDU = {  # 장비 주소: [출력 전류 A, 정격 A]
    "pdu-a1": [14.6, 16.0],
    "pdu-a2": [6.2, 16.0],
    "pdu-b1": [15.1, 16.0],
}


def j(v, w=0.4):
    return round(v + random.uniform(-w, w), 2)


def ups_text():
    out = ["# TYPE ups_battery_charge_percent gauge"]
    for eid, (site, team, v) in UPS.items():
        out.append(f'ups_battery_charge_percent{{equipment_id="{eid}",site="{site}",team="{team}"}} {j(v, 0.3)}')
    return out


def panel_text():
    out = ["# TYPE panel_current_amperes gauge"]
    for (eid, ph), (site, team, cur, _) in PANEL.items():
        out.append(f'panel_current_amperes{{equipment_id="{eid}",phase="{ph}",site="{site}",team="{team}"}} {j(cur, 0.8)}')
    out.append("# TYPE panel_rated_current_amperes gauge")
    for (eid, ph), (site, team, _, rated) in PANEL.items():
        out.append(f'panel_rated_current_amperes{{equipment_id="{eid}",phase="{ph}",site="{site}",team="{team}"}} {rated}')
    return out


def pdu_text(target):
    cur, rated = PDU[target]
    return ["# TYPE pdu_output_current_amperes gauge", f"pdu_output_current_amperes {j(cur, 0.15)}",
            "# TYPE pdu_rated_current_amperes gauge", f"pdu_rated_current_amperes {rated}"]


class H(BaseHTTPRequestHandler):
    def reply(self, code, text):
        b = text.encode()
        self.send_response(code)
        self.send_header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if u.path == "/metrics/ups":
            return self.reply(200, "\n".join(ups_text()) + "\n")
        if u.path == "/metrics/panel":
            return self.reply(200, "\n".join(panel_text()) + "\n")
        if u.path == "/snmp":
            t = q.get("target", [""])[0]
            if t not in PDU:
                return self.reply(400, f"unknown target {t}\n")
            return self.reply(200, "\n".join(pdu_text(t)) + "\n")
        self.reply(404, "not found\n")

    def do_POST(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if u.path == "/set":
            eid, val = q["id"][0], float(q["value"][0])
            if eid in UPS:
                UPS[eid][2] = val
            elif eid in PDU:
                PDU[eid][0] = val
            else:
                for k in PANEL:
                    if f"{k[0]}:{k[1]}" == eid:
                        PANEL[k][2] = val
            return self.reply(200, "ok\n")
        self.reply(404, "not found\n")

    def log_message(self, *a):
        pass


ThreadingHTTPServer(("0.0.0.0", 8900), H).serve_forever()
