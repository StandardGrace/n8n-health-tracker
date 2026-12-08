"""Builds workflows/food-fix-entry.json: the form behind each Discord message's fix link."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "food-fix-entry"
values = {"id": "={{ $json.id }}", "user_note": "={{ $json.text }}", "description_source": "user", "status": "pending"}
schema = [column("id", "number"), column("user_note", "string"), column("description_source", "string"),
          column("status", "string")]
S = STEP
nodes = [
    form_trigger("Fix form", "Fix a food entry",
                 "Describe what it actually was. Your description replaces the entry's note, and the estimate is redone from the saved photo.",
                 [{"fieldLabel": "Entry", "fieldType": "number", "requiredField": True},
                  {"fieldLabel": "What it actually was", "fieldType": "textarea", "requiredField": True,
                   "placeholder": "e.g. shepherd's pie with ketchup"}],
                 "25a52d7b-2d79-4d5e-89f5-46ecd7da7af6", path="food-fix"),
    code("Read fix", js(F, "read_fix.js"), S),
    pg_table("Update entry", "food_log", "update", values, schema, 2 * S, matching=["id"]),
    run_workflow("Re-analyse entry", "Food - analyse entry", 3 * S),
]
save("Food - fix entry", "food-fix-entry.json", nodes, chain(*[n["name"] for n in nodes]))
