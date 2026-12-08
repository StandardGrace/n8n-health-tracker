"""Builds workflows/food-photo-to-log.json: the food photo upload form."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "food-photo-to-log"
DUP_SQL = ("SELECT id FROM food_log\n"
           "WHERE photo_hash = $1\n"
           "   OR ($2 = 'photo' AND time_source = 'photo' AND eaten_at = $3::timestamptz)\n"
           "ORDER BY id\nLIMIT 1;")
P = "$('Prepare entry').first().json"
insert_values = {
    "eaten_at": f"={{{{ {P}.eatenAt }}}}",
    "time_source": f"={{{{ {P}.timeSource }}}}",
    "photo_path": f"={{{{ {P}.photoDisplayPath }}}}",
    "photo_hash": f"={{{{ {P}.photoHash }}}}",
    "user_note": f"={{{{ {P}.note || null }}}}",
    "latitude": f"={{{{ {P}.latitude }}}}",
    "longitude": f"={{{{ {P}.longitude }}}}",
    "status": "pending",
}
insert_schema = [column("eaten_at", "dateTime", True), column("time_source", "string", True),
                 column("photo_path", "string"), column("photo_hash", "string"), column("user_note", "string"),
                 column("latitude", "number"), column("longitude", "number"), column("status", "string")]
S = STEP
nodes = [
    form_trigger("Food photo form", "Food log",
                 "One photo per entry: a meal, a snack or a drink. Add a note only if you want to; anything you write outranks the AI's guess.",
                 [{"fieldLabel": "Photo", "fieldType": "file", "multipleFiles": False,
                   "acceptFileTypes": ".jpg,.jpeg,.png", "requiredField": True},
                  {"fieldLabel": "Notes", "fieldType": "textarea", "requiredField": False,
                   "placeholder": "Optional, e.g. tea, black / the special dressing"}],
                 "6e09537a-ed27-4843-a80f-83b785ca125e"),
    code("Prepare entry", js(F, "prepare_entry.js"), S),
    pg_query("Find duplicate", DUP_SQL, 2 * S,
             replacement="={{ $json.photoHash }},{{ $json.timeSource }},{{ $json.eatenAt }}", alwaysOutputData=True),
    if_true("Duplicate?", "={{ !!$json.id }}", 3 * S),
    discord("Tell Discord: duplicate", "Food Log",
            "'⚠️ That photo looks like a duplicate of entry #' + $json.id + ', so it was not added again.'", 4 * S, -160),
    code("Restore photo", js(F, "restore_photo.js"), 4 * S, 80),
    resize("Resize photo", "photo", "jpeg", 85, 5 * S, 80),
    write_file("Save photo", "={{ $json.photoContainerPath }}", "photo", 6 * S, 80),
    pg_table("Insert pending row", "food_log", "insert", insert_values, insert_schema, 7 * S, 80),
    run_workflow("Analyse entry", "Food - analyse entry", 8 * S, 80),
]
conn = chain("Food photo form", "Prepare entry", "Find duplicate", "Duplicate?")
conn["Duplicate?"] = branch("Tell Discord: duplicate", "Restore photo")
conn.update(chain("Restore photo", "Resize photo", "Save photo", "Insert pending row", "Analyse entry"))
save("Food - photo to log", "food-photo-to-log.json", nodes, conn,
     {"executionOrder": "v1", "binaryMode": "separate"})
