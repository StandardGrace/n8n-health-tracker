"""Builds workflows/one-time/bp-migrate-from-sheets.json: copies an old Google Sheet of readings into bp_readings."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "bp-migrate-from-sheets"
cols = [("taken_at", "dateTime"), ("time_source", "string"), ("systolic", "number"), ("diastolic", "number"),
        ("pulse", "number"), ("status", "string"), ("notes", "string"), ("photo_path", "string")]
S = STEP
sheets = {"parameters": {"authentication": "serviceAccount",
                         "documentId": {"__rl": True, "mode": "url", "value": SHEET_URL},
                         "sheetName": {"__rl": True, "mode": "name", "value": "Readings"}, "options": {}},
          "name": "Get Readings sheet", "type": "n8n-nodes-base.googleSheets", "typeVersion": 4.5,
          "position": [3 * S, 0], "executeOnce": True}
insert = pg_table("Insert readings", "bp_readings", "insert", {},
                  [column(n, t, n in ("taken_at", "time_source", "status")) for n, t in cols], 5 * S)
insert["parameters"]["columns"]["mappingMode"] = "autoMapInputData"
nodes = [
    {"parameters": {}, "name": "Run once", "type": "n8n-nodes-base.manualTrigger", "typeVersion": 1, "position": [0, 0]},
    pg_query("Count existing rows", "SELECT count(*)::int AS n FROM bp_readings;", S),
    code("Stop if not empty", js(F, "stop_if_not_empty.js"), 2 * S),
    sheets,
    code("Map rows", js(F, "map_rows.js"), 4 * S),
    insert,
    pg_query("Show result",
             "SELECT count(*)::int AS imported, min(taken_at) AS first_reading, max(taken_at) AS last_reading FROM bp_readings;",
             6 * S, executeOnce=True),
]
save("BP - one-time migration from Sheets", "bp-migrate-from-sheets.json", nodes,
     chain(*[n["name"] for n in nodes]), subfolder="one-time")
