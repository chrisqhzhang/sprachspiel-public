"""Classify unresolved narrative references without extracting the corpus."""

from __future__ import annotations

import difflib
import json
from pathlib import Path

from .workspace import files, ws




def load(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as file:
        return json.load(file, strict=False)


def key(filename: str) -> str:
    return filename.rsplit(".", 1)[0].lower()


def main() -> dict:
    tables_by_locale: dict[str, dict[str, set[int]]] = {}
    for path in files(ws.ASSETS / "StringTables", "*.stringtablebundle"):
        locale = path.parts[path.parts.index("localized") + 1].lower()
        tables_by_locale[locale] = {
            table["Name"].lower(): {entry["ID"] for entry in table.get("Entries", []) if "ID" in entry}
            for table in load(path).get("StringTables", [])
            if "Name" in table
        }
    all_table_names = sorted({name for tables in tables_by_locale.values() for name in tables})

    raw = load(ws.DOCS / "corpus_validation_results.json")
    missing = [issue for issue in raw["conversation_diagnostics"] if issue["kind"] == "missing_enus_conversation_table"]
    no_text_nodes, absent_every_locale = [], []
    for issue in missing:
        asset = load(ws.ROOT / issue["path"])
        text_nodes = [
            node for node in asset.get("Nodes", [])
            if node.get("$type", "").endswith(("TalkNode, OEIFormats", "PlayerResponseNode, OEIFormats"))
            and "NodeID" in node
        ]
        locales_with_exact_table = sorted(locale for locale, tables in tables_by_locale.items() if issue["table"] in tables)
        item = {
            "path": issue["path"],
            "table": issue["table"],
            "explicit_text_node_ids": [node["NodeID"] for node in text_nodes],
            "locales_with_exact_table": locales_with_exact_table,
        }
        if not text_nodes:
            no_text_nodes.append(item)
        else:
            item["candidate_table_names"] = difflib.get_close_matches(issue["table"], all_table_names, n=3, cutoff=0.55)
            absent_every_locale.append(item)

    missing_text = [issue for issue in raw["conversation_diagnostics"] if issue["kind"] == "missing_dialogue_text"]
    text_gaps = []
    for issue in missing_text:
        present_in_locales = [
            locale for locale, tables in tables_by_locale.items()
            if issue["table"] in tables and issue["node_id"] in tables[issue["table"]]
        ]
        text_gaps.append({**issue, "locales_containing_id": present_in_locales})

    unclassified = []
    for path in files(ws.ASSETS / "Conversations", "*.conversationasset"):
        if not any(part.lower() in {"act1", "act2", "act3"} for part in path.parts):
            unclassified.append(ws.relative(path))

    review = {
        "expected_no_text_table": no_text_nodes,
        "missing_table_all_locales": absent_every_locale,
        "missing_text_ids": text_gaps,
        "unclassified_conversations": unclassified,
        "counts": {
            "expected_no_text_table": len(no_text_nodes),
            "missing_table_all_locales": len(absent_every_locale),
            "missing_text_ids": len(text_gaps),
            "unclassified_conversations": len(unclassified),
        },
    }
    (ws.DOCS / "reference_review.json").write_text(json.dumps(review, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return review["counts"]

