import json
import os

DEFAULTS = {
    "title": "전력설비 통합 관제",
    "org": "전력설비 감시 테스트베드",
    "listen": "127.0.0.1:8080",
    "prometheus_url": "http://localhost:9090",
    "alertmanager_url": "http://localhost:9093",
    "recorder_url": "",
    "reports_dir": "data/reports",
    "state_dir": "data/state",
    "poll_seconds": 10,
    "sites": {},
    "receivers": {},
    "label_aliases": {},
    "families": {},
    "owners": [],
    "group_by": ["alertname", "site"],
    "report_titles": {},
}


def _read(path):
    with open(path, encoding="utf-8") as f:
        cfg = json.load(f)
    parent = cfg.pop("extends", None)
    if parent:
        if not os.path.isabs(parent):
            parent = os.path.join(os.path.dirname(os.path.abspath(path)), parent)
        base = _read(parent)
        base.update(cfg)
        cfg = base
    return cfg


def load(path):
    """설정 파일을 읽는다. "extends" 로 다른 설정 파일을 이어받을 수 있다."""
    cfg = _read(path)
    cfg.pop("_comment", None)
    merged = dict(DEFAULTS)
    merged.update(cfg)
    base = os.path.dirname(os.path.abspath(path))
    for key in ("reports_dir", "state_dir"):
        p = merged[key]
        if not os.path.isabs(p):
            merged[key] = os.path.normpath(os.path.join(base, p))
    for key in ("prometheus_url", "alertmanager_url", "recorder_url"):
        merged[key] = (merged.get(key) or "").rstrip("/")
    os.makedirs(merged["state_dir"], exist_ok=True)
    return merged
