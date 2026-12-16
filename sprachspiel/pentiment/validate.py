"""Read-only corpus diagnostic for copied Pentiment narrative assets.

This validator deliberately writes diagnostics only. It does not emit the normalized
corpus or the interactive site; those are gated on review of this report.
"""

from __future__ import annotations

import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

from .workspace import files, ws




def read_json(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as file:
        # Pentiment's Japanese table contains literal control characters inside
        # string values. Newtonsoft.Json (used by ObsidianKnapper) accepts it;
        # match that permissive reader mode rather than treating it as binary.
        return json.load(file, strict=False)


def normalized_name(filename: str) -> str:
    return filename.rsplit(".", 1)[0].lower()


def locale_for(path: Path) -> str:
    parts = path.parts
    try:
        return parts[parts.index("localized") + 1].lower()
    except (ValueError, IndexError):
        return "unknown"


def act_for(path: Path) -> str:
    for part in path.parts:
        lowered = part.lower()
        if lowered in {"act1", "act2", "act3"}:
            return lowered
    return "unclassified"


def load_dispositions() -> set:
    path = ws.DOCS / "reference_dispositions.csv"
    if not path.exists():
        return set()
    with path.open(encoding="utf-8", newline="") as file:
        return {(row["kind"], Path(row["source"]).name.lower(), row["identifier"]) for row in csv.DictReader(file)}


def main() -> dict:
    problems: list[dict] = []
    unsupported: list[dict] = []
    table_index: dict[str, dict[str, dict[int, str]]] = defaultdict(dict)
    string_table_files = files(ws.ASSETS / "StringTables", "*.stringtablebundle")

    for path in string_table_files:
        try:
            bundle = read_json(path)
        except UnicodeDecodeError:
            unsupported.append({
                "kind": "non_utf8_string_table",
                "path": ws.relative(path),
                "detail": "The bundle is not UTF-8 plaintext and requires a format-specific decoder.",
            })
            continue
        except (OSError, json.JSONDecodeError) as error:
            problems.append({"kind": "string_table_parse_error", "path": ws.relative(path), "detail": str(error)})
            continue

        locale = locale_for(path)
        for table in bundle.get("StringTables", []):
            if "Name" not in table:
                problems.append({"kind": "string_table_missing_name", "path": ws.relative(path), "detail": "A StringTables entry has no Name."})
                continue
            entries = {}
            for entry in table.get("Entries", []):
                if "ID" not in entry:
                    problems.append({"kind": "string_table_missing_id", "path": ws.relative(path), "detail": f"Table {table['Name']} has an entry without ID."})
                    continue
                entries[entry["ID"]] = entry.get("DefaultText", "")
            table_index[locale][table["Name"].lower()] = entries

    enus_tables = table_index.get("enus", {})
    conversations = files(ws.ASSETS / "Conversations", "*.conversationasset")
    conversation_stats = Counter()
    speaker_counts = Counter()
    listener_counts = Counter()
    node_type_counts = Counter()
    conversation_issues = []
    id_owners = defaultdict(list)

    for path in conversations:
        try:
            conversation = read_json(path)
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
            problems.append({"kind": "conversation_parse_error", "path": ws.relative(path), "detail": str(error)})
            continue
        conversation_stats[act_for(path)] += 1
        id_owners[conversation.get("ID")].append(path)
        table_name = normalized_name(conversation.get("Filename", ""))
        texts = enus_tables.get(table_name)
        if texts is None:
            conversation_issues.append({"kind": "missing_enus_conversation_table", "path": ws.relative(path), "table": table_name})
        nodes = conversation.get("Nodes", [])
        # The serializer omits default values: a node without NodeID is the entry node (ID 0).
        explicit_ids = {node.get("NodeID", 0) for node in nodes}
        for ordinal, node in enumerate(nodes):
            node_type = node.get("$type", "<missing $type>")
            node_type_counts[node_type] += 1
            if node.get("SpeakerGuid"):
                speaker_counts[node["SpeakerGuid"]] += 1
            if node.get("ListenerGuid"):
                listener_counts[node["ListenerGuid"]] += 1
            for link in node.get("Links", []):
                target = link.get("ToNodeID")
                if target is not None and target not in explicit_ids:
                    conversation_issues.append({"kind": "dangling_conversation_branch", "path": ws.relative(path), "source_node_id": node.get("NodeID"), "target_node_id": target})
            if node_type.endswith(("TalkNode, OEIFormats", "PlayerResponseNode, OEIFormats")) and "NodeID" in node:
                node_id = node["NodeID"]
                if texts is not None and node_id not in texts:
                    conversation_issues.append({"kind": "missing_dialogue_text", "path": ws.relative(path), "node_id": node_id, "table": table_name})
            elif node_type.endswith(("TalkNode, OEIFormats", "PlayerResponseNode, OEIFormats")):
                conversation_issues.append({"kind": "implicit_dialogue_node_id", "path": ws.relative(path), "ordinal": ordinal})
            if "NodeID" not in node and ordinal != 0:
                problems.append({"kind": "non_entry_node_without_id", "path": ws.relative(path), "ordinal": ordinal})
            for link in node.get("Links", []):
                if link.get("FromNodeID", 0) != node.get("NodeID", 0):
                    problems.append({"kind": "link_owner_mismatch", "path": ws.relative(path), "ordinal": ordinal})

    quest_files = files(ws.ASSETS / "Quests", "*.questbundle")
    quest_stats = Counter()
    quest_issues = []
    for path in quest_files:
        try:
            bundle = read_json(path)
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
            problems.append({"kind": "quest_parse_error", "path": ws.relative(path), "detail": str(error)})
            continue
        for quest in bundle.get("Quests", []):
            quest_stats[act_for(Path(quest.get("Filename", "")))] += 1
            table_name = normalized_name(quest.get("Filename", ""))
            texts = enus_tables.get(table_name)
            if texts is None:
                quest_issues.append({"kind": "missing_enus_quest_table", "quest": quest.get("Filename"), "table": table_name})
                continue
            for node in quest.get("Nodes", []):
                if "DescriptionID" in node and node["DescriptionID"] not in texts:
                    quest_issues.append({"kind": "missing_quest_description", "quest": quest.get("Filename"), "node_id": node.get("NodeID"), "string_table_id": node["DescriptionID"], "table": table_name})

    for conv_id, owners in id_owners.items():
        if len(owners) > 1:
            for owner in owners:
                conversation_issues.append({"kind": "duplicate_conversation_id", "path": ws.relative(owner), "id": conv_id,
                                            "shared_with": [o.name for o in owners if o != owner]})

    diagnostics = {
        "summary": {
            "conversation_files": len(conversations),
            "string_table_files": len(string_table_files),
            "parsed_locales": sorted(table_index),
            "quest_bundle_files": len(quest_files),
            "conversations_by_act": dict(sorted(conversation_stats.items())),
            "quests_by_act": dict(sorted(quest_stats.items())),
            "node_types": dict(node_type_counts.most_common()),
            "distinct_speakers": len(speaker_counts),
            "distinct_listeners": len(listener_counts),
            "parse_errors": len(problems),
            "unresolved_references": len([issue for issue in conversation_issues + quest_issues if issue["kind"].startswith(("missing_", "dangling_", "duplicate_"))]),
            "unsupported_assets": len(unsupported),
        },
        "top_speakers": speaker_counts.most_common(25),
        "top_listeners": listener_counts.most_common(25),
        "parse_errors": problems,
        "unsupported_assets": unsupported,
        "conversation_diagnostics": conversation_issues,
        "quest_diagnostics": quest_issues,
    }
    summary = diagnostics["summary"]
    dispositions = load_dispositions()
    undispositioned = []
    for issue in conversation_issues + quest_issues:
        if issue["kind"] == "implicit_dialogue_node_id":
            continue  # entry node (ID 0): no text by design, see module note
        name = Path(issue.get("path", issue.get("quest", ""))).name.lower()
        if issue["kind"] == "missing_enus_conversation_table":
            ok = ("missing_table", name, issue["table"]) in dispositions
        elif issue["kind"] == "missing_dialogue_text":
            ok = ("missing_text_id", name, str(issue["node_id"])) in dispositions
        elif issue["kind"] == "duplicate_conversation_id":
            ok = ("duplicate_conversation_id", name, issue["id"]) in dispositions
        else:
            ok = False
        if not ok:
            undispositioned.append(issue)
    diagnostics["undispositioned_issues"] = undispositioned
    diagnostics["dispositioned_issues"] = summary["unresolved_references"] - len(undispositioned)
    diagnostics["ready_for_normalization"] = not problems and not undispositioned

    RESULTS = ws.DOCS / "corpus_validation_results.json"
    REPORT = ws.DOCS / "corpus_validation_report.md"
    RESULTS.write_text(json.dumps(diagnostics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    summary = diagnostics["summary"]
    lines = [
        "# Pentiment corpus parsing diagnostic",
        "",
        f"- **Status:** {'READY FOR NORMALIZATION' if diagnostics['ready_for_normalization'] else 'REVIEW REQUIRED'}",
        "- **Scope:** read-only parsing and reference diagnostics only. No normalized corpus or HTML site was generated.",
        "- **Details:** [corpus_validation_results.json](corpus_validation_results.json)",
        "",
        "## Parsed inventory",
        "",
        f"- Conversation assets: {summary['conversation_files']}",
        f"- String-table bundles: {summary['string_table_files']}; parsed locales: {', '.join(summary['parsed_locales'])}",
        f"- Quest bundles: {summary['quest_bundle_files']}",
        f"- Conversations by act: {summary['conversations_by_act']}",
        f"- Quest records by act: {summary['quests_by_act']}",
        f"- Distinct Speaker GUIDs: {summary['distinct_speakers']}",
        f"- Distinct Listener GUIDs: {summary['distinct_listeners']}",
        "",
        "## Diagnostics",
        "",
        f"- Parse errors: {summary['parse_errors']}",
        f"- Unresolved references or dangling links: {summary['unresolved_references']}",
        f"- Unsupported assets: {summary['unsupported_assets']}",
        f"- Issues with an evidence-backed disposition (reference_dispositions.csv): {diagnostics['dispositioned_issues']}",
        f"- Undispositioned issues: {len(undispositioned)}",
        f"- Entry nodes (no serialized NodeID, normalized to ID 0): {sum(1 for issue in conversation_issues if issue['kind'] == 'implicit_dialogue_node_id')}",
        "",
        "## Speaker and Listener filters",
        "",
        "The future UI should index `SpeakerGuid` and `ListenerGuid` separately. A selected GUID in Speaker must match only a speaking node; a selected GUID in Listener must match only a receiving node. An optional Any Participant filter can union both sets. The GUID-to-display-name table remains a separate enrichment step.",
        "",
        "## Gate",
        "",
        "READY means: zero parse errors and every unresolved table/text reference carries a recorded disposition. Dispositioned items are shipped as `Text unavailable` nodes with their graph intact; they are never aliased or fabricated.",
    ]
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return diagnostics
