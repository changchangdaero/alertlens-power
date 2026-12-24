"""설정 변경을 적용한다.  python apply.py base|s1|s2|s3|s4
prometheus/scenarios/<이름>.yml 을 prometheus/prometheus.yml 로 덮어쓰고 Prometheus를 다시 읽게 한 뒤,
Grafana에 변경 시점 표시(annotation)를 남긴다."""
import json
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
name = sys.argv[1]
src = HERE / "prometheus" / "scenarios" / f"{name}.yml"
text = src.read_text(encoding="utf-8")
(HERE / "prometheus" / "prometheus.yml").write_text(text, encoding="utf-8")
desc = text.splitlines()[0].lstrip("# ").strip()

urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:19090/-/reload", method="POST"), timeout=10)
tag = "config-restore" if name == "base" else "config-change"
body = json.dumps({"tags": [tag], "text": f"설정 변경: {desc}"}).encode()
req = urllib.request.Request("http://127.0.0.1:13000/api/annotations", data=body, method="POST",
                             headers={"Content-Type": "application/json"})
try:
    urllib.request.urlopen(req, timeout=10)
except Exception as e:
    print("annotation 실패:", e)
print("적용:", desc)
