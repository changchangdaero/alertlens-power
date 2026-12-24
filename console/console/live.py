"""Prometheus / Alertmanager / webhook 기록기에서 실제 값을 읽는 데이터 소스."""

import json
import time
import urllib.error
import urllib.parse
import urllib.request


class FetchError(Exception):
    pass


def _get(url, params=None, timeout=4.0):
    if params:
        url = url + "?" + urllib.parse.urlencode(params, doseq=True)
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read()
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = json.loads(e.read()).get("error", "")
        except Exception:
            pass
        raise FetchError(f"HTTP {e.code} {detail}".strip())
    except (urllib.error.URLError, OSError) as e:
        raise FetchError(str(getattr(e, "reason", e)))
    try:
        return json.loads(body)
    except ValueError:
        return body.decode("utf-8", "replace")


class LiveSource:

    def __init__(self, cfg):
        self.cfg = cfg
        self.prom = cfg["prometheus_url"]
        self.am = cfg["alertmanager_url"]
        self.recorder = cfg.get("recorder_url") or ""

    # ---------- Prometheus ----------
    def _prom(self, path, params=None):
        data = _get(self.prom + path, params)
        if not isinstance(data, dict) or data.get("status") != "success":
            err = data.get("error") if isinstance(data, dict) else "invalid response"
            raise FetchError(err or "query failed")
        return data["data"]

    def query(self, q, ts=None):
        params = {"query": q}
        if ts:
            params["time"] = ts
        res = self._prom("/api/v1/query", params)
        out = []
        for r in res.get("result", []):
            try:
                v = float(r["value"][1])
            except (KeyError, ValueError, TypeError):
                continue
            out.append({"labels": r.get("metric", {}), "value": v})
        return out

    def query_range(self, q, start, end, step):
        res = self._prom("/api/v1/query_range",
                         {"query": q, "start": start, "end": end, "step": step})
        out = []
        for r in res.get("result", []):
            vals = []
            for t, v in r.get("values", []):
                try:
                    vals.append((float(t), float(v)))
                except ValueError:
                    pass
            out.append({"labels": r.get("metric", {}), "values": vals})
        return out

    def samples(self, fam):
        rows = self.query(fam["value"])
        extras = {}
        for key, q in (fam.get("extra") or {}).items():
            try:
                extras[key] = self.query(q)
            except FetchError:
                extras[key] = []
        return rows, extras

    def presence(self, fam, window="10m"):
        q = fam.get("presence") or fam["value"]
        return self.query(f"last_over_time({q}[{window}])")

    def series(self, fam, start, end, step):
        return self.query_range(fam["value"], start, end, step)

    def alert_counts(self, start, end, step):
        return self.query_range('count by (severity) (ALERTS{alertstate="firing"})',
                                start, end, step)

    def prom_alerts(self):
        return self._prom("/api/v1/alerts").get("alerts", [])

    def rules(self):
        out = []
        for g in self._prom("/api/v1/rules").get("groups", []):
            for r in g.get("rules", []):
                if r.get("type") != "alerting":
                    continue
                out.append({
                    "group": g.get("name"),
                    "name": r.get("name"),
                    "query": r.get("query"),
                    "duration": r.get("duration", 0),
                    "labels": r.get("labels", {}),
                    "state": r.get("state"),
                    "health": r.get("health"),
                    "lastError": r.get("lastError", ""),
                    "lastEvaluation": r.get("lastEvaluation"),
                    "evaluationTime": r.get("evaluationTime"),
                    "alerts": len(r.get("alerts", [])),
                })
        return out

    def targets(self):
        out = []
        for t in self._prom("/api/v1/targets", {"state": "active"}).get("activeTargets", []):
            out.append({
                "job": t.get("scrapePool") or t.get("labels", {}).get("job"),
                "instance": t.get("labels", {}).get("instance"),
                "url": t.get("scrapeUrl"),
                "health": t.get("health"),
                "lastScrape": t.get("lastScrape"),
                "duration": t.get("lastScrapeDuration"),
                "error": t.get("lastError", ""),
                "interval": t.get("scrapeInterval"),
                "labels": t.get("labels", {}),
            })
        return out

    def prom_status(self):
        out = {}
        for key, path in (("build", "/api/v1/status/buildinfo"),
                          ("runtime", "/api/v1/status/runtimeinfo"),
                          ("tsdb", "/api/v1/status/tsdb")):
            try:
                out[key] = self._prom(path)
            except FetchError as e:
                out[key] = {"error": str(e)}
        return out

    def prom_config(self):
        return self._prom("/api/v1/status/config").get("yaml", "")

    # ---------- Alertmanager ----------
    def am_alerts(self):
        data = _get(self.am + "/api/v2/alerts")
        return data if isinstance(data, list) else []

    def am_groups(self):
        data = _get(self.am + "/api/v2/alerts/groups")
        out = []
        for g in data if isinstance(data, list) else []:
            out.append({
                "labels": g.get("labels", {}),
                "receiver": (g.get("receiver") or {}).get("name"),
                "alerts": g.get("alerts", []),
            })
        return out

    def am_status(self):
        data = _get(self.am + "/api/v2/status")
        return data if isinstance(data, dict) else {}

    def am_config(self):
        return (self.am_status().get("config") or {}).get("original", "")

    # ---------- webhook 기록기 ----------
    def recorder_log(self):
        if not self.recorder:
            return None
        data = _get(self.recorder)
        return normalize_recorder(data)

    # ---------- 연결 상태 ----------
    def health(self):
        out = {}
        t0 = time.time()
        try:
            b = self._prom("/api/v1/status/buildinfo")
            out["prometheus"] = {"ok": True, "version": b.get("version"),
                                 "latency_ms": round((time.time() - t0) * 1000)}
        except FetchError as e:
            out["prometheus"] = {"ok": False, "error": str(e)}
        t0 = time.time()
        try:
            s = self.am_status()
            out["alertmanager"] = {"ok": True,
                                   "version": (s.get("versionInfo") or {}).get("version"),
                                   "latency_ms": round((time.time() - t0) * 1000)}
        except FetchError as e:
            out["alertmanager"] = {"ok": False, "error": str(e)}
        if self.recorder:
            try:
                log = self.recorder_log()
                out["recorder"] = {"ok": True, "records": len(log or [])}
            except FetchError as e:
                out["recorder"] = {"ok": False, "error": str(e)}
        else:
            out["recorder"] = {"ok": None, "error": "미설정"}
        return out


def _ts(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v) / (1000.0 if v > 1e11 else 1.0)
    try:
        from datetime import datetime
        s = str(v).replace("Z", "+00:00")
        return datetime.fromisoformat(s).timestamp()
    except ValueError:
        return None


def normalize_recorder(data):
    """기록기 응답을 [{ts, receiver, status, groupLabels, alerts:[labels]}] 로 맞춘다.

    Alertmanager webhook 본문을 그대로 저장한 목록이면 대부분 읽힌다.
    """
    if isinstance(data, (str, bytes)):
        # JSON Lines (한 줄에 기록 하나)
        if isinstance(data, bytes):
            data = data.decode("utf-8", "replace")
        recs = []
        for line in data.splitlines():
            line = line.strip()
            if line:
                try:
                    recs.append(json.loads(line))
                except ValueError:
                    continue
        data = recs
    if isinstance(data, dict):
        for key in ("records", "log", "items", "data", "entries"):
            if isinstance(data.get(key), list):
                data = data[key]
                break
        else:
            # {receiver: [records]} 형태
            flat = []
            for k, v in data.items():
                if isinstance(v, list):
                    for item in v:
                        if isinstance(item, dict):
                            item = dict(item)
                            item.setdefault("receiver", k)
                            flat.append(item)
            data = flat
    out = []
    for rec in data if isinstance(data, list) else []:
        if not isinstance(rec, dict):
            continue
        body = rec.get("payload") or rec.get("body") or rec
        if isinstance(body, str):
            try:
                body = json.loads(body)
            except ValueError:
                body = {}
        ts = None
        for k in ("received_at", "receivedAt", "ts", "time", "timestamp", "at"):
            if k in rec:
                ts = _ts(rec[k])
                break
        receiver = rec.get("receiver") or body.get("receiver") or rec.get("path", "").strip("/")
        raw_alerts = [a for a in body.get("alerts", []) if isinstance(a, dict)]
        alerts = [a.get("labels", {}) for a in raw_alerts]
        status = body.get("status")
        if not status:
            # 묶음 status 없이 경보별 status 만 기록하는 기록기
            sts = {a.get("status") for a in raw_alerts}
            status = "firing" if "firing" in sts else ("resolved" if "resolved" in sts else None)
        out.append({
            "ts": ts,
            "receiver": receiver,
            "status": status,
            "groupLabels": body.get("groupLabels", {}),
            "alerts": alerts,
        })
    out.sort(key=lambda r: r["ts"] or 0)
    return out
