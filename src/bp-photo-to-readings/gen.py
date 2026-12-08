"""Builds workflows/bp-photo-to-readings.json: the blood pressure photo upload form."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "bp-photo-to-readings"
U = "$('Sort uploads').item.json"
values = {
    "taken_at": f"={{{{ {U}.takenAt }}}}",
    "time_source": f"={{{{ {U}.timeSource }}}}",
    "status": "pending",
    "notes": f"={{{{ {U}.timeNote || null }}}}",
    "photo_path": f"={{{{ {U}.photoDisplayPath }}}}",
    "photo_hash": f"={{{{ {U}.photoHash }}}}",
    "original_name": f"={{{{ {U}.originalName || null }}}}",
}
schema = [column("taken_at", "dateTime", True), column("time_source", "string", True),
          column("status", "string", True), column("notes", "string"), column("photo_path", "string"),
          column("photo_hash", "string"), column("original_name", "string")]
S = STEP
nodes = [
    form_trigger("BP photo form", "Blood Pressure Reading",
                 "Pick one or more photos (one per reading). You're done once they upload; the readings arrive in Discord, each with a link to fix it.",
                 [{"fieldLabel": "Photos", "fieldType": "file", "acceptFileTypes": ".jpg,.jpeg,.png", "requiredField": True}],
                 "370cbdcb-8c40-481f-8167-922a7d86403a"),
    code("Normalize upload", js(F, "normalize_upload.js"), S),
    pg_query("Load existing readings", "SELECT id, taken_at, time_source, photo_hash FROM bp_readings;", 2 * S,
             executeOnce=True, alwaysOutputData=True),
    code("Sort uploads", js(F, "sort_uploads.js"), 3 * S),
    if_true("Duplicate?", "={{ !!$json.duplicateOf }}", 4 * S),
    discord("Tell Discord: duplicate", "BP Log",
            "'⚠️ A photo (' + ($json.originalName || 'unnamed') + ') looks like a duplicate of ' + $json.duplicateOf + ', so it was not added again.'",
            5 * S, -160),
    # JPEG on purpose: Ollama can't open WebP, and the model reads this saved copy.
    resize("Compress photo", "photo", "jpeg", 90, 5 * S, 80),
    write_file("Save photo", f"={{{{ {U}.photoContainerPath }}}}", "photo", 6 * S, 80),
    pg_table("Insert pending reading", "bp_readings", "insert", values, schema, 7 * S, 80),
    run_workflow("Analyse reading", "BP - analyse reading", 8 * S, 80, each=True),
]
conn = chain("BP photo form", "Normalize upload", "Load existing readings", "Sort uploads", "Duplicate?")
conn["Duplicate?"] = branch("Tell Discord: duplicate", "Compress photo")
conn.update(chain("Compress photo", "Save photo", "Insert pending reading", "Analyse reading"))
save("BP - photo to Readings", "bp-photo-to-readings.json", nodes, conn,
     {"executionOrder": "v1", "binaryMode": "separate"})
