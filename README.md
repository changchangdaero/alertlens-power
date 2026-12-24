# AlertLens

감시 설정이 바뀐 뒤에도 경보가 담당 팀에 제대로 가는지 점검하는 프로그램입니다.

서버나 장비에 문제가 생기면 Prometheus 같은 감시 도구가 담당 팀에 경보를 보냅니다. 그런데 설정을 바꾼 뒤 경보가 울리지 않거나 다른 팀으로 가는 경우가 있습니다. 오류가 나지 않아 알아채기도 어렵습니다. AlertLens는 설정을 바꾸기 전과 후의 경보를 비교해, 무엇이 어디서부터 달라졌는지 알려 줍니다.

데이터센터의 전력 장비 감시를 예로 들어 만들었습니다. 장비는 실물이 아니라 값을 흉내 내는 프로그램입니다.

## 구성

```
모의 장비  →  Prometheus  →  Alertmanager  →  수신 기록기
(값 생성)     (수집, 판단)    (받을 팀 결정)     (받은 팀 기록)
```

AlertLens는 각 단계의 상태를 저장해 두고 변경 전과 후를 비교합니다. 경보는 실제 메신저로 보내지 않고 기록기에만 남깁니다.

모의 장비는 7대입니다.

| 장비 | 하는 일 | 대수 | 경보 조건 |
|---|---|---|---|
| UPS | 정전에 대비한 배터리 장비 | 2 | 배터리 잔량 20% 미만 |
| 분전반 | 전기를 구역별로 나누는 장비 | 2 | A사업장의 부하율 90% 초과 |
| PDU | 서버마다 전기를 나눠 주는 장비 | 3 | 출력 전류 85% 초과 |

## 실험 결과

장비 상태는 그대로 두고 감시 설정만 한 곳씩 바꿨습니다.

| 이름 | 바꾼 설정 | 경보에 생긴 일 | AlertLens 판정 |
|---|---|---|---|
| s1 | 분전반의 `site` 라벨 이름을 `location`으로 변경 | 규칙은 계속 `site`를 찾아서 경보가 울리지 않음 | 경보 미발생 |
| s2 | UPS 수집의 `honor_labels`를 `false`로 변경 | 전기팀이 받을 경보를 중앙 IT팀이 받음 | 수신처 변경 |
| s3 | 경보를 보내기 직전에 `site` 라벨 삭제 | 두 사업장의 PDU 경보가 하나로 합쳐짐 | 묶음 병합 |
| s4 | PDU 수집에서 장비 이름을 붙이는 규칙 누락 | 어느 장비의 경보인지 알 수 없음 | 판단 보류 |

s2의 실행 결과 일부입니다.

```
config diff (prometheus.yml):
  -    honor_labels: true
  +    honor_labels: false

[UpsBatteryLow] link=alertname+equipment_id  targets: 1→1
  first observed stage : 수집
  route   UPS-A1  electrical-A -> central-IT
  ! 수신처 변경: UPS-A1: 기대 수신처 electrical-A → 실제 central-IT
```

아래는 같은 실험의 Grafana 화면입니다. 빨간 점선에서 설정을 바꾸자 UPS 경보를 받는 팀이 전기팀(맨 아래 노란 막대)에서 중앙 IT팀(빨간 막대)으로 바뀌었습니다.

![설정 변경 전후에 경보를 받은 팀](images/grafana.png)

전체 결과는 [alertlens/reports](alertlens/reports)에 있습니다.

## 웹 대시보드

장비 상태와 경보, 경보를 받은 팀을 한 화면에서 봅니다. 앞의 실험 결과도 변경 전과 후로 나눠 볼 수 있습니다.

![웹 대시보드](images/console.png)

모의 장비의 값을 보여 주는 화면입니다. 화면 중 DEMO라고 표시된 LLM 보조 판정은 예시 데이터이며, 실제로 구현한 기능이 아닙니다.

## 실행 방법

Docker와 Python 3이 필요합니다.

```
pip install -r requirements.txt
docker compose up -d
```

| 화면 | 주소 |
|---|---|
| Grafana | http://127.0.0.1:13000 |
| Prometheus | http://127.0.0.1:19090 |
| Alertmanager | http://127.0.0.1:19093 |
| 수신 기록 | http://127.0.0.1:15001/log |

실험 하나를 처음부터 끝까지 실행합니다. 설정이 반영되기를 기다리는 시간이 있어 약 11분 걸립니다.

```
cd alertlens
python run_scenario.py s2
```

웹 대시보드는 아래처럼 실행하고 http://127.0.0.1:8080 으로 접속합니다.

```
cd console
python server.py
```

저장된 실험 데이터로 비교만 해 볼 수도 있습니다. 이때는 Docker가 필요 없습니다.

```
cd alertlens
python alertlens.py diff s2_before s2_after --title "s2" --out reports/test.html
```

## 폴더

| 경로 | 내용 |
|---|---|
| `alertlens/` | 비교 프로그램, 실험 데이터, 결과 보고서 |
| `alertlens/expectations.yml` | 어떤 경보를 어느 팀이 받아야 하는지 사람이 적어 둔 기준 |
| `console/` | 웹 대시보드 (서버는 Python, 화면은 React와 TypeScript) |
| `services/` | 모의 장비와 수신 기록기 |
| `prometheus/`, `alertmanager/`, `grafana/` | 감시 도구 설정 |
| `prometheus/scenarios/` | 실험별 설정 파일 |
| `apply.py` | 실험 설정을 적용하는 스크립트 |

## 한계

- 모의 장비로만 확인했고, 실제 전력 장비에서는 실험하지 않았습니다.
- 설정을 바꾸는 네 가지 상황만 다룹니다.
- s4처럼 장비를 구분할 수 없게 되면 원인을 확정하지 않고 판단 보류로 표시합니다.
