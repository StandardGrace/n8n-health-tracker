"""Builds workflows/weight-log-entry.json: a one-box form for weight in pounds."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "weight-log-entry"
C = "$('Check weight').first().json"
S = STEP
nodes = [
    form_trigger("Weight form", "Weight", "Enter your weight in pounds. The time is taken from when you submit.",
                 [{"fieldLabel": "Weight (lb)", "fieldType": "number", "requiredField": True, "placeholder": "e.g. 212.4"}],
                 "3a933c4b-62ba-4bda-af5a-acc5d87d36c2"),
    code("Check weight", js(F, "check_weight.js"), S),
    if_true("Sensible number?", "={{ $json.valid }}", 2 * S),
    pg_table("Save weight", "weight_readings", "insert", {"weight_lb": "={{ $json.weight_lb }}"},
             [column("weight_lb", "number", True)], 3 * S, -80),
    form_page("Show saved", "Saved",
              f"={{{{ {C}.weight_lb }}}} lb ({{{{ {C}.kg }}}} kg), recorded {{{{ {C}.when }}}}.",
              "acaf9c94-db0b-4c7e-b7a3-6fb17fb08569", 4 * S, -80),
    form_page("Show not saved", "Not saved",
              "={{ '\"' + $json.entered + '\" doesn\\'t look like a weight in pounds (expected 50 to 600). Open the form again to retry.' }}",
              "b899ae1e-64f7-4ff6-9a6a-5f5015e549a3", 3 * S, 100),
]
conn = chain("Weight form", "Check weight", "Sensible number?")
conn["Sensible number?"] = branch("Save weight", "Show not saved")
conn.update(chain("Save weight", "Show saved"))
save("Weight - log entry", "weight-log-entry.json", nodes, conn)
