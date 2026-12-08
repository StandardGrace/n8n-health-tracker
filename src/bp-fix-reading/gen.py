"""Builds workflows/bp-fix-reading.json: the form behind each BP message's fix link."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "bp-fix-reading"
fields = [("id", "number"), ("systolic", "number"), ("diastolic", "number"), ("pulse", "number"),
          ("status", "string"), ("notes", "string")]
S = STEP
nodes = [
    form_trigger("Fix form", "Fix a blood pressure reading",
                 "Check the numbers against the photo in Discord and correct any that are wrong.",
                 [{"fieldLabel": "Reading", "fieldType": "number", "requiredField": True},
                  {"fieldLabel": "Systolic", "fieldType": "number", "requiredField": True, "placeholder": "top number"},
                  {"fieldLabel": "Diastolic", "fieldType": "number", "requiredField": True, "placeholder": "middle number"},
                  {"fieldLabel": "Pulse", "fieldType": "number", "requiredField": True, "placeholder": "bottom number"}],
                 "b27a926c-7a66-4415-b5fd-b8f010941ba6", path="bp-fix"),
    code("Read fix", js(F, "read_fix.js"), S),
    pg_query("Load reading", "SELECT * FROM bp_readings WHERE id = $1;", 2 * S,
             replacement="={{ $json.id }}", alwaysOutputData=True),
    code("Apply fix", js(F, "apply_fix.js"), 3 * S),
    pg_table("Update reading", "bp_readings", "update", {n: "={{ $json." + n + " }}" for n, _ in fields},
             [column(n, t) for n, t in fields], 4 * S, matching=["id"]),
    discord("Send to Discord", "BP Log", "$('Apply fix').first().json.discordText", 5 * S),
]
save("BP - fix reading", "bp-fix-reading.json", nodes, chain(*[n["name"] for n in nodes]))
