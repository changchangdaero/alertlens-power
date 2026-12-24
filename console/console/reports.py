"""alertlens.py 가 만든 HTML 보고서를 읽어 구조화된 결과로 바꾼다.

alertlens 0.1 보고서 구조(h1 / 요약 / config diff / 규칙별 블록 / 변화 없는 규칙 표)를 따른다.
보고서 형식이 달라도 읽을 수 있는 부분만 읽고 원문 링크는 항상 제공한다.
"""

import json
import os
import re
from html.parser import HTMLParser

VOID = {"br", "meta", "img", "hr", "input", "link"}


class Node:
    __slots__ = ("tag", "attrs", "children", "parent")

    def __init__(self, tag, attrs=None, parent=None):
        self.tag = tag
        self.attrs = dict(attrs or [])
        self.children = []
        self.parent = parent

    @property
    def cls(self):
        return (self.attrs.get("class") or "").split()

    def text(self):
        out = []
        for c in self.children:
            if isinstance(c, str):
                out.append(c)
            elif c.tag == "br":
                out.append("\n")
            else:
                out.append(c.text())
        return "".join(out)

    def elems(self, tag=None):
        return [c for c in self.children if isinstance(c, Node) and (tag is None or c.tag == tag)]

    def find_all(self, tag):
        res = []
        for c in self.elems():
            if c.tag == tag:
                res.append(c)
            res.extend(c.find_all(tag))
        return res


class _Builder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("root")
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs, self.cur)
        self.cur.children.append(n)
        if tag not in VOID:
            self.cur = n

    def handle_endtag(self, tag):
        n = self.cur
        while n is not self.root and n.tag != tag:
            n = n.parent
        if n is not self.root:
            self.cur = n.parent

    def handle_data(self, data):
        self.cur.children.append(data)


def _clean(s):
    return re.sub(r"[ \t]+", " ", s.replace("\xa0", " ")).strip()


def _table(t):
    rows = []
    for tr in t.find_all("tr"):
        cells = [c for c in tr.elems() if c.tag in ("td", "th")]
        if not cells:
            continue
        rows.append({
            "head": cells[0].tag == "th",
            "changed": "chg" in tr.cls,
            "cells": [_clean(c.text()) for c in cells],
        })
    return rows


def _try_json(s):
    try:
        return json.loads(s)
    except ValueError:
        return s


STAGES = ["수집", "규칙", "보내기 직전", "묶기", "보내기"]


def parse_rule(div):
    h2 = div.elems("h2")[0]
    name = _clean("".join(c for c in h2.children if isinstance(c, str)))
    meta = ""
    for sp in h2.elems("span"):
        meta = _clean(sp.text()).lstrip("·").strip()
    rule = {"name": name, "meta": meta, "link_keys": None, "target_change": None,
            "expr": None, "stage": None, "verdicts": [], "findings": [],
            "series": [], "alerts": [], "groups": []}
    m = re.search(r"연결 키:\s*([^·]+)", meta)
    if m:
        rule["link_keys"] = m.group(1).strip()
    m = re.search(r"대상 변화\s*(.+)$", meta)
    if m:
        rule["target_change"] = m.group(1).strip()

    section = None
    for el in div.elems():
        txt = _clean(el.text())
        if el.tag == "div" and "pipe" in el.cls:
            b = el.elems("b")
            if b:
                rule["stage"] = _clean(b[0].text()).strip("[]")
        elif el.tag == "div" and txt.startswith("규칙:"):
            code = el.find_all("code")
            rule["expr"] = _clean(code[0].text()) if code else txt[3:].strip()
        elif el.tag == "span" and "v" in el.cls:
            tone = "bad" if "red" in el.cls else "ok" if "ok" in el.cls else "muted"
            rule["verdicts"].append({"text": txt, "tone": tone})
        elif el.tag == "ul":
            rule["findings"] += [_clean(li.text()) for li in el.elems("li")]
        elif el.tag == "h3":
            if txt.startswith("①"):
                section = "series"
            elif txt.startswith("②"):
                section = "alerts"
            elif txt.startswith("④"):
                section = "groups"
            else:
                section = None
        elif el.tag == "table" and section:
            rows = _table(el)
            body = [r for r in rows if not r["head"]]
            if section == "series":
                for r in body:
                    c = r["cells"] + [""] * 5
                    rule["series"].append({
                        "selector": c[0], "before_n": _int(c[1]), "after_n": _int(c[2]),
                        "before": _try_json(c[3]), "after": _try_json(c[4]), "changed": r["changed"]})
            elif section == "alerts":
                for r in body:
                    c = r["cells"] + [""] * 3
                    rule["alerts"].append({
                        "target": c[0], "before": _alert_cell(c[1]), "after": _alert_cell(c[2]),
                        "changed": r["changed"]})
            elif section == "groups":
                for r in body:
                    c = r["cells"] + [""] * 3
                    rule["groups"].append({
                        "kind": c[0], "before": _lines(c[1]), "after": _lines(c[2]), "changed": r["changed"]})
            section = None
    return rule


def _lines(s):
    return [x.strip() for x in s.split("\n") if x.strip() and x.strip() != "없음"]


def _int(s):
    try:
        return int(s)
    except (TypeError, ValueError):
        return None


def _alert_cell(s):
    s = s.strip()
    if not s or s == "없음":
        return None
    labels, receiver = s, None
    if "→" in s:
        labels, receiver = s.rsplit("→", 1)
    lb = {}
    for part in labels.replace("\n", " ").split(","):
        if "=" in part:
            k, v = part.split("=", 1)
            lb[k.strip()] = v.strip()
    return {"labels": lb, "receiver": (receiver or "").strip() or None}


def parse(html):
    b = _Builder()
    b.feed(html)
    body = (b.root.find_all("body") or [b.root])[0]
    rep = {"title": None, "meta": {}, "summary": {}, "diff": [], "rules": [], "unchanged": [], "footer": None}
    for el in body.elems():
        txt = _clean(el.text())
        if el.tag == "h1":
            rep["title"] = re.sub(r"^AlertLens report:\s*", "", txt)
        elif el.tag == "div" and "muted" in el.cls and not rep["meta"]:
            m = re.search(r"before\s+(\S+)\s+\(([^)]+)\)\s*·\s*after\s+(\S+)\s+\(([^)]+)\)", txt)
            if m:
                rep["meta"] = {"before": m.group(1), "before_ts": m.group(2),
                               "after": m.group(3), "after_ts": m.group(4)}
            m = re.search(r"expectations:\s*(\S+)", txt)
            if m:
                rep["meta"]["expectations"] = m.group(1)
        elif el.tag == "p" and "changed rules" in txt:
            m = re.search(r"changed rules:\s*(\d+)\s*/\s*(\d+)", txt)
            if m:
                rep["summary"]["changed"] = int(m.group(1))
                rep["summary"]["total"] = int(m.group(2))
            m = re.search(r"defect candidates:\s*(\d+)", txt)
            if m:
                rep["summary"]["defects"] = int(m.group(1))
            m = re.search(r"first observed stage:\s*(.+)$", txt)
            if m:
                rep["summary"]["stage"] = m.group(1).strip()
        elif el.tag == "pre":
            for sp in el.elems("span") or []:
                kind = "add" if "add" in sp.cls else "del" if "del" in sp.cls else "ctx"
                line = sp.text()
                if line.startswith("@@"):
                    kind = "hunk"
                elif line.startswith(("+++", "---")):
                    kind = "file"
                rep["diff"].append({"kind": kind, "text": line})
            if not rep["diff"]:
                rep["diff"] = [{"kind": "ctx", "text": l} for l in el.text().splitlines()]
        elif el.tag == "div" and el.elems("h2"):
            h2 = _clean(el.elems("h2")[0].text())
            if h2.startswith("변화가 관측되지"):
                for t in el.elems("table"):
                    for r in _table(t):
                        if not r["head"]:
                            c = r["cells"] + [""] * 3
                            rep["unchanged"].append({"name": c[0], "target_change": c[1], "verdict": c[2]})
            else:
                try:
                    rep["rules"].append(parse_rule(el))
                except (IndexError, KeyError):
                    pass
        elif el.tag == "p" and "muted" in el.cls:
            rep["footer"] = txt
    return rep


class ReportStore:
    def __init__(self, cfg):
        self.dir = cfg["reports_dir"]
        self.titles = cfg.get("report_titles", {})
        self._cache = {}

    def _files(self):
        try:
            names = os.listdir(self.dir)
        except OSError:
            return []
        return sorted(n for n in names if n.lower().endswith((".html", ".htm")))

    def get(self, rid):
        for n in self._files():
            if os.path.splitext(n)[0] == rid:
                path = os.path.join(self.dir, n)
                mtime = os.path.getmtime(path)
                hit = self._cache.get(path)
                if hit and hit[0] == mtime:
                    return hit[1]
                with open(path, encoding="utf-8", errors="replace") as f:
                    rep = parse(f.read())
                rep.update({"id": rid, "file": n, "mtime": mtime,
                            "title_ko": self.titles.get(rid) or rep.get("title") or rid})
                bad = [r for r in rep["rules"] if any(v["tone"] == "bad" for v in r["verdicts"])]
                rep["summary"].setdefault("defects", len(bad))
                rep["verdicts"] = sorted({v["text"] for r in rep["rules"] for v in r["verdicts"] if v["tone"] == "bad"})
                self._cache[path] = (mtime, rep)
                return rep
        return None

    def list(self):
        out = []
        for n in self._files():
            rid = os.path.splitext(n)[0]
            rep = self.get(rid)
            if not rep:
                continue
            item = {k: rep.get(k) for k in ("id", "file", "mtime", "title", "title_ko", "meta", "summary", "verdicts")}
            item["rules"] = [r["name"] for r in rep["rules"]]
            out.append(item)
        return out

    def raw_path(self, name):
        name = os.path.basename(name)
        if name not in self._files():
            return None
        return os.path.join(self.dir, name)
