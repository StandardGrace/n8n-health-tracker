"""Builds workflows/glucose-import-mysugr.json: imports only new readings from a mySugr CSV export."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "glucose-import-mysugr"
S = STEP
nodes = [
    form_trigger("Glucose CSV form", "Glucose readings (mySugr)",
                 "Upload a mySugr CSV export. Any date range is fine: readings already saved are skipped, and only new ones are added. The result arrives in Discord.",
                 [{"fieldLabel": "CSV file", "fieldType": "file", "multipleFiles": False,
                   "acceptFileTypes": ".csv", "requiredField": True}],
                 "7980094e-9303-4267-9273-34e640e85d3e"),
    code("Read CSV", js(F, "read_csv.js"), S),
    pg_query("Load existing readings", "SELECT measured_at FROM glucose_readings;", 2 * S,
             executeOnce=True, alwaysOutputData=True),
    code("Find new readings", js(F, "find_new.js"), 3 * S),
    if_true("Anything new?", "={{ !$json.none }}", 4 * S),
    pg_table("Save new readings", "glucose_readings", "insert",
             {"measured_at": "={{ $json.measured_at }}", "mmol_l": "={{ $json.mmol_l }}"},
             [column("measured_at", "dateTime", True), column("mmol_l", "number", True)], 5 * S, -80,
             options={"skipOnConflict": True}),
    code("Build summary", js(F, "build_summary.js"), 6 * S, executeOnce=True),
    discord("Send to Discord", "Glucose Log", "$json.discordText", 7 * S),
]
conn = chain("Glucose CSV form", "Read CSV", "Load existing readings", "Find new readings", "Anything new?")
conn["Anything new?"] = branch("Save new readings", "Build summary")
conn.update(chain("Save new readings", "Build summary", "Send to Discord"))
save("Glucose - import mySugr CSV", "glucose-import-mysugr.json", nodes, conn,
     {"executionOrder": "v1", "binaryMode": "separate"})
