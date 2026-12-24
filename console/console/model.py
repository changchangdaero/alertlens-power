"""데이터 소스 값을 설비·경보·정합성 판정 형태로 정리한다.

계측 상태(값이 임계치를 넘었는가)와 경보 상태(경보가 생성·전달되었는가)를
따로 계산한 뒤 둘을 대조한다. 둘이 어긋나면 '경보 정합성' 이상으로 표시한다.
"""

import re
import time

from .live import FetchError

LEVEL_ORDER = {"critical": 0, "warning": 1, "stale": 2, "unknown": 3, "normal": 4}

ADDR_RE = re.compile(r"^[\w.\-]+:\d{2,5}$")


def _cmp(op, v, thr):
    if v is None:
        return False
    return v > thr if op == ">" else v < thr if op == "<" else v >= thr if op == ">=" else v <= thr


def resolve_label(labels, name, aliases):
    """라벨 값을 찾되, 없으면 별칭(exported_*, location 등)에서 찾는다."""
    if labels.get(name) not in (None, ""):
        return labels[name], name
    for alt in aliases.get(name, []):
        if labels.get(alt) not in (None, ""):
            return labels[alt], alt
    return None, None


def device_id(fam, labels):
    parts = [labels.get(k) for k in fam["id_labels"]]
    if all(p in (None, "") for p in parts):
        return labels.get("instance") or "?"
    return "/".join(p or "-" for p in parts)


def _alert_matches(fam, dev, labels):
    if labels.get("alertname") != fam.get("alert"):
        return False
    for k in fam["id_labels"]:
        if labels.get(k) != dev["_idvals"].get(k):
            return False
    if dev.get("_dup") and dev.get("site"):
        if labels.get("site") not in (None, "", dev["site"]):
            return False
    return True


def _phase_matches(fam, phase, labels):
    sub = fam.get("sub_label")
    return not sub or labels.get(sub) in (None, phase)


def expected_receiver(cfg, family, site):
    for rule in cfg.get("owners", []):
        if rule.get("family") not in (None, family):
            continue
        if rule.get("site") not in (None, site):
            continue
        return rule.get("receiver")
    return None


def _safe(fn, default):
    try:
        return fn(), None
    except FetchError as e:
        return default, str(e)


def build_devices(cfg, src, prom_alerts, am_alerts, targets):
    aliases = cfg.get("label_aliases", {})
    exporter_addrs = set()
    for t in targets:
        url = t.get("url") or ""
        m = re.match(r"^\w+://([^/]+)/", url)
        if m:
            exporter_addrs.add(m.group(1))
    devices = []
    errors = []

    for fkey, fam in cfg["families"].items():
        try:
            rows, extras = src.samples(fam)
        except FetchError as e:
            errors.append(f"{fam['name']}: {e}")
            continue
        seen, _ = _safe(lambda: src.presence(fam), [])
        thr = fam.get("threshold") or {}
        sub = fam.get("sub_label")

        # 같은 식별값이 사이트별로 여러 개면 식별 손실로 본다.
        id_sites = {}
        for r in rows:
            did = device_id(fam, r["labels"])
            site, _src = resolve_label(r["labels"], "site", aliases)
            id_sites.setdefault(did, set()).add(site)

        by_key = {}
        for r in rows:
            lb = r["labels"]
            did = device_id(fam, lb)
            site, site_from = resolve_label(lb, "site", aliases)
            dup = len(id_sites.get(did, ())) > 1
            key = f"{fkey}:{did}" + (f"@{site}" if dup else "")
            d = by_key.get(key)
            if d is None:
                team, team_from = resolve_label(lb, "team", aliases)
                issues = []
                if site_from and site_from != "site":
                    issues.append(f"site 라벨 없음 → {site_from}={site}")
                if lb.get("exported_team") and lb.get("team") and lb["exported_team"] != lb["team"]:
                    issues.append(f"team 충돌: team={lb['team']}, exported_team={lb['exported_team']}")
                if lb.get("exported_site") and lb.get("site") and lb["exported_site"] != lb["site"]:
                    issues.append(f"site 충돌: site={lb['site']}, exported_site={lb['exported_site']}")
                unident = dup or did in exporter_addrs or (
                    "instance" in fam["id_labels"] and bool(ADDR_RE.match(did)))
                d = by_key[key] = {
                    "key": key, "family": fkey, "family_name": fam["name"],
                    "id": did, "site": site, "site_from": site_from,
                    "team": team, "team_from": team_from,
                    "labels": lb, "label_issues": issues,
                    "unit": fam.get("unit", ""), "metric_name": fam.get("metric_name", ""),
                    "threshold": thr, "phases": [], "value": None,
                    "current_a": None, "rated_a": None,
                    "_idvals": {k: lb.get(k) for k in fam["id_labels"]},
                    "_dup": dup, "unidentified": unident,
                }
            entry = {"value": r["value"], "labels": lb}
            if sub:
                entry["phase"] = lb.get(sub) or "-"
            for ek, erows in extras.items():
                for er in erows:
                    el = er["labels"]
                    if all(el.get(k) == lb.get(k) for k in fam["id_labels"]) and \
                            (not sub or el.get(sub) == lb.get(sub)):
                        entry[ek] = er["value"]
                        break
            d["phases"].append(entry)

        for d in by_key.values():
            vals = [p["value"] for p in d["phases"]]
            if thr.get("op") == "<":
                d["value"] = min(vals)
            else:
                d["value"] = max(vals)
            cur = [p.get("current_a") for p in d["phases"] if p.get("current_a") is not None]
            rat = [p.get("rated_a") for p in d["phases"] if p.get("rated_a") is not None]
            d["current_a"] = max(cur) if cur else None      # 상별 계측이면 최대상 전류
            d["current_sum_a"] = sum(cur) if cur else None
            d["rated_a"] = max(rat) if rat else None
            if sub and len(cur) >= 3:
                avg = sum(cur) / len(cur)
                d["imbalance"] = (max(abs(c - avg) for c in cur) / avg * 100) if avg else None
            for p in d["phases"]:
                p["over"] = _cmp(thr.get("op"), p["value"], thr.get("value", 0))
            over = any(p["over"] for p in d["phases"])
            d["level"] = thr.get("severity", "warning") if over else "normal"
            d["phases"].sort(key=lambda p: p.get("phase", ""))
            devices.append(d)

        # 최근 10분 안에 있었지만 지금은 없는 설비 → 수집 끊김
        current_ids = {(d["family"], d["id"]) for d in by_key.values()}
        stale_ids = {}
        for r in seen:
            did = device_id(fam, r["labels"])
            if (fkey, did) in current_ids or did in stale_ids:
                continue
            site, site_from = resolve_label(r["labels"], "site", aliases)
            stale_ids[did] = {
                "key": f"{fkey}:{did}", "family": fkey, "family_name": fam["name"],
                "id": did, "site": site, "site_from": site_from,
                "team": resolve_label(r["labels"], "team", aliases)[0], "team_from": None,
                "labels": r["labels"], "label_issues": [], "unit": fam.get("unit", ""),
                "metric_name": fam.get("metric_name", ""), "threshold": thr,
                "phases": [], "value": None, "last_value": r["value"],
                "current_a": None, "rated_a": None, "level": "stale",
                "_idvals": {k: r["labels"].get(k) for k in fam["id_labels"]},
                "_dup": False, "unidentified": False,
            }
        devices.extend(stale_ids.values())

    # 경보·수신처 연결
    for d in devices:
        fam = cfg["families"][d["family"]]
        d["alert"] = None
        d["receivers"] = []
        best = None
        for a in prom_alerts:
            if _alert_matches(fam, d, a.get("labels", {})):
                if best is None or (a.get("state") == "firing" and best.get("state") != "firing"):
                    best = a
        if best:
            d["alert"] = {
                "state": best.get("state"),
                "activeAt": best.get("activeAt"),
                "severity": best.get("labels", {}).get("severity"),
                "labels": best.get("labels", {}),
                "value": best.get("value"),
            }
            if d["phases"] and fam.get("sub_label"):
                ph = best.get("labels", {}).get(fam["sub_label"])
                for p in d["phases"]:
                    p["alert"] = p.get("phase") == ph
        recv = set()
        cur = (d["alert"] or {}).get("labels") or {}
        for a in am_alerts:
            al = a.get("labels", {})
            # 지금 발생 중인 경보와 라벨이 어긋나는 Alertmanager 경보(만료 대기 중인 이전 경보)는 제외
            if cur and any(k in al and al[k] != v for k, v in cur.items()):
                continue
            if _alert_matches(fam, d, al):
                for r in a.get("receivers", []):
                    recv.add(r.get("name") if isinstance(r, dict) else r)
        d["receivers"] = sorted(x for x in recv if x)
        d["expected_receiver"] = expected_receiver(cfg, d["family"], d["site"])
        d["consistency"] = judge(d)

    devices.sort(key=lambda d: (d["site"] or "~", list(cfg["families"]).index(d["family"]), d["id"]))
    for d in devices:
        d.pop("_idvals", None)
        d.pop("_dup", None)
    return devices, errors


def judge(d):
    """계측 상태와 경보 상태를 대조해 정합성을 판정한다."""
    exp = d.get("expected_receiver")
    alert = d.get("alert")
    if d["level"] == "stale":
        return {"code": "stale", "text": "수집 끊김", "detail": "최근 10분 내 수집되던 시계열이 사라짐", "sev": "warn"}
    if d.get("unidentified"):
        return {"code": "unidentified", "text": "식별 불가",
                "detail": f"설비 식별값이 수집기 주소({d['id']})로 바뀌었거나 중복됨", "sev": "warn"}
    abnormal = d["level"] in ("warning", "critical")
    if abnormal and not alert:
        return {"code": "missing", "text": "경보 미발생",
                "detail": "계측값이 임계치를 넘었지만 경보가 생성되지 않음", "sev": "bad"}
    if alert and alert["state"] == "pending":
        return {"code": "pending", "text": "판정 대기", "detail": "경보 for 기간 대기 중", "sev": "info"}
    if alert and alert["state"] == "firing":
        if not d["receivers"]:
            return {"code": "unsent", "text": "전송 대기", "detail": "Alertmanager 미수신", "sev": "info"}
        if exp and exp not in d["receivers"]:
            return {"code": "misrouted", "text": "경로 변경",
                    "detail": f"기대 {exp} → 실제 {', '.join(d['receivers'])}", "sev": "bad"}
        if not abnormal:
            return {"code": "orphan", "text": "계측-경보 불일치",
                    "detail": "계측값은 정상 범위인데 경보가 유지됨", "sev": "warn"}
        return {"code": "delivered", "text": "정상 전달", "detail": f"→ {', '.join(d['receivers'])}", "sev": "ok"}
    return {"code": "ok", "text": "정상", "detail": "", "sev": "ok"}


def find_device(cfg, devices, lb):
    """경보 라벨이 가리키는 설비를 찾는다 (경보 이름 + 식별 라벨)."""
    for d in devices:
        fam = cfg["families"][d["family"]]
        if lb.get("alertname") != fam.get("alert"):
            continue
        if not all(lb.get(k) == d["labels"].get(k) for k in fam["id_labels"]):
            continue
        if d.get("site") and lb.get("site") not in (None, "", d["site"]):
            continue
        return d
    return None


def group_issues(cfg, groups, devices):
    """서로 다른 사이트의 경보가 하나의 알림 묶음에 들어갔는지 확인한다."""
    out = []
    for g in groups:
        sites, members = set(), []
        for a in g.get("alerts", []):
            lb = a.get("labels", {})
            match = find_device(cfg, devices, lb)
            site = (match or {}).get("site") or lb.get("site")
            members.append({"id": (match or {}).get("id") or lb.get("instance"), "site": site})
            if site:
                sites.add(site)
        g["members"] = members
        g["sites"] = sorted(sites)
        g["merged"] = len(sites) > 1 and "site" in cfg.get("group_by", [])
        if g["merged"]:
            out.append({
                "code": "merged", "text": "묶음 병합",
                "detail": f"{g['receiver']} | " + ",".join(f"{k}={v}" for k, v in g["labels"].items())
                          + f" 에 사이트 {', '.join(g['sites'])} 경보가 함께 묶임",
                "receiver": g["receiver"], "members": members, "sev": "bad",
            })
    return out


def build_overview(cfg, src, tracker=None):
    now = time.time()
    errors = []
    prom_alerts, e1 = _safe(src.prom_alerts, [])
    am_alerts, e2 = _safe(src.am_alerts, [])
    groups, e3 = _safe(src.am_groups, [])
    targets, e4 = _safe(src.targets, [])
    errors += [e for e in (e1, e2, e3, e4) if e]
    devices, derr = build_devices(cfg, src, prom_alerts, am_alerts, targets)
    errors += derr
    g_issues = group_issues(cfg, groups, devices)

    # 사이트 요약
    site_names = cfg.get("sites", {})
    sites = {}
    for code in site_names:
        sites[code] = {"code": code, "name": site_names[code].get("name", code)}
    for d in devices:
        code = d["site"] or "?"
        if code not in sites:
            sites[code] = {"code": code, "name": "사이트 미상" if code == "?" else code}
    for s in sites.values():
        s.update({"total": 0, "normal": 0, "warning": 0, "critical": 0, "stale": 0,
                  "issues": 0, "receivers": set(), "current_a": 0.0})
    for d in devices:
        s = sites[d["site"] or "?"]
        s["total"] += 1
        lvl = d["level"] if d["level"] in ("normal", "warning", "critical", "stale") else "stale"
        if d.get("unidentified") and lvl == "normal":
            lvl = "stale"
        s[lvl] += 1
        if d["consistency"]["sev"] == "bad" or d["consistency"]["code"] in ("unidentified", "stale"):
            s["issues"] += 1
        for r in d["receivers"]:
            s["receivers"].add(r)
        if d["family"] == "panel" and d.get("current_sum_a"):
            s["current_a"] += d["current_sum_a"]
    for gi in g_issues:
        for m in gi["members"]:
            if m["site"] in sites:
                sites[m["site"]]["issues"] += 1
    site_list = []
    for s in sites.values():
        s["receivers"] = sorted(s["receivers"])
        if s["total"] or s["code"] in site_names:
            site_list.append(s)

    # 알람 목록: Prometheus 경보 + 정합성 이상
    alarms = []
    for a in prom_alerts:
        lb = a.get("labels", {})
        dev = find_device(cfg, devices, lb)
        recv = []
        for am in am_alerts:
            al = am.get("labels", {})
            if al.get("alertname") == lb.get("alertname") and all(
                    al.get(k) == lb.get(k) for k in lb if k not in ("site", "team") and k in al):
                recv = [r.get("name") for r in am.get("receivers", [])]
                break
        alarms.append({
            "source": "prometheus", "state": a.get("state"),
            "since": a.get("activeAt"), "severity": lb.get("severity", "none"),
            "alertname": lb.get("alertname"),
            "site": (dev or {}).get("site") or lb.get("site"),
            "device": (dev or {}).get("id") or device_label(cfg, lb),
            "phase": lb.get("phase"),
            "value": _alarm_value(dev, lb) if dev else _num(a.get("value")),
            "unit": (dev or {}).get("unit", ""),
            "family": (dev or {}).get("family"),
            "receivers": recv,
            "summary": (a.get("annotations") or {}).get("summary", ""),
        })
    for d in devices:
        c = d["consistency"]
        if c["code"] in ("missing", "misrouted", "unidentified", "stale"):
            alarms.append({
                "source": "alertlens", "state": c["code"], "since": None,
                "severity": "critical" if c["sev"] == "bad" else "warning",
                "alertname": c["text"], "site": d["site"], "device": d["id"],
                "phase": None, "value": d["value"], "unit": d["unit"],
                "family": d["family"], "receivers": d["receivers"], "summary": c["detail"],
            })
    for gi in g_issues:
        alarms.append({
            "source": "alertlens", "state": "merged", "since": None, "severity": "warning",
            "alertname": "묶음 병합", "site": ",".join(sorted({m['site'] or '?' for m in gi['members']})),
            "device": ", ".join(m["id"] or "?" for m in gi["members"]), "phase": None,
            "value": None, "unit": "", "family": None, "receivers": [gi["receiver"]],
            "summary": gi["detail"],
        })
    sev_rank = {"critical": 0, "warning": 1, "info": 2, "none": 3}
    alarms.sort(key=lambda a: (0 if a["source"] == "alertlens" else 1, sev_rank.get(a["severity"], 3), a["since"] or ""))

    fam_counts = {}
    for d in devices:
        fam_counts[d["family"]] = fam_counts.get(d["family"], 0) + 1
    integrity = sum(1 for d in devices if d["consistency"]["sev"] == "bad"
                    or d["consistency"]["code"] in ("unidentified", "stale")) + len(g_issues)
    kpi = {
        "devices": len(devices),
        "by_family": fam_counts,
        "normal": sum(1 for d in devices if d["level"] == "normal" and not d.get("unidentified")),
        "warning": sum(1 for d in devices if d["level"] == "warning"),
        "critical": sum(1 for d in devices if d["level"] == "critical"),
        "comm": sum(1 for d in devices if d["level"] == "stale" or d.get("unidentified")),
        "firing": sum(1 for a in prom_alerts if a.get("state") == "firing"),
        "pending": sum(1 for a in prom_alerts if a.get("state") == "pending"),
        "groups": len(groups),
        "integrity": integrity,
        "targets_up": sum(1 for t in targets if t.get("health") == "up"),
        "targets": len(targets),
    }
    changes = tracker.recent(6) if tracker else []
    kpi["changes_24h"] = sum(1 for c in (tracker.all() if tracker else []) if now - c["ts"] < 86400)
    return {
        "ts": now,
        "sources": {"prometheus": e1 is None and e4 is None, "alertmanager": e2 is None and e3 is None},
        "kpi": kpi,
        "devices": devices,
        "sites": site_list,
        "alarms": alarms,
        "groups": groups,
        "group_issues": g_issues,
        "changes": changes,
        "errors": errors,
    }


def device_label(cfg, lb):
    for fam in cfg["families"].values():
        if lb.get("alertname") == fam.get("alert"):
            return device_id(fam, lb)
    return lb.get("instance") or "?"


def _alarm_value(dev, lb):
    for p in dev.get("phases") or []:
        if p.get("phase") and p.get("phase") == lb.get("phase"):
            return p["value"]
    return dev.get("value")


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def build_series(cfg, src, rng_seconds, tracker=None):
    end = time.time()
    start = end - rng_seconds
    step = max(15, int(rng_seconds / 240 // 15 * 15) or 15)
    aliases = cfg.get("label_aliases", {})
    out = {"start": start, "end": end, "step": step, "families": {}, "alerts": {}, "errors": []}
    for fkey, fam in cfg["families"].items():
        try:
            rows = src.series(fam, start, end, step)
        except FetchError as e:
            out["errors"].append(f"{fam['name']}: {e}")
            rows = []
        series = []
        for r in rows:
            lb = r["labels"]
            did = device_id(fam, lb)
            site, site_from = resolve_label(lb, "site", aliases)
            name = did
            if fam.get("sub_label") and lb.get(fam["sub_label"]):
                name += " " + lb[fam["sub_label"]]
            if site_from and site_from != "site":
                name += f" ({site_from})"
            elif not site:
                name += " (site 없음)"
            series.append({"name": name, "id": did, "site": site, "labels": lb, "values": r["values"]})
        # 이름이 같은 시계열(라벨 변경 전후 등)은 서로 다른 라벨을 이름에 붙여 구분한다
        by_name = {}
        for s_ in series:
            by_name.setdefault(s_["name"], []).append(s_)
        for same in by_name.values():
            if len(same) < 2:
                continue
            keys = sorted({k for x in same for k in x["labels"]} - {"__name__"})
            diff = [k for k in keys if len({x["labels"].get(k) for x in same}) > 1]
            pref = [k for k in ("site", "team", "instance") if k in diff] or diff
            for x in same:
                if pref:
                    k = pref[0]
                    x["name"] += f" {k}={x['labels'].get(k, '∅')}"
        series.sort(key=lambda s: s["name"])
        out["families"][fkey] = {
            "name": fam["name"], "unit": fam.get("unit", ""), "metric_name": fam.get("metric_name", ""),
            "threshold": fam.get("threshold"), "query": fam["value"], "series": series,
        }
    out["site_current"] = []
    try:
        q = cfg.get("site_current_query") or "sum by (site) (panel_current_amperes)"
        for r in src.query_range(q, start, end, step):
            out["site_current"].append({"site": r["labels"].get("site"), "values": r["values"]})
    except FetchError as e:
        out["errors"].append(f"사이트 전류: {e}")
    try:
        for r in src.alert_counts(start, end, step):
            out["alerts"][r["labels"].get("severity", "none")] = r["values"]
    except FetchError as e:
        out["errors"].append(f"ALERTS: {e}")
    out["annotations"] = [
        {"ts": c["ts"], "text": c["summary"], "component": c["component"], "id": c["id"]}
        for c in (tracker.all() if tracker else []) if c["ts"] >= start
    ]
    return out


# ---------------------------------------------------------------------------
# 경보 단계별 추적: Prometheus 경보 → Alertmanager 경보 → webhook 수신 기록
# ---------------------------------------------------------------------------

def _compatible(a, b):
    """겹치는 라벨 키의 값이 모두 같으면 같은 경보로 본다 (전송 직전 삭제된 라벨은 무시)."""
    return all(b[k] == v for k, v in a.items() if k in b)


def _short_id(labels):
    import hashlib
    key = ",".join(f"{k}={labels[k]}" for k in sorted(labels))
    return hashlib.sha1(key.encode()).hexdigest()[:12]


def _iso_ts(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    try:
        from datetime import datetime
        return datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def build_alert_trace(cfg, src, tracker=None):
    ov = build_overview(cfg, src, tracker)
    devices = ov["devices"]
    prom_alerts, e1 = _safe(src.prom_alerts, [])
    am_alerts, e2 = _safe(src.am_alerts, [])
    targets, e3 = _safe(src.targets, [])
    errors = [e for e in (e1, e2, e3) if e] + ov["errors"]
    recorder_cfg = bool(cfg.get("recorder_url"))
    records, rec_err = None, None
    if recorder_cfg:
        try:
            records = src.recorder_log()
        except FetchError as e:
            rec_err = str(e)

    fp_group = {}
    for g in ov["groups"]:
        for a in g.get("alerts", []):
            fp_group[a.get("fingerprint")] = g

    rows = []
    for a in prom_alerts:
        lb = a.get("labels", {})
        dev = find_device(cfg, devices, lb)
        since = _iso_ts(a.get("activeAt"))
        am = None
        for m in am_alerts:
            ml = m.get("labels", {})
            if ml.get("alertname") == lb.get("alertname") and _compatible(ml, lb):
                am = m
                break
        receivers = [r.get("name") for r in (am or {}).get("receivers", [])]
        group = fp_group.get((am or {}).get("fingerprint")) if am else None
        delivered = []
        if am and records is not None:
            am_start = _iso_ts(am.get("startsAt")) or since or 0
            for r in records:
                if r.get("receiver") not in receivers or (r.get("ts") or 0) < am_start - 5:
                    continue
                if any(al.get("alertname") == lb.get("alertname") and _compatible(al, lb) for al in r.get("alerts", [])):
                    delivered.append(r)
        first_rx = next((r["ts"] for r in delivered if r.get("status") == "firing"), None)
        expected = (dev or {}).get("expected_receiver")
        if a.get("state") == "pending":
            cls = ("pending", "평가 대기")
        elif not am:
            cls = ("am_missing", "AM 미수신")
        elif group and group.get("merged"):
            cls = ("merged", "그룹 병합")
        elif expected and expected not in receivers:
            cls = ("rerouted", "경로 변경")
        elif dev and dev.get("unidentified"):
            cls = ("unidentified", "식별 손실")
        elif records is None:
            cls = ("unverified", "수신 미확인")
        elif not first_rx:
            cls = ("unverified", "수신 미확인")
        else:
            cls = ("delivered", "전달 확인")
        rows.append({
            "kind": "alert",
            "id": (am or {}).get("fingerprint") or _short_id(lb),
            "id_source": "alertmanager" if am else "local",
            "alertname": lb.get("alertname"),
            "equipment_id": (dev or {}).get("id") or lb.get("equipment_id") or lb.get("instance"),
            "phase": lb.get("phase"),
            "site": lb.get("site") or (dev or {}).get("site"),
            "site_label": "site" if lb.get("site") else ((dev or {}).get("site_from") or None),
            "team": lb.get("team"),
            "severity": lb.get("severity"),
            "state": a.get("state"),
            "since": since,
            "value": _alarm_value(dev, lb) if dev else _num(a.get("value")),
            "unit": (dev or {}).get("unit", ""),
            "labels_prom": lb,
            "labels_am": (am or {}).get("labels"),
            "am_state": ((am or {}).get("status") or {}).get("state"),
            "am_starts": _iso_ts((am or {}).get("startsAt")),
            "receivers": receivers,
            "expected": expected,
            "group": {"receiver": group["receiver"], "labels": group["labels"], "sites": group.get("sites", []),
                      "merged": group.get("merged"), "size": len(group.get("alerts", []))} if group else None,
            "received_at": first_rx,
            "deliveries": [{"ts": r["ts"], "receiver": r["receiver"], "status": r.get("status"),
                            "groupLabels": r.get("groupLabels"), "count": len(r.get("alerts", []))} for r in delivered[-20:]],
            "class": cls[0], "class_text": cls[1],
            "device_key": (dev or {}).get("key"),
        })
    for d in devices:
        if d["consistency"]["code"] == "missing":
            fam = cfg["families"][d["family"]]
            rows.append({
                "kind": "candidate", "id": None, "id_source": None,
                "alertname": fam.get("alert"), "equipment_id": d["id"], "phase": None,
                "site": d["site"], "site_label": d.get("site_from"), "team": d.get("team"),
                "severity": (fam.get("threshold") or {}).get("severity"), "state": None, "since": None,
                "value": d["value"], "unit": d["unit"], "labels_prom": None, "labels_am": None,
                "am_state": None, "am_starts": None, "receivers": [], "expected": d.get("expected_receiver"),
                "group": None, "received_at": None, "deliveries": [],
                "class": "missing", "class_text": "미발생 후보", "device_key": d["key"],
                "series_labels": d["labels"],
            })

    up = [t for t in targets if t.get("health") == "up"]
    last_scrape = max((_iso_ts(t.get("lastScrape")) or 0 for t in targets), default=None) or None
    now = time.time()
    rec_window = [r for r in (records or []) if (r.get("ts") or 0) >= now - 3600]
    stages = {
        "collect": {"ok": e3 is None, "targets": len(targets), "up": len(up), "last": last_scrape,
                    "devices": len([d for d in devices if d["level"] != "stale"])},
        "evaluate": {"ok": e1 is None, "firing": sum(1 for a in prom_alerts if a.get("state") == "firing"),
                     "pending": sum(1 for a in prom_alerts if a.get("state") == "pending"),
                     "candidates": sum(1 for r in rows if r["kind"] == "candidate")},
        "alertmanager": {"ok": e2 is None, "active": len(am_alerts), "groups": len(ov["groups"]),
                         "merged": sum(1 for g in ov["groups"] if g.get("merged"))},
        "webhook": {"configured": recorder_cfg, "ok": records is not None, "error": rec_err,
                    "records_1h": len(rec_window), "last": max((r.get("ts") or 0 for r in records or []), default=None) or None},
    }
    return {"ts": now, "rows": rows, "stages": stages, "errors": errors,
            "sources": {"prometheus": e1 is None, "alertmanager": e2 is None},
            "events": tracker.events(400) if tracker else []}
