"""Builds workflows/bp-analyse-reading.json: reads one blood pressure photo and posts it to Discord."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "bp-analyse-reading"
fields = [("id", "number"), ("systolic", "number"), ("diastolic", "number"), ("pulse", "number"),
          ("status", "string"), ("notes", "string"), ("model", "string")]
S = STEP
nodes = [
    called_by_workflow(),
    pg_query("Load reading", "SELECT * FROM bp_readings WHERE id = $1;", S, replacement="={{ $json.id }}"),
    code("Locate photo", js(F, "locate_photo.js"), 2 * S),
    read_file("Read photo", "={{ $json.photoContainerPath }}", 3 * S),
    code("Encode image", js(F, "encode_image.js"), 4 * S),
    code("Build Ollama request", js(F, "build_request.js"), 5 * S),
    ollama("Ask Ollama", 6 * S),
    code("Parse reading", js(F, "parse_reading.js"), 7 * S),
    pg_table("Save results", "bp_readings", "update", {n: "={{ $json." + n + " }}" for n, _ in fields},
             [column(n, t) for n, t in fields], 8 * S, matching=["id"]),
    code("Restore photo", js(F, "restore_photo.js"), 9 * S),
    if_true("Has photo?", "={{ !!($binary && $binary.data) }}", 10 * S),
    discord_with_file("Send to Discord with photo", "BP Log", "$json.discordText", 11 * S, -100),
    discord("Send to Discord (no photo)", "BP Log", "$json.discordText", 11 * S, 100),
]
conn = chain("When called", "Load reading", "Locate photo", "Read photo", "Encode image",
             "Build Ollama request", "Ask Ollama", "Parse reading", "Save results", "Restore photo", "Has photo?")
conn["Has photo?"] = branch("Send to Discord with photo", "Send to Discord (no photo)")
save("BP - analyse reading", "bp-analyse-reading.json", nodes, conn,
     {"executionOrder": "v1", "binaryMode": "separate", "callerPolicy": "workflowsFromSameOwner"})
