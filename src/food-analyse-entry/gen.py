"""Builds workflows/food-analyse-entry.json: asks the vision model about one entry and saves the result."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from n8n import *

F = "food-analyse-entry"
fields = [("id", "number"), ("description_source", "string"), ("food_name", "string"),
          ("entry_type", "string"), ("items", "string"),
          ("calories_kcal", "number"), ("carbs_g", "number"), ("fibre_g", "number"),
          ("sugars_g", "number"), ("protein_g", "number"), ("fat_g", "number"),
          ("sat_fat_g", "number"), ("cholesterol_mg", "number"), ("sodium_mg", "number"),
          ("status", "string"), ("check_reason", "string"), ("model", "string")]
values = {n: "={{ $json." + ("items_json" if n == "items" else n) + " }}" for n, _ in fields}
S = STEP
nodes = [
    called_by_workflow(),
    pg_query("Load entry", "SELECT * FROM food_log WHERE id = $1;", S, replacement="={{ $json.id }}"),
    code("Locate photo", js(F, "locate_photo.js"), 2 * S),
    read_file("Read photo", "={{ $json.photoContainerPath }}", 3 * S),
    code("Encode image", js(F, "encode_image.js"), 4 * S),
    read_file("Read defaults", "/home/node/.n8n-files/food-log/defaults.txt", 5 * S),
    code("Build Ollama request", js(F, "build_request.js"), 6 * S),
    ollama("Ask Ollama", 7 * S),
    code("Parse & check", js(F, "parse_and_check.js"), 8 * S),
    pg_table("Save results", "food_log", "update", values, [column(n, t) for n, t in fields], 9 * S, matching=["id"]),
    discord("Send to Discord", "Food Log", "$('Parse & check').first().json.discordText", 10 * S),
]
save("Food - analyse entry", "food-analyse-entry.json", nodes,
     chain(*[n["name"] for n in nodes]),
     {"executionOrder": "v1", "binaryMode": "separate", "callerPolicy": "workflowsFromSameOwner"})
