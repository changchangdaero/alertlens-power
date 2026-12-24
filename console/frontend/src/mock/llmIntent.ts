/**
 * ⚠ 모의 데이터 (DEMO)
 *
 * alertlens.py 0.1 보고서에는 LLM 의도 판정이 포함되어 있지 않다("deterministic diff only").
 * 이 모듈은 '변경 설명 + 기대 조건 → 보조 판정' 화면 구성을 보여 주기 위한 예시이며,
 * 실제 LLM 호출 결과나 실험 측정값이 아니다. 화면은 이 데이터를 항상 DEMO 배지와 함께 표시한다.
 *
 * 실제 판정을 연결하려면 같은 구조(IntentResult)를 내는 백엔드 엔드포인트로 교체하면 된다.
 */

export type IntentVerdict = "consistent" | "inconsistent" | "unknown";

export interface Evidence {
  source: "change_description" | "config_diff" | "expectations" | "rule";
  location: string;      // 근거 위치 (예: "변경 설명 2행", "prometheus.yml +29~+33")
  quote: string;         // 입력에 실제로 있는 문구 (근거 검증 대상)
}

export interface IntentItem {
  id: string;                 // 판정 항목 ID (보고서 내 고유)
  observed: string;           // 결정적 비교로 관측된 변화 (보고서에서 옮겨 적음)
  verdict: IntentVerdict;
  rationale: string;
  expected?: string;          // 추론한 기대 조건
  evidence: Evidence[];
  votes: { consistent: number; inconsistent: number; unknown: number }; // 5회 질의 집계
}

export interface IntentResult {
  source: "mock";
  model: string;
  change_description: string;  // 커밋 메시지 / 변경 요청 설명 (모의)
  items: IntentItem[];
}

export const VERDICT_TEXT: Record<IntentVerdict, string> = {
  consistent: "설명과 맞음",
  inconsistent: "설명과 어긋남",
  unknown: "판단 불가",
};

export const MOCK_INTENT: Record<string, IntentResult> = {
  s1: {
    source: "mock",
    model: "— (미연결 · 예시)",
    change_description: "분전반 수집 라벨 정비: site 라벨을 location 으로 통일\n경보 동작 변경 없음",
    items: [
      {
        id: "C1",
        observed: "PanelOverload 선택자 panel_current_amperes{site=\"A\"} 매칭 시계열 3 → 0, PNL-A1/L1 경보 소멸",
        verdict: "inconsistent",
        rationale: "변경 설명은 경보 동작 유지를 명시했으나, 규칙 선택자가 제거된 site 라벨에 의존하여 경보가 생성되지 않았다.",
        expected: "PanelOverload 경보는 site=A 분전반 과부하 시 계속 발생 · 수신처 electrical-A 유지",
        evidence: [
          { source: "change_description", location: "변경 설명 2행", quote: "경보 동작 변경 없음" },
          { source: "config_diff", location: "prometheus.yml +29~+33", quote: "metric_relabel_configs: source_labels [site] → target_label location, labeldrop site" },
          { source: "rule", location: "PanelOverload expr", quote: "panel_current_amperes{site=\"A\"}" },
        ],
        votes: { consistent: 0, inconsistent: 5, unknown: 0 },
      },
    ],
  },
  s2: {
    source: "mock",
    model: "— (미연결 · 예시)",
    change_description: "UPS 수집 job 의 honor_labels 를 기본값(false)으로 정리\n담당 조직(team) 유지",
    items: [
      {
        id: "C1",
        observed: "ups 수집 job honor_labels: true → false",
        verdict: "consistent",
        rationale: "설정 차이가 변경 설명의 'honor_labels 기본값 정리'와 일치한다.",
        evidence: [
          { source: "change_description", location: "변경 설명 1행", quote: "honor_labels 를 기본값(false)으로 정리" },
          { source: "config_diff", location: "prometheus.yml -honor_labels: true / +honor_labels: false", quote: "honor_labels: false" },
        ],
        votes: { consistent: 5, inconsistent: 0, unknown: 0 },
      },
      {
        id: "C2",
        observed: "UPS-A1 team: electrical-A → central-IT (exported_team=electrical-A 생성), 수신처 electrical-A → central-IT",
        verdict: "inconsistent",
        rationale: "변경 설명은 담당 조직 유지를 밝혔으나 수집 대상 라벨 team=central-IT 가 우선 적용되어 수신처가 바뀌었다.",
        expected: "UpsBatteryLow(UPS-A1) 수신처 electrical-A 유지",
        evidence: [
          { source: "change_description", location: "변경 설명 2행", quote: "담당 조직(team) 유지" },
          { source: "config_diff", location: "prometheus.yml ups job static_configs.labels", quote: "team: central-IT" },
        ],
        votes: { consistent: 0, inconsistent: 4, unknown: 1 },
      },
    ],
  },
  s3: {
    source: "mock",
    model: "— (미연결 · 예시)",
    change_description: "알림 라벨 정리: 전송 직전 site 라벨 제거 (설비 ID 로 식별 가능)",
    items: [
      {
        id: "C1",
        observed: "PduOverCurrent 경보 site 라벨 삭제 → facility 수신처에서 site A·B 경보가 한 묶음(alertname=PduOverCurrent,site=)으로 병합",
        verdict: "unknown",
        rationale: "site 제거는 설명에 명시되어 있으나, 사업장별 알림 분리 유지 여부는 설명·기대 조건 어디에도 근거가 없다.",
        evidence: [
          { source: "change_description", location: "변경 설명 1행", quote: "전송 직전 site 라벨 제거" },
        ],
        votes: { consistent: 2, inconsistent: 1, unknown: 2 },
      },
    ],
  },
  s4: {
    source: "mock",
    model: "— (미연결 · 예시)",
    change_description: "PDU multi-target 수집 설정 정리 (relabel 규칙 단순화)",
    items: [
      {
        id: "C1",
        observed: "pdu 수집 instance: pdu-a1/pdu-a2/pdu-b1 → power-sim:8900, 시계열 3 → 2 (설비 식별 손실)",
        verdict: "inconsistent",
        rationale: "변경 설명은 설정 단순화만 언급하나, 경보 연결 키(instance)가 수집기 주소로 바뀌어 설비 단위 경보 식별이 불가능해졌다.",
        expected: "PduOverCurrent 경보는 설비(instance)별로 구분",
        evidence: [
          { source: "config_diff", location: "prometheus.yml -source_labels [__param_target] → target_label instance", quote: "target_label: instance (삭제)" },
          { source: "rule", location: "연결 키", quote: "alertname + instance" },
        ],
        votes: { consistent: 0, inconsistent: 3, unknown: 2 },
      },
    ],
  },
};
