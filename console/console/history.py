"""설정 변경과 경보 상태 변화를 주기적으로 기록한다.

- 설정: Prometheus /api/v1/status/config, Alertmanager /api/v2/status 의 설정 원문을
  해시로 비교해 바뀌면 전후 원문과 unified diff 를 남긴다.
- 경보: Prometheus 활성 경보의 라벨 집합을 기준으로 대기/발생/해제를 기록한다.
"""

import difflib
import hashlib
import json
import os
import threading
import time

from .live import FetchError


def _h(text):
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()[:12]


def _key(labels):
    return ",".join(f"{k}={labels[k]}" for k in sorted(labels))


def summarize_diff(lines):
    """diff 에서 바뀐 핵심 키를 짧게 뽑는다."""
    keys = []
    for ln in lines:
        if not ln or ln[0] not in "+-" or ln.startswith(("+++", "---")):
            continue
        body = ln[1:].strip().lstrip("- ").strip()
        if not body or body.startswith("#"):
            continue
        k = body.split(":")[0].strip()
        if k and k not in keys:
            keys.append(k)
    return keys[:4]


class Tracker:
    def __init__(self, cfg, src):
        self.cfg = cfg
        self.src = src
        self.lock = threading.Lock()
        self.path = os.path.join(cfg["state_dir"], "history.json")
        self.state = {"configs": {}, "changes": [], "events": [], "active": {}}
        self._load()
        self._stop = threading.Event()

    # ---------- 저장 ----------
    def _load(self):
        try:
            with open(self.path, encoding="utf-8") as f:
                self.state.update(json.load(f))
        except (OSError, ValueError):
            pass

    def _save(self):
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.state, f, ensure_ascii=False)
        os.replace(tmp, self.path)

    # ---------- 조회 ----------
    def all(self):
        with self.lock:
            return [dict(c, before=None, after=None) for c in self.state["changes"]]

    def recent(self, n):
        return list(reversed(self.all()))[:n]

    def change(self, cid):
        with self.lock:
            for c in self.state["changes"]:
                if c["id"] == cid:
                    return dict(c)
        return None

    def events(self, n=200):
        with self.lock:
            return list(reversed(self.state["events"]))[:n]

    # ---------- 수집 ----------
    def poll_once(self):
        now = time.time()
        changed = False
        for comp, getter in (("prometheus", self.src.prom_config),
                             ("alertmanager", self.src.am_config)):
            try:
                text = getter()
            except FetchError:
                continue
            if not text:
                continue
            h = _h(text)
            prev = self.state["configs"].get(comp)
            if prev is None:
                self.state["configs"][comp] = {"hash": h, "text": text, "ts": now}
                changed = True
                continue
            if prev["hash"] == h:
                continue
            diff = list(difflib.unified_diff(
                prev["text"].splitlines(), text.splitlines(),
                fromfile=f"before/{comp}.yml", tofile=f"after/{comp}.yml", lineterm="", n=3))
            keys = summarize_diff(diff)
            adds = sum(1 for l in diff if l.startswith("+") and not l.startswith("+++"))
            dels = sum(1 for l in diff if l.startswith("-") and not l.startswith("---"))
            entry = {
                "id": f"{comp[:4]}-{int(now)}",
                "ts": now, "component": comp,
                "hash_before": prev["hash"], "hash_after": h,
                "summary": (", ".join(keys) or "설정 변경"),
                "added": adds, "removed": dels,
                "diff": diff, "before": prev["text"], "after": text,
            }
            with self.lock:
                self.state["changes"].append(entry)
                self.state["changes"] = self.state["changes"][-200:]
            self.state["configs"][comp] = {"hash": h, "text": text, "ts": now}
            changed = True

        try:
            alerts = self.src.prom_alerts()
        except FetchError:
            alerts = None
        if alerts is not None:
            active = {}
            for a in alerts:
                lb = a.get("labels", {})
                active[_key(lb)] = {"labels": lb, "state": a.get("state"), "since": a.get("activeAt")}
            prev = self.state["active"]
            evs = []
            for k, a in active.items():
                p = prev.get(k)
                if p is None or p["state"] != a["state"]:
                    evs.append({"ts": now, "kind": a["state"], "labels": a["labels"]})
            for k, p in prev.items():
                if k not in active:
                    evs.append({"ts": now, "kind": "resolved", "labels": p["labels"]})
            if evs or active.keys() != prev.keys():
                with self.lock:
                    self.state["events"].extend(evs)
                    self.state["events"] = self.state["events"][-1000:]
                    self.state["active"] = active
                changed = True
        if changed:
            with self.lock:
                self._save()

    def run(self):
        interval = max(3, int(self.cfg.get("poll_seconds", 10)))
        while not self._stop.is_set():
            try:
                self.poll_once()
            except Exception as e:  # 수집 루프는 멈추지 않는다
                print("[tracker]", type(e).__name__, e)
            self._stop.wait(interval)

    def start(self):
        t = threading.Thread(target=self.run, daemon=True, name="tracker")
        t.start()
        return t
