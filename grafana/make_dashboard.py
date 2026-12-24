"""power.json 대시보드를 만든다. python grafana/make_dashboard.py"""
import json
DS = {"type": "prometheus", "uid": "prometheus"}
panels = []
pid = [0]


def add(p, x, y, w, h):
    pid[0] += 1
    p.update({"id": pid[0], "gridPos": {"x": x, "y": y, "w": w, "h": h}, "datasource": DS})
    panels.append(p)


def row(title, y):
    pid[0] += 1
    panels.append({"id": pid[0], "type": "row", "title": title, "collapsed": False, "gridPos": {"x": 0, "y": y, "w": 24, "h": 1}, "panels": []})


def ts(title, expr, legend, unit, thr=None, mx=None, bars=False, desc="", low_bad=False):
    steps = [{"color": "red" if low_bad else "green", "value": None}]
    if thr is not None:
        steps.append({"color": "green" if low_bad else "red", "value": thr})
    custom = {"lineWidth": 2, "fillOpacity": 8, "showPoints": "never",
              "thresholdsStyle": {"mode": "line+area" if thr is not None else "off"}}
    if bars:
        custom.update({"drawStyle": "bars", "fillOpacity": 70, "stacking": {"mode": "normal", "group": "A"}, "lineWidth": 1})
    d = {"type": "timeseries", "title": title, "description": desc,
         "targets": [{"refId": "A", "expr": expr, "legendFormat": legend, "datasource": DS}],
         "fieldConfig": {"defaults": {"unit": unit, "custom": custom,
                                      "thresholds": {"mode": "absolute", "steps": steps}}, "overrides": []},
         "options": {"legend": {"displayMode": "list", "placement": "bottom"}, "tooltip": {"mode": "multi"}}}
    if mx is not None:
        d["fieldConfig"]["defaults"]["max"] = mx
        d["fieldConfig"]["defaults"]["min"] = 0
    return d


def table(title, expr, keep, rename, desc=""):
    return {"type": "table", "title": title, "description": desc,
            "targets": [{"refId": "A", "expr": expr, "instant": True, "format": "table", "datasource": DS}],
            "transformations": [{"id": "organize", "options": {
                "excludeByName": {"Time": True},
                "includeByName": {k: True for k in keep},
                "renameByName": rename}}],
            "fieldConfig": {"defaults": {"custom": {"align": "left"}}, "overrides": []},
            "options": {"showHeader": True, "cellHeight": "sm"}}


row("Equipment", 0)
add(ts("UPS battery charge", "ups_battery_charge_percent", "{{equipment_id}} site={{site}}", "percent", 20, 100,
       desc="", low_bad=True), 0, 1, 8, 8)
add(ts("Panel load ratio (per phase)", "panel_current_amperes / on(equipment_id, phase) group_left panel_rated_current_amperes",
       "{{equipment_id}} {{phase}}", "percentunit", 0.9, 1.1, desc=""), 8, 1, 8, 8)
add(ts("PDU load ratio", "pdu_output_current_amperes / pdu_rated_current_amperes", "{{instance}} site={{site}}",
       "percentunit", 0.85, 1.1, desc=""), 16, 1, 8, 8)

row("Alerts", 9)
add({"type": "stat", "title": "Firing alerts",
     "targets": [{"refId": "A", "expr": 'count by (alertname) (ALERTS{alertstate="firing"})',
                  "legendFormat": "{{alertname}}", "instant": True, "datasource": DS}],
     "fieldConfig": {"defaults": {"noValue": "0", "thresholds": {"mode": "absolute", "steps": [{"color": "orange", "value": None}]}}, "overrides": []},
     "options": {"colorMode": "background", "graphMode": "none", "textMode": "value_and_name", "orientation": "vertical",
                 "reduceOptions": {"calcs": ["lastNotNull"]}}}, 0, 10, 6, 8)
add(table("Firing alerts (labels)", 'ALERTS{alertstate="firing"}',
          ["alertname", "equipment_id", "phase", "instance", "site", "team", "exported_team"],
          {}), 6, 10, 18, 8)

row("Notification delivery", 18)
RECENT = "(changes(recorder_alerts_received_total[100s]) > 0) or (recorder_alerts_received_total unless recorder_alerts_received_total offset 100s)"
pid[0] += 1
panels.append({"id": pid[0], "type": "state-timeline", "title": "Received by (webhook log)", "datasource": DS,
               "description": "",
               "gridPos": {"x": 0, "y": 19, "w": 24, "h": 9},
               "targets": [{"refId": "A", "expr": f"max by (alertname, equipment, receiver) (({RECENT}) * 0 + 1)",
                            "legendFormat": "{{equipment}} {{alertname}} → {{receiver}}", "datasource": DS}],
               "fieldConfig": {"defaults": {"color": {"mode": "fixed", "fixedColor": "#3274d9"}, "custom": {"fillOpacity": 85, "lineWidth": 0},
                                            "mappings": [{"type": "value", "options": {"1": {"text": "received"}}}]},
                               "overrides": [{"matcher": {"id": "byRegexp", "options": f".*→ {n}$"},
                                              "properties": [{"id": "color", "value": {"mode": "fixed", "fixedColor": c}}]}
                                             for n, c in [("electrical-A", "#e0a800"), ("electrical-B", "#8e6bbf"), ("facility", "#3274d9"), ("central-IT", "#d63a2f")]]},
               "options": {"showValue": "never", "rowHeight": 0.8, "mergeValues": True, "legend": {"showLegend": False}, "alignValue": "left"}})
pid[0] += 1
panels.append({"id": pid[0], "type": "state-timeline", "title": "Notification groups (alerts per group)",
               "datasource": DS, "description": "",
               "gridPos": {"x": 0, "y": 28, "w": 24, "h": 9},
               "targets": [{"refId": "A", "expr": "max by (receiver, group) ((recorder_group_alerts > 0) and on(receiver, group) (time() - recorder_group_last_seconds < 90))",
                            "legendFormat": "{{receiver}}  {{group}}", "datasource": DS}],
               "fieldConfig": {"defaults": {"color": {"mode": "fixed", "fixedColor": "#5794f2"}, "custom": {"fillOpacity": 80, "lineWidth": 0},
                                            "mappings": [{"type": "value", "options": {"1": {"text": "1", "color": "#5794f2"},
                                                                                        "2": {"text": "2", "color": "#f2495c"},
                                                                                        "3": {"text": "3", "color": "#f2495c"}}}]},
                               "overrides": []},
               "options": {"showValue": "always", "rowHeight": 0.75, "mergeValues": True, "legend": {"showLegend": False}, "alignValue": "center"}})

dash = {"uid": "power", "title": "Power Equipment Monitoring", "timezone": "browser", "refresh": "10s",
        "time": {"from": "now-15m", "to": "now"}, "schemaVersion": 41, "panels": panels,
        "annotations": {"list": [{"name": "Config changes", "enable": True, "iconColor": "red",
                                  "datasource": {"type": "grafana", "uid": "-- Grafana --"},
                                  "target": {"type": "tags", "tags": ["config-change"], "limit": 100, "matchAny": True}}]}}
json.dump(dash, open("grafana/dashboards/power.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("ok", len(panels))
