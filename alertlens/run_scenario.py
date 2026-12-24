"""시나리오 하나를 처음부터 끝까지 실행한다.  python run_scenario.py s2
기준 설정 적용 → 안정화 대기 → 변경 전 스냅샷 → 변경 적용 → 안정화 대기 → 변경 후 스냅샷 → 보고서 → 기준 설정 복구"""
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).parent
WAIT = 300  # for 30s + group_wait 10s + 평가 주기 2회 + 반복 전송 주기, 그리고 변경 전 경보 사본의 만료(약 4분)를 넘는 시간
TITLES = {"s1": "S1 분전반 수집 라벨 정비 (site → location)", "s2": "S2 UPS 수집의 honor_labels 전환",
          "s3": "S3 전송 직전 site 라벨 삭제", "s4": "S4 PDU multi-target 수집의 instance 대입 누락"}


def run(*a):
    subprocess.run([sys.executable, *a], check=True, cwd=HERE)


s = sys.argv[1]
run("../apply.py", "base")
time.sleep(WAIT)
run("alertlens.py", "snapshot", f"{s}_before")
run("../apply.py", s)
time.sleep(WAIT)
run("alertlens.py", "snapshot", f"{s}_after")
(HERE / "reports").mkdir(exist_ok=True)
run("alertlens.py", "diff", f"{s}_before", f"{s}_after", "--title", TITLES[s], "--out", f"reports/{s}.html")
run("../apply.py", "base")
print("done", s, time.strftime("%H:%M:%S"))
