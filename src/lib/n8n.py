"""Small helpers for building n8n workflow files from the .js sources.

Each workflow folder has a gen.py that imports this module, describes the
workflow's nodes, and writes the ready-to-import file into ../../workflows/.
"""
import json
import os

# ---- Placeholders: replace these in the generated files (see the README) ----
DISCORD_WEBHOOK = "https://discord.com/api/webhooks/YOUR_WEBHOOK_ID/YOUR_WEBHOOK_TOKEN"
SHEET_URL = "https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit"
# -------------------------------------------------------------------------------

STEP = 224
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))


def js(folder, filename):
    """Reads one Code node's script from src/<folder>/<filename>."""
    with open(os.path.join(REPO, "src", folder, filename), encoding="utf-8") as f:
        return f.read()


def code(name, script, x, y=0, **extra):
    node = {"parameters": {"jsCode": script}, "name": name, "type": "n8n-nodes-base.code",
            "typeVersion": 2, "position": [x, y]}
    node.update(extra)
    return node


def column(name, typ, required=False):
    return {"id": name, "displayName": name, "required": required, "defaultMatch": name == "id",
            "display": True, "type": typ, "canBeUsedToMatch": True}


def pg_table(name, table, operation, values, schema, x, y=0, matching=None, options=None, **extra):
    """A Postgres insert/update node. Pick your own Postgres credential after importing."""
    params = {
        "schema": {"__rl": True, "mode": "name", "value": "public"},
        "table": {"__rl": True, "mode": "name", "value": table},
        "columns": {"mappingMode": "defineBelow", "value": values,
                    "matchingColumns": matching or [], "schema": schema},
        "options": options or {},
    }
    if operation != "insert":
        params = {"operation": operation, **params}
    node = {"parameters": params, "name": name, "type": "n8n-nodes-base.postgres",
            "typeVersion": 2.5, "position": [x, y]}
    node.update(extra)
    return node


def pg_query(name, query, x, y=0, replacement=None, **extra):
    options = {"queryReplacement": replacement} if replacement else {}
    node = {"parameters": {"operation": "executeQuery", "query": query, "options": options},
            "name": name, "type": "n8n-nodes-base.postgres", "typeVersion": 2.5, "position": [x, y]}
    node.update(extra)
    return node


def form_trigger(name, title, description, fields, webhook_id, x=0, y=0, path=None):
    options = {"path": path} if path else {}
    return {"parameters": {"formTitle": title, "formDescription": description,
                           "formFields": {"values": fields}, "options": options},
            "name": name, "type": "n8n-nodes-base.formTrigger", "typeVersion": 2.2,
            "webhookId": webhook_id, "position": [x, y]}


def form_page(name, title, message, webhook_id, x, y=0):
    return {"parameters": {"operation": "completion", "completionTitle": title,
                           "completionMessage": message, "options": {}},
            "name": name, "type": "n8n-nodes-base.form", "typeVersion": 1, "executeOnce": True,
            "webhookId": webhook_id, "position": [x, y]}


def if_true(name, expression, x, y=0, cond_id="00000000-0000-4000-8000-000000000001"):
    return {"parameters": {"conditions": {
        "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 1},
        "conditions": [{"id": cond_id, "leftValue": expression, "rightValue": "",
                        "operator": {"type": "boolean", "operation": "true", "singleValue": True}}],
        "combinator": "and"}, "options": {}},
        "name": name, "type": "n8n-nodes-base.if", "typeVersion": 2, "position": [x, y]}


def http_json(name, url, body, x, y=0, timeout=None, **extra):
    options = {"timeout": timeout} if timeout else {}
    node = {"parameters": {"method": "POST", "url": url, "sendBody": True, "specifyBody": "json",
                           "jsonBody": body, "options": options},
            "name": name, "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2, "position": [x, y],
            "onError": "continueRegularOutput"}
    node.update(extra)
    return node


def discord(name, username, content_expr, x, y=0):
    """Posts a text message to Discord. content_expr is a JavaScript expression."""
    body = "={{ JSON.stringify({ username: '" + username + "', content: " + content_expr + " }) }}"
    return http_json(name, DISCORD_WEBHOOK, body, x, y)


def discord_with_file(name, username, content_expr, x, y=0):
    """Posts a message with the item's binary `data` attached (shows the photo in Discord)."""
    return {"parameters": {"method": "POST", "url": DISCORD_WEBHOOK, "sendBody": True,
                           "contentType": "multipart-form-data",
                           "bodyParameters": {"parameters": [
                               {"parameterType": "formData", "name": "payload_json",
                                "value": "={{ JSON.stringify({ username: '" + username + "', content: " + content_expr + " }) }}"},
                               {"parameterType": "formBinaryData", "name": "files[0]", "inputDataFieldName": "data"}]},
                           "options": {}},
            "name": name, "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2, "position": [x, y],
            "onError": "continueRegularOutput"}


def ollama(name, x, y=0):
    return http_json(name, "={{ $json.ollamaUrl }}/api/chat", "={{ JSON.stringify($json.body) }}", x, y,
                     timeout=300000)


def read_file(name, path_expr, x, y=0):
    return {"parameters": {"operation": "read", "fileSelector": path_expr, "options": {}},
            "name": name, "type": "n8n-nodes-base.readWriteFile", "typeVersion": 1, "position": [x, y],
            "alwaysOutputData": True, "onError": "continueRegularOutput"}


def write_file(name, path_expr, prop, x, y=0):
    return {"parameters": {"operation": "write", "fileName": path_expr, "dataPropertyName": prop, "options": {}},
            "name": name, "type": "n8n-nodes-base.readWriteFile", "typeVersion": 1, "position": [x, y]}


def resize(name, prop, fmt, quality, x, y=0):
    return {"parameters": {"operation": "resize", "dataPropertyName": prop, "width": 1600, "height": 1600,
                           "resizeOption": "onlyIfLarger", "options": {"format": fmt, "quality": quality}},
            "name": name, "type": "n8n-nodes-base.editImage", "typeVersion": 1, "position": [x, y]}


def called_by_workflow(x=0, y=0):
    return {"parameters": {"inputSource": "passthrough"}, "name": "When called",
            "type": "n8n-nodes-base.executeWorkflowTrigger", "typeVersion": 1.1, "position": [x, y]}


def run_workflow(name, target_name, x, y=0, each=False):
    """Hands items to another workflow without waiting. Pick the target workflow after importing."""
    params = {"workflowId": {"__rl": True, "mode": "list", "value": "", "cachedResultName": target_name},
              "options": {"waitForSubWorkflow": False}}
    if each:
        params["mode"] = "each"
    return {"parameters": params, "name": name, "type": "n8n-nodes-base.executeWorkflow",
            "typeVersion": 1.2, "position": [x, y]}


def chain(*names):
    return {a: {"main": [[{"node": b, "type": "main", "index": 0}]]} for a, b in zip(names, names[1:])}


def branch(true_target, false_target):
    return {"main": [[{"node": true_target, "type": "main", "index": 0}],
                     [{"node": false_target, "type": "main", "index": 0}]]}


def save(name, filename, nodes, connections, settings=None, subfolder=""):
    names = {n["name"] for n in nodes}
    for src, conn in connections.items():
        assert src in names, f"unknown node {src}"
        for outs in conn["main"]:
            for t in outs:
                assert t["node"] in names, f"unknown node {t['node']}"
    workflow = {"name": name, "nodes": nodes, "pinData": {}, "connections": connections, "active": False,
                "settings": settings or {"executionOrder": "v1"}, "tags": []}
    out_dir = os.path.join(REPO, "workflows", subfolder)
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, filename)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(workflow, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print("wrote", os.path.relpath(path, REPO))
