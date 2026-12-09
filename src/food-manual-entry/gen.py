"""Builds workflows/food-manual-entry.json: the "oops" form for food with no photo."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "food-manual-entry"
TIMES = [f"{h:02d}:{m:02d}" for h in range(24) for m in (0, 30)]  # 24-hour clock, half-hour steps
insert_values = {
    "eaten_at": "={{ $json.eatenAt }}",
    "time_source": "manual",
    "user_note": "={{ $json.note }}",
    "status": "pending",
}
insert_schema = [column("eaten_at", "dateTime", True), column("time_source", "string", True),
                 column("user_note", "string"), column("status", "string")]
S = STEP
nodes = [
    form_trigger("Manual entry form", "Food log - manual entry",
                 "For when there's no photo. Say what you had and when; the estimate is made from your description and your defaults.",
                 [{"fieldLabel": "What you had", "fieldType": "textarea", "requiredField": True,
                   "placeholder": "e.g. 1 slice white toast with butter"},
                  {"fieldLabel": "Date", "fieldType": "date", "requiredField": True},
                  {"fieldLabel": "Time", "fieldType": "dropdown", "requiredField": True,
                   "fieldOptions": {"values": [{"option": t} for t in TIMES]}}],
                 "5d0c7a3e-9b4f-4c61-a2e8-3f7b1d9c6e42", path="food-manual"),
    code("Prepare manual entry", js(F, "prepare_manual_entry.js"), S),
    if_true("Valid?", "={{ $json.ok }}", 2 * S),
    pg_table("Insert pending row", "food_log", "insert", insert_values, insert_schema, 3 * S, -80),
    run_workflow("Analyse entry", "Food - analyse entry", 4 * S, -80),
    discord("Tell Discord: not saved", "Food Log",
            "'⚠️ Manual entry not saved: ' + $json.problemText + '. Please submit it again.'", 3 * S, 160),
]
conn = chain("Manual entry form", "Prepare manual entry", "Valid?")
conn["Valid?"] = branch("Insert pending row", "Tell Discord: not saved")
conn.update(chain("Insert pending row", "Analyse entry"))
save("Food - manual entry", "food-manual-entry.json", nodes, conn,
     {"executionOrder": "v1", "binaryMode": "separate"})
