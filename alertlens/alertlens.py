"""AlertLens 최소 구현 (결정적 비교).

  python alertlens.py snapshot <이름>
  python alertlens.py diff <변경 전> <변경 후> --title "제목" --out report.html

스냅샷: 규칙 선택자별 원본 시계열, Prometheus 경보, Alertmanager 수신 경보(실제 수신처 포함),
        기록기의 최근 수신 기록, Prometheus·Alertmanager 설정.
비교: 대상 연결(연결 키 + exported_ 양방향 별칭) → 차이가 처음 관측된 단계 → 수신처·묶음 영향
      → 사람이 적은 기대 조건(expectations.yml) 위반 여부.
LLM 의도 추론은 이 최소 구현에 포함하지 않는다.
"""
import argparse
import datetime as dt
import difflib
import html
import json
import re
import time
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

import yaml

HERE = Path(__file__).parent
LAB = HERE.parent
PROM = "http://127.0.0.1:19090"
AM = "http://127.0.0.1:19093"
REC = "http://127.0.0.1:15001"
SNAP = HERE / "snapshots"
STAGES = ["수집", "규칙", "보내기 직전", "묶기", "보내기"]


def get(url):
    with urllib.request.urlopen(url, timeout=15) as r:
        return r.read().decode("utf-8")


def prom(path, **params):
    q = urllib.parse.urlencode(params, doseq=True)
    return json.loads(get(f"{PROM}{path}?{q}"))["data"]


# ---------------------------------------------------------------- snapshot
def selectors(query, names):
    out = []
    for m in re.finditer(r"([a-zA-Z_:][a-zA-Z0-9_:]*)\s*(\{[^}]*\})?", query):
        name, br = m.group(1), m.group(2) or ""
        if name in names and query[m.end():m.end() + 1] != "(":
            out.append(name + br)
    return list(dict.fromkeys(out))


def snapshot(name):
    now = time.time()
    names = set(prom("/api/v1/label/__name__/values"))
    rules = []
    for g in prom("/api/v1/rules")["groups"]:
        for r in g["rules"]:
            if r["type"] != "alerting":
                continue
            sels = {}
            for s in selectors(r["query"], names):
                series = prom("/api/v1/series", **{"match[]": s, "start": now - 45, "end": now})
                sels[s] = series
            rules.append({"name": r["name"], "query": r["query"], "labels": r.get("labels", {}), "selectors": sels})
    palerts = [a for a in prom("/api/v1/alerts")["alerts"] if a["state"] == "firing"]
    amalerts = json.loads(get(f"{AM}/api/v2/alerts?active=true&silenced=false&inhibited=false"))
    # Prometheus가 최근 100초 안에 다시 보낸 경보만 남긴다 (설정 변경 전 사본이 만료 전까지 남는 것을 제외)
    amalerts = [x for x in amalerts if now - dt.datetime.fromisoformat(x["updatedAt"].replace("Z", "+00:00")).timestamp() <= 100]
    log = [json.loads(l) for l in get(f"{REC}/log").splitlines() if l.strip()]
    recent = {}
    for e in log:
        t = dt.datetime.strptime(e["received_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc).timestamp()
        if now - t <= 100:
            firing = [a for a in e["alerts"] if a["status"] == "firing"]
            if firing:
                key = e["receiver"] + "|" + json.dumps(e["groupLabels"], sort_keys=True, ensure_ascii=False)
                recent[key] = {"receiver": e["receiver"], "groupLabels": e["groupLabels"], "alerts": firing,
                               "received_at": e["received_at"]}
    ext = yaml.safe_load(prom("/api/v1/status/config")["yaml"]).get("global", {}).get("external_labels", {}) or {}
    snap = {"name": name, "taken_at": dt.datetime.now().isoformat(timespec="seconds"), "rules": rules,
            "prom_alerts": palerts, "am_alerts": amalerts, "delivered": list(recent.values()),
            "external_labels": ext,
            "prometheus_yml": (LAB / "prometheus" / "prometheus.yml").read_text(encoding="utf-8"),
            "alertmanager_yml": (LAB / "alertmanager" / "alertmanager.yml").read_text(encoding="utf-8")}
    SNAP.mkdir(exist_ok=True)
    (SNAP / f"{name}.json").write_text(json.dumps(snap, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"snapshot {name}: 규칙 {len(rules)}, Prometheus 경보 {len(palerts)}, Alertmanager 경보 {len(amalerts)}, 최근 수신 묶음 {len(recent)}")


# ---------------------------------------------------------------- diff helpers
def lv(labels, k):
    """연결 키 값. 별칭 exported_k 와 양방향으로 대응."""
    if k in labels:
        return labels[k]
    if "exported_" + k in labels:
        return labels["exported_" + k]
    if k.startswith("exported_") and k[9:] in labels:
        return labels[k[9:]]
    return None


def keyof(labels, keys):
    vals = [lv(labels, k) for k in keys]
    return None if any(v is None for v in vals) else "/".join(vals)


def strip(labels, drop):
    return {k: v for k, v in labels.items() if k not in drop and k != "__name__"}


def route_info(am_yml):
    cfg = yaml.safe_load(am_yml)
    r = cfg["route"]
    labels = set(r.get("group_by", []))
    for c in r.get("routes", []):
        labels |= set(c.get("group_by", []))
        for m in c.get("matchers", []):
            labels.add(re.split(r"[=!~]", m, 1)[0].strip())
    return cfg, labels


def group_by_for(cfg, receiver):
    r = cfg["route"]
    for c in r.get("routes", []):
        if c.get("receiver") == receiver and "group_by" in c:
            return c["group_by"]
    return r.get("group_by", [])


def link(before, after, keys):
    """연결 키로 변경 전후 대상을 묶는다. 반환: [(키, [전], [후])], 판단 보류 목록"""
    b, a = defaultdict(list), defaultdict(list)
    nb, na = [], []
    for x in before:
        k = keyof(x, keys)
        (b[k].append(x) if k else nb.append(x))
    for x in after:
        k = keyof(x, keys)
        (a[k].append(x) if k else na.append(x))
    pairs = [(k, b.get(k, []), a.get(k, [])) for k in sorted(set(b) | set(a))]
    return pairs, nb, na


def outcome(pairs, unl_b, unl_a):
    kinds = Counter()
    for _, x, y in pairs:
        nb, na = len(x), len(y)
        if nb == na == 1:
            kinds["1→1"] += 1
        elif na == 0:
            kinds[f"{nb}→0 소멸"] += 1
        elif nb == 0:
            kinds[f"0→{na} 신규"] += 1
        else:
            kinds[f"{nb}→{na} " + ("병합" if na < nb else "분리" if na > nb else "판단 보류")] += 1
    if unl_b or unl_a:
        kinds["식별 불가"] += len(unl_b) + len(unl_a)
    return ", ".join(f"{k} ×{v}" if v > 1 else k for k, v in kinds.items()) or "대상 없음"


def dist(series, labels):
    out = {}
    for l in sorted(labels):
        c = Counter(s.get(l) for s in series if l in s)
        if c:
            out[l] = dict(sorted(c.items()))
    return out


# ---------------------------------------------------------------- diff
def diff(bn, an, title, out, expect_path):
    B = json.loads((SNAP / f"{bn}.json").read_text(encoding="utf-8"))
    A = json.loads((SNAP / f"{an}.json").read_text(encoding="utf-8"))
    conf = yaml.safe_load((HERE / "alertlens.yml").read_text(encoding="utf-8"))
    expect = yaml.safe_load(Path(expect_path).read_text(encoding="utf-8")) if expect_path else {}
    cfgB, refB = route_info(B["alertmanager_yml"])
    cfgA, refA = route_info(A["alertmanager_yml"])
    ext = set(B["external_labels"]) | set(A["external_labels"])
    results = []
    for rule in B["rules"]:
        name = rule["name"]
        keys = conf["link_keys"].get(name, [])
        ruleA = next((r for r in A["rules"] if r["name"] == name), {"selectors": {}})
        ref = set(keys) | refB | refA | {"instance"}
        for s in rule["selectors"]:
            ref |= set(re.findall(r"([a-zA-Z_][a-zA-Z0-9_]*)\s*[=!~]", s))
        refx = ref | {"exported_" + r for r in ref}
        # 1) 원본 시계열
        sel_rows, sel_diff = [], False
        for s in sorted(set(rule["selectors"]) | set(ruleA["selectors"])):
            sb, sa = rule["selectors"].get(s, []), ruleA["selectors"].get(s, [])
            db, da = dist(sb, refx), dist(sa, refx)
            changed = len(sb) != len(sa) or db != da
            sel_diff |= changed
            sel_rows.append({"selector": s, "before": len(sb), "after": len(sa), "dist_before": db, "dist_after": da, "changed": changed})
        # 2) Prometheus 경보
        pb = [strip(x["labels"], set()) for x in B["prom_alerts"] if x["labels"]["alertname"] == name]
        pa = [strip(x["labels"], set()) for x in A["prom_alerts"] if x["labels"]["alertname"] == name]
        ppairs, pnb, pna = link(pb, pa, keys)
        prom_diff = bool(pnb or pna) or any(sorted(map(json.dumps, x)) != sorted(map(json.dumps, y)) for _, x, y in ppairs)
        # 3) Alertmanager 수신 경보 (external_labels 보정)
        ab = [x for x in B["am_alerts"] if x["labels"]["alertname"] == name]
        aa = [x for x in A["am_alerts"] if x["labels"]["alertname"] == name]

        def relabel_delta(prom_list, am_list):
            d = set()
            for p in prom_list:
                k = keyof(p, keys)
                for m in am_list:
                    if keyof(m["labels"], keys) == k:
                        ml = strip(m["labels"], ext)
                        d |= {f"-{x}" for x in set(p) - set(ml)} | {f"+{x}" for x in set(ml) - set(p)}
            return d
        am_diff = relabel_delta(pb, ab) != relabel_delta(pa, aa)
        apairs, anb, ana = link([strip(x["labels"], ext) | {"__recv": ",".join(r["name"] for r in x["receivers"])} for x in ab],
                                [strip(x["labels"], ext) | {"__recv": ",".join(r["name"] for r in x["receivers"])} for x in aa], keys)
        # 4) 묶음 (예측: 설정의 group_by)

        def groups(am_list, cfg):
            g = defaultdict(list)
            for x in am_list:
                for r in x["receivers"]:
                    gb = group_by_for(cfg, r["name"])
                    gk = ",".join(f"{l}={x['labels'].get(l, '')}" for l in gb)
                    g[(r["name"], gk)].append(keyof(x["labels"], keys) or "식별 불가")
            return {f"{k[0]} | {k[1]}": sorted(v) for k, v in g.items()}
        gB, gA = groups(ab, cfgB), groups(aa, cfgA)
        recvB = {keyof(x["labels"], keys) or "식별 불가": ",".join(r["name"] for r in x["receivers"]) for x in ab}
        recvA = {keyof(x["labels"], keys) or "식별 불가": ",".join(r["name"] for r in x["receivers"]) for x in aa}
        route_diff = recvB != recvA or gB != gA
        delB = [d for d in B["delivered"] if any(a["labels"]["alertname"] == name for a in d["alerts"])]
        delA = [d for d in A["delivered"] if any(a["labels"]["alertname"] == name for a in d["alerts"])]
        # 처음 관측 단계
        first = None
        if sel_diff:
            first = "수집"
        elif prom_diff:
            first = "규칙"
        elif am_diff:
            first = "보내기 직전"
        elif route_diff:
            first = "묶기"
        # 기대 조건 위반
        viol = []
        ex = expect.get(name, {})
        akeys = {keyof(x["labels"], keys) for x in aa}
        unident = [x for x in aa if keyof(x["labels"], keys) is None]
        bkeys = {keyof(x["labels"], keys) for x in ab}
        newkeys = sorted(k for k in akeys if k and k not in bkeys)
        merged = [r for r in sel_rows if 0 < r["after"] < r["before"]]
        if merged:
            viol.append(("시계열 병합", "선택자 " + ", ".join(f"{r['selector']} {r['before']}→{r['after']}" for r in merged) +
                         ": 서로 다른 설비의 시계열이 하나로 합쳐졌을 수 있음 (설비 식별 라벨 확인 필요)"))
        for f in ex.get("fire", []):
            if f not in akeys:
                if unident or newkeys or len(aa) > 0 and any(len(y) > 1 for _, _, y in apairs):
                    viol.append(("판단 보류", f"{f}: 변경 후 경보를 설비 단위로 식별할 수 없음"
                                 + (f" (새 식별 값 {', '.join(newkeys)} 의 경보가 어느 설비인지 알 수 없음)" if newkeys else "")))
                else:
                    sel0 = [r["selector"] for r in sel_rows if r["before"] > 0 and r["after"] == 0]
                    why = f" (선택자 {', '.join(sel0)} 의 시계열 수가 0이 됨 → 선택자 단절 후보)" if sel0 else ""
                    viol.append(("경보 미발생", f"{f}: 같은 이상 입력에서 경보가 생성되지 않음{why}"))
        for f, want in (ex.get("receiver") or {}).items():
            got = recvA.get(f)
            if got is not None and got != want:
                viol.append(("수신처 변경", f"{f}: 기대 수신처 {want} → 실제 {got}"))
        sep = ex.get("separate_by")
        if sep:
            site_of = {keyof(x["labels"], keys): x["labels"].get(sep) for x in ab}
            for g, members in gA.items():
                vals = {site_of.get(m) for m in members if m in site_of}
                if len(vals) > 1:
                    viol.append(("묶음 병합", f"서로 다른 {sep}({', '.join(sorted(map(str, vals)))})의 경보가 한 알림 묶음으로 합쳐짐: {g}"))
        dup = [k for k, x, y in apairs if len(y) > 1 or len(x) > 1]
        results.append({"name": name, "query": rule["query"], "keys": keys, "first": first, "sel_rows": sel_rows,
                        "prom_pairs": ppairs, "prom_unlinked": (pnb, pna), "am_pairs": apairs, "am_unlinked": (anb, ana),
                        "groups": (gB, gA), "recv": (recvB, recvA), "delivered": (delB, delA), "viol": viol,
                        "outcome": outcome(apairs, anb, ana), "am_diff": am_diff, "dup": dup})
    def clean(t):  # 시나리오 설명용 주석은 비교에서 제외
        return [re.sub(r"\s+# 변경:.*$", "", l) for l in t.splitlines()
                if not l.startswith("#") and not l.strip().startswith("# 변경")]
    cdiff = "\n".join(difflib.unified_diff(clean(B["prometheus_yml"]), clean(A["prometheus_yml"]),
                                           "before/prometheus.yml", "after/prometheus.yml", lineterm="", n=2))
    Path(out).write_text(render(title, B, A, results, cdiff), encoding="utf-8")
    print(text_report(bn, an, B, A, results, cdiff))
    print(f"report written: {out}")


# ---------------------------------------------------------------- text
def text_report(bn, an, B, A, results, cdiff):
    L = [f"alertlens diff {bn} -> {an}", f"  before {B['taken_at']}   after {A['taken_at']}", "", "config diff (prometheus.yml):"]
    for l in cdiff.splitlines()[2:]:
        if l[:1] in "+-":
            L.append("  " + l)
    L.append("")
    ch = 0
    for r in sorted(results, key=lambda r: (not (r["first"] or r["viol"]), r["name"])):
        if not (r["first"] or r["viol"]):
            L.append(f"[{r['name']}] no change ({r['outcome']})")
            continue
        ch += 1
        L.append(f"[{r['name']}] link=alertname+{','.join(r['keys'])}  targets: {r['outcome']}")
        L.append(f"  first observed stage : {r['first'] or '-'}")
        for sr in r["sel_rows"]:
            if sr["changed"]:
                L.append(f"  series  {sr['selector']}  {sr['before']} -> {sr['after']}")
                for k in sorted(set(sr["dist_before"]) | set(sr["dist_after"])):
                    vb, va = sr["dist_before"].get(k), sr["dist_after"].get(k)
                    if vb != va:
                        fm = lambda d: "{" + ", ".join(f"{kk}:{vv}" for kk, vv in d.items()) + "}" if d else "-"
                        L.append(f"          {k}: {fm(vb)} -> {fm(va)}")
        for k, x, y in r["am_pairs"]:
            if x and y:
                ks = sorted(kk for kk in set(x[0]) | set(y[0]) if x[0].get(kk) != y[0].get(kk) and kk != "__recv")
                if ks:
                    L.append(f"  alert   {k}  " + "  ".join(f"{kk}: {x[0].get(kk, '-')} -> {y[0].get(kk, '-')}" for kk in ks))
                if x[0]["__recv"] != y[0]["__recv"]:
                    L.append(f"  route   {k}  {x[0]['__recv']} -> {y[0]['__recv']}")
            elif x and not y:
                L.append(f"  alert   {k}  missing after change")
            elif y and not x:
                L.append(f"  alert   {k}  new after change ({','.join(i['__recv'] for i in y)})")
        gB, gA = r["groups"]
        if gB != gA:
            L.append("  groups  " + " | ".join(f"{g} [{','.join(v)}]" for g, v in sorted(gB.items())))
            L.append("       -> " + " | ".join(f"{g} [{','.join(v)}]" for g, v in sorted(gA.items())))
        for kind, t in r["viol"]:
            L.append(f"  ! {kind}: {t}")
        L.append("")
    nv = sum(len(r["viol"]) for r in results)
    L.append(f"summary: {ch} of {len(results)} rules changed, {nv} defect candidate(s)")
    return "\n".join(L)


# ---------------------------------------------------------------- html
CSS = """
body{font-family:Segoe UI,Arial,'Malgun Gothic',sans-serif;font-size:13px;margin:18px 24px;color:#222;max-width:1200px}
h1{font-size:18px;margin:0 0 4px} h2{font-size:15px;margin:22px 0 6px;border-bottom:1px solid #ccc;padding-bottom:3px}
h3{font-size:13px;margin:12px 0 4px}
table{border-collapse:collapse;width:100%;margin:4px 0 8px} th,td{border:1px solid #ccc;padding:3px 6px;text-align:left;vertical-align:top}
th{background:#f0f0f0;font-weight:600} tr.chg td{background:#fff7e0}
pre{background:#f6f6f6;border:1px solid #ddd;padding:8px;font-size:12px;overflow:auto}
.add{color:#1a7f37}.del{color:#cf222e} .muted{color:#666;font-size:12px}
.pipe{font-family:Consolas,monospace;font-size:12.5px;margin:4px 0} .pipe b{color:#cf222e}
.v{font-weight:600;margin-right:8px} .v.red{color:#cf222e} .v.gray{color:#666} .v.ok{color:#1a7f37}
"""


def e(x):
    return html.escape(str(x))


def lab(d, hl=()):
    return ", ".join((f"<b style='color:#c0392b'>{e(k)}={e(v)}</b>" if k in hl else f"{e(k)}={e(v)}")
                     for k, v in sorted(d.items()) if not k.startswith("__"))


def render(title, B, A, results, cdiff):
    nviol = sum(len(r["viol"]) for r in results)
    changed = [r for r in results if r["first"]]
    h = [f"<!DOCTYPE html><html lang='ko'><head><meta charset='utf-8'><title>{e(title)}</title><style>{CSS}</style></head><body>",
         f"<h1>AlertLens report: {e(title)}</h1><div class='muted'>before {e(B['name'])} ({e(B['taken_at'])}) · after {e(A['name'])} ({e(A['taken_at'])}) · expectations: expectations.yml</div>",
         f"<p>changed rules: {len(changed)} / {len(results)} · defect candidates: {nviol} · first observed stage: {e(', '.join(sorted({r['first'] for r in changed})) or '-')}</p>"]
    lines = []
    for l in cdiff.splitlines():
        cls = "add" if l.startswith("+") and not l.startswith("+++") else "del" if l.startswith("-") and not l.startswith("---") else ""
        lines.append(f"<span class='{cls}'>{e(l)}</span>")
    h.append(f"<h2>config diff</h2><pre>{chr(10).join(lines) or '(no diff)'}</pre>")
    results = sorted(results, key=lambda r: (not (r["first"] or r["viol"]), r["name"]))
    quiet = [r for r in results if not (r["first"] or r["viol"])]
    for r in results:
        if r in quiet:
            continue
        idx = STAGES.index(r["first"]) if r["first"] else None
        pipe = []
        for i, s in enumerate(STAGES):
            pipe.append(f"<b>[{s}]</b>" if idx == i else s)
        badge = "".join(f"<span class='v {'gray' if k == '판단 보류' else 'red'}'>{e(k)}</span>" for k, _ in r["viol"]) or \
                ("<span class='v ok'>기대 조건 충족</span>" if True else "")
        h.append(f"<div><h2>{e(r['name'])} <span class='muted'>· 연결 키: alertname + {e(', '.join(r['keys']))} · 대상 변화 {e(r['outcome'])}</span></h2>")
        h.append(f"<div class='muted'>규칙: <code>{e(r['query'])}</code></div>")
        h.append("<div class='pipe'>stage: " + " → ".join(pipe) + "</div>")
        h.append("<div class='muted'>[ ] = 차이가 처음 관측된 단계 (원인 확정 아님)</div>")
        h.append(f"<h3>판정</h3>{badge}")
        if r["viol"]:
            h.append("<ul>" + "".join(f"<li>{e(t)}</li>" for _, t in r["viol"]) + "</ul>")
        h.append("<h3>① 원본 시계열 (규칙 선택자별, 참조 라벨 분포)</h3><table><tr><th>선택자</th><th>전 개수</th><th>후 개수</th><th>변경 전 분포</th><th>변경 후 분포</th></tr>")
        for s in r["sel_rows"]:
            h.append(f"<tr class='{'chg' if s['changed'] else ''}'><td><code>{e(s['selector'])}</code></td><td>{s['before']}</td><td>{s['after']}</td>"
                     f"<td>{e(json.dumps(s['dist_before'], ensure_ascii=False))}</td><td>{e(json.dumps(s['dist_after'], ensure_ascii=False))}</td></tr>")
        h.append("</table><h3>② Prometheus 경보 → ③ Alertmanager 수신 경보 (연결 결과)</h3>"
                 "<table><tr><th>대상</th><th>변경 전 라벨 / 수신처</th><th>변경 후 라벨 / 수신처</th></tr>")
        for k, x, y in r["am_pairs"]:
            bx = "<br/>".join(f"{lab(i)} <br/>→ <b>{e(i['__recv'])}</b>" for i in x) or "<i>없음</i>"
            hl = set()
            if x and y:
                hl = {kk for kk in set(x[0]) | set(y[0]) if x[0].get(kk) != y[0].get(kk)}
            by = "<br/>".join(f"{lab(i, hl)} <br/>→ <b>{e(i['__recv'])}</b>" for i in y) or "<i>없음</i>"
            h.append(f"<tr class='{'chg' if hl or not x or not y or len(y) != len(x) else ''}'><td>{e(k)}</td><td>{bx}</td><td>{by}</td></tr>")
        nb, na = r["am_unlinked"]
        for i in na:
            h.append(f"<tr class='chg'><td>식별 불가</td><td></td><td>{lab(i)} → <b>{e(i['__recv'])}</b></td></tr>")
        h.append("</table><h3>④ 묶기 (설정의 group_by로 예측) · ⑤ 보내기 (기록기 실제 수신)</h3><table><tr><th>구분</th><th>변경 전</th><th>변경 후</th></tr>")
        gB, gA = r["groups"]
        fmt = lambda g: "<br/>".join(f"{e(k)} : {e(', '.join(v))}" for k, v in sorted(g.items())) or "<i>없음</i>"
        h.append(f"<tr class='{'chg' if gB != gA else ''}'><td>예측 묶음 (수신처 | 묶음 기준)</td><td>{fmt(gB)}</td><td>{fmt(gA)}</td></tr>")
        dB, dA = r["delivered"]
        fd = lambda ds: "<br/>".join(f"{e(d['receiver'])} | {e(','.join(f'{k}={v}' for k, v in sorted(d['groupLabels'].items())))} : 경보 {len(d['alerts'])}건 ({e(d['received_at'])})" for d in ds) or "<i>없음</i>"
        h.append(f"<tr><td>실제 수신 기록 (최근 100초)</td><td>{fd(dB)}</td><td>{fd(dA)}</td></tr></table></div>")
    if quiet:
        h.append("<div><h2>변화가 관측되지 않은 경보 규칙</h2><table><tr><th>규칙</th><th>대상 변화</th><th>판정</th></tr>" +
                 "".join(f"<tr><td>{e(r['name'])}</td><td>{e(r['outcome'])}</td><td><span class='v ok'>기대 조건 충족</span></td></tr>" for r in quiet) +
                 "</table></div>")
    h.append("<p class='muted'>alertlens 0.1 · deterministic diff only (LLM intent inference not included)</p></body></html>")
    return "\n".join(h)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sp = ap.add_subparsers(dest="cmd", required=True)
    s1 = sp.add_parser("snapshot"); s1.add_argument("name")
    s2 = sp.add_parser("diff"); s2.add_argument("before"); s2.add_argument("after")
    s2.add_argument("--title", default="변경 전후 비교"); s2.add_argument("--out", default="report.html")
    s2.add_argument("--expect", default=str(HERE / "expectations.yml"))
    a = ap.parse_args()
    if a.cmd == "snapshot":
        snapshot(a.name)
    else:
        diff(a.before, a.after, a.title, a.out, a.expect)
