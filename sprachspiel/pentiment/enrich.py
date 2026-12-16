"""Build auditable enrichment catalogs without emitting the narrative corpus."""

from __future__ import annotations

import csv
import json
from collections import Counter
from pathlib import Path

from .workspace import files, ws




def load(path: Path, encoding: str = "utf-8") -> dict:
    with path.open("r", encoding=encoding) as file:
        return json.load(file, strict=False)


def components_of(item: dict, suffix: str) -> list[dict]:
    return [component for component in item.get("Components", []) if component.get("$type", "").endswith(suffix)]


def main() -> int:
    review = load(ws.DOCS / "reference_review.json")
    game_data = load(ws.GAME_DATA, encoding="utf-8-sig")
    objects = game_data["GameDataObjects"]

    used_speakers: Counter[str] = Counter()
    used_listeners: Counter[str] = Counter()
    for path in files(ws.ASSETS / "Conversations", "*.conversationasset"):
        conversation = load(path)
        for node in conversation.get("Nodes", []):
            if node.get("SpeakerGuid"):
                used_speakers[node["SpeakerGuid"]] += 1
            if node.get("ListenerGuid"):
                used_listeners[node["ListenerGuid"]] += 1

    characters = []
    for item in objects:
        if not item.get("$type", "").endswith("CharacterGameData, Assembly-CSharp"):
            continue
        component = next(iter(components_of(item, "CharacterComponent, Assembly-CSharp")), None)
        if component is None:
            continue
        guid = component.get("SpeakerReference", {}).get("GuidString")
        characters.append({
            "character_game_data_id": item.get("ID"),
            "debug_name": item.get("DebugName"),
            "speaker_guid": guid,
            "gender": component.get("Gender"),
            "nameplate_text_override_id": component.get("NameplateNameOverride"),
            "speaker_node_count": used_speakers.get(guid, 0),
            "listener_node_count": used_listeners.get(guid, 0),
            "mapping_confidence": "direct_game_data",
        })
    characters.sort(key=lambda item: (item["debug_name"] or "", item["speaker_guid"] or ""))

    enus_bundle = load(files(ws.ASSETS / "StringTables", "text_enus.stringtablebundle")[0])
    enus_tables = {
        table["Name"].lower(): {entry["ID"]: entry.get("DefaultText", "") for entry in table.get("Entries", []) if "ID" in entry}
        for table in enus_bundle.get("StringTables", [])
    }
    journal_text = enus_tables.get("game/journal", {})
    locations_text = enus_tables.get("game/locations", {})
    maps = []
    for item in objects:
        map_components = components_of(item, "MapComponent, Assembly-CSharp")
        journal_components = components_of(item, "JournalMapComponent, Assembly-CSharp")
        entry_components = components_of(item, "JournalEntryComponent, Assembly-CSharp")
        if not map_components and not journal_components:
            continue
        entry_id = entry_components[0].get("EntryName") if entry_components else None
        maps.append({
            "game_data_id": item.get("ID"),
            "debug_name": item.get("DebugName"),
            "game_data_type": item.get("$type"),
            "journal_entry_id": entry_id,
            "english_label": journal_text.get(entry_id) or locations_text.get(entry_id),
            "visible_acts": entry_components[0].get("VisibleActs") if entry_components else None,
            "has_map_component": bool(map_components),
            "has_journal_map_component": bool(journal_components),
            "mapping_confidence": "catalog_only_no_conversation_join",
        })
    maps.sort(key=lambda item: (item["debug_name"] or "", item["game_data_id"] or ""))

    disposition_rows = []
    for item in review["expected_no_text_table"]:
        disposition_rows.append({"kind": "missing_table", "source": item["path"], "identifier": item["table"], "status": "intentional_no_text", "notes": "No explicit text-bearing node IDs; preserve graph and scripts."})
    # Classify the textless conversations. Evidence lives in docs/missing_text_investigation.md.
    convs = {}
    for path in files(ws.ASSETS / "Conversations", "*.conversationasset"):
        raw = load(path)
        convs[path.stem] = (raw["ID"], len(raw["Nodes"]), Path(raw["Filename"]).with_suffix("").as_posix().lower())
    tables_en = set()
    for path in files(ws.ASSETS / "StringTables", "text_enus.stringtablebundle"):
        tables_en |= {t["Name"].lower() for t in load(path)["StringTables"]}
    by_id = {}
    for stem, (cid, _n, table) in convs.items():
        by_id.setdefault(cid, []).append((stem, table))
    generic = "Text-bearing nodes exist, but no string table of this name ships in any locale."
    for item in review["missing_table_all_locales"]:
        stem = Path(item["path"]).name.replace(".conversationasset", "")
        cid, node_count, _ = convs[stem]
        twin = next((s for s, t in by_id[cid] if s != stem and t in tables_en), None)
        if twin:
            status, notes = "variant_of_sibling", f"Shares conversation ID with {twin}, which has text; cutscenes resolve this ID to the sibling. Reduced variant (structure overlaps the sibling). {generic}"
        elif stem.startswith("00_"):
            status, notes = "dev_test", f"Developer test conversation. {generic}"
        elif stem == "act3_roman_mural":
            status, notes = "template_unfilled", f"Unique ID, no cutscene or point of interest; node layout resembles act3_pagan_mural (18 shared node IDs, 4 identical nodes); inferred to be a template copy that was never filled in. {generic}"
        elif node_count <= 6:
            status, notes = "stub_unreferenced", f"Placeholder of {node_count} nodes referenced by no gamedata cutscene, minigame or conversation script (scene objects in Addressables are not parsed). {generic}"
        else:
            status, notes = "unavailable_no_table", generic
        disposition_rows.append({"kind": "missing_table", "source": item["path"], "identifier": item["table"], "status": status, "notes": notes})
    for cid, owners in by_id.items():
        if len(owners) > 1:
            for stem, table in owners:
                others = ", ".join(o for o, _ in owners if o != stem)
                path = next(p for p in files(ws.ASSETS / "Conversations", stem + ".conversationasset"))
                disposition_rows.append({"kind": "duplicate_conversation_id", "source": ws.relative(path), "identifier": cid, "status": "shared_id_reviewed",
                                         "notes": f"Shares one conversation ID with {others}. Cutscenes reference by ID, so the runtime target is ambiguous from data alone; the sibling with text is the likely target."})
    for item in review["missing_text_ids"]:
        disposition_rows.append({"kind": "missing_text_id", "source": item["path"], "identifier": str(item["node_id"]), "status": "unavailable_no_id", "notes": "Absent from the matching table in every parsed locale; likely cut/conditional content."})

    character_path = ws.DOCS / "character_catalog.json"
    map_path = ws.DOCS / "location_catalog.json"
    dispositions_path = ws.DOCS / "reference_dispositions.csv"
    character_path.write_text(json.dumps(characters, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    map_path.write_text(json.dumps(maps, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with dispositions_path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=["kind", "source", "identifier", "status", "notes"], lineterminator="\n")
        writer.writeheader()
        writer.writerows(disposition_rows)

    return 0
