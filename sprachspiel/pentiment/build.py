"""Generate the viewer data shards under site/data/.

Reads only the staged copies in assets/. Output is plain
`.js` files that call `window.SprachspielData.register(name, payload)` so that
`site/index.html` works when opened directly from disk (file:// blocks fetch()).

Data-model decisions (see docs/METHODS.md):
* The serializer omits default values: a node without `NodeID` is the entry node
  (ID 0, always ordinal 0) and a link without `FromNodeID` originates from it.
* Text is keyed by (locale, table name, entry ID); never by ID alone.
* BankNode.ChildNodeIDs is the structural edge set; ContainerNodeID is its inverse
  (verified identical), so only `bank_child` edges are emitted.
* Missing tables / IDs are preserved as nodes with an explicit text status.
"""

from __future__ import annotations

import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

from .workspace import files, ws

PLAYER_GUID = "b1a8e901-0000-0000-0000-000000000000"
ZERO_GUID = "00000000-0000-0000-0000-000000000000"

ALL_LOCALES = [
    ("enus", "English"), ("dede", "Deutsch"), ("eses", "Español"), ("frfr", "Français"),
    ("itit", "Italiano"), ("jajp", "日本語"), ("kokr", "한국어"), ("plpl", "Polski"),
    ("ptbr", "Português (BR)"), ("ruru", "Русский"), ("zhch", "中文"),
]
ACT_LABELS = {"act1": "Act 1", "act2": "Act 2", "act3": "Act 3", "test": "Test/Unclassified"}
TYPE_CODE = {"TalkNode": "T", "PlayerResponseNode": "P", "ScriptNode": "S", "BankNode": "B"}
TEXT_TYPES = ("TalkNode", "PlayerResponseNode")
DEFAULT_PROPS = {
    "SpeakerEmotionChange,No_Change", "ListenerEmotionChange,No_Change",
    "SpeakerEmotionAfterWriting,False", "ListenerEmotionAfterWriting,False",
    "BubbleVisuals,Normal", "Nameplate,Default",
}


def load(path: Path, encoding: str = "utf-8") -> dict:
    with path.open("r", encoding=encoding) as handle:
        return json.load(handle, strict=False)


def short_type(raw: str) -> str:
    return raw.split(",")[0].rsplit(".", 1)[-1]


def act_of(path: Path) -> str:
    for part in path.parts:
        if part.lower() in ACT_LABELS and part.lower() != "test":
            return part.lower()
    return "test"


def js_register(name: str, payload) -> str:
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    # U+2028/2029 are valid in JSON but historically illegal in JS string literals.
    body = body.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029").replace("</", "<\\/")
    return f"window.SprachspielData.register({json.dumps(name)},{body});\n"


def write_js(relative: str, name: str, payload) -> int:
    path = ws.DATA / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    text = js_register(name, payload)
    path.write_text(text, encoding="utf-8", newline="\n")
    return len(text.encode("utf-8"))


# ---------------------------------------------------------------- enrichment
def load_guid_names() -> dict[str, str]:
    """GUID -> game-data DebugName (backgrounds, scenes, items, globals' owners...)."""
    objects = load(ws.GAME_DATA, "utf-8-sig")["GameDataObjects"]
    return {item["ID"]: item.get("DebugName") or "" for item in objects if item.get("ID")}


def build_character_labels(tables_by_locale: dict) -> dict[str, dict[str, str]]:
    """locale -> speaker guid -> display label, from CharacterComponent + game/characters."""
    objects = load(ws.GAME_DATA, "utf-8-sig")["GameDataObjects"]
    by_guid: dict[str, list[tuple[str, int]]] = defaultdict(list)
    for item in objects:
        if not item.get("$type", "").endswith("CharacterGameData, Assembly-CSharp"):
            continue
        for component in item.get("Components", []):
            if component.get("$type", "").endswith("CharacterComponent, Assembly-CSharp"):
                guid = component.get("SpeakerReference", {}).get("GuidString")
                if guid:
                    by_guid[guid].append((item.get("DebugName") or "", component.get("NameplateNameOverride", -1)))
    labels: dict[str, dict[str, str]] = {}
    for locale in tables_by_locale:
        char_table = tables_by_locale[locale].get("game/characters", {})
        out = {}
        for guid, records in by_guid.items():
            parts: list[str] = []
            for debug_name, override in records:
                localized = char_table.get(override) if isinstance(override, int) and override >= 0 else None
                label = localized or debug_name
                if label and label not in parts:
                    parts.append(label)
            # Drop variant debug names such as "Amalie_Cursive" when "Amalie" is present.
            parts = [p for p in parts if not any(p != q and p.startswith(q + "_") for q in parts)]
            out[guid] = " / ".join(parts)
        labels[locale] = out
    return labels


# ----------------------------------------------------------- condition text
class Namer:
    def __init__(self, guid_names, global_tags, conv_names, chars_en):
        self.guid_names, self.global_tags, self.conv_names, self.chars = guid_names, global_tags, conv_names, chars_en

    def guid(self, value: str) -> str:
        for source in (self.global_tags, self.conv_names, self.chars, self.guid_names):
            name = source.get(value)
            if name:
                return name
        return value[:8] + "…" if re.fullmatch(r"[0-9a-f-]{36}", value) else value

OPS = {"EqualTo": "==", "NotEqualTo": "!=", "GreaterThan": ">", "GreaterThanOrEqualTo": ">=", "LessThan": "<", "LessThanOrEqualTo": "<="}


def fmt_call(data: dict, namer: Namer) -> str:
    full = data.get("FullName", "?")
    match = re.match(r"(\S+)\s+(\w+)\((.*)\)", full)
    if not match:
        return full
    name, types = match.group(2), [t.strip() for t in match.group(3).split(",") if t.strip()]
    params = data.get("Parameters", [])
    shown = []
    for index, value in enumerate(params):
        kind = types[index] if index < len(types) else ""
        if kind == "Guid":
            shown.append(namer.guid(value))
        elif kind == "Operator":
            shown.append(OPS.get(value, value))
        else:
            shown.append(value)
    if name in ("IsGlobalValue", "PerformCheck") and len(shown) == 3:
        return f"{name}: {shown[0]} {shown[1]} {shown[2]}"
    if name == "SetGlobalValue" and len(shown) == 2:
        return f"SetGlobalValue: {shown[0]} = {shown[1]}"
    if name == "IncrementGlobalValue" and len(shown) == 2:
        return f"IncrementGlobalValue: {shown[0]} += {shown[1]}"
    return f"{name}({', '.join(shown)})"


def fmt_component(component: dict, namer: Namer):
    """-> (readable, raw). Operator is the stored AND/OR flag (1 = OR in OEI's enum)."""
    kind = short_type(component["$type"])
    if kind == "ConditionalExpression":
        inner = [fmt_component(child, namer)[0] for child in component.get("Components", [])]
        if inner and inner[0].startswith("OR "):
            inner[0] = inner[0][3:]  # the first operand's joiner is meaningless
        text = "( " + " ".join(inner) + " )"
    else:
        text = fmt_call(component["Data"], namer)
        if component.get("Not"):
            text = "NOT " + text
    prefix = "OR " if component.get("Operator") == 1 else ""
    return prefix + text, component


def fmt_conditions(block: dict, namer: Namer) -> list[list]:
    out = [[readable, json.dumps(raw, ensure_ascii=False, separators=(",", ":"))]
           for readable, raw in (fmt_component(c, namer) for c in block.get("Components", []))]
    if out and out[0][0].startswith("OR "):
        out[0][0] = out[0][0][3:]  # Operator on the first component joins nothing
    return out


def fmt_scripts(scripts: list, namer: Namer) -> list[list]:
    out = []
    for script in scripts:
        readable = fmt_call(script["Data"], namer)
        if script.get("TimelineName"):
            readable += f" @{script['TimelineName']}"
        if script.get("Conditional", {}).get("Components"):
            readable += " [if " + "; ".join(r for r, _ in fmt_conditions(script["Conditional"], namer)) + "]"
        out.append([readable, json.dumps(script, ensure_ascii=False, separators=(",", ":"))])
    return out


# --------------------------------------------------------------------- main
def main(corpus: dict) -> dict:
    """Write site/data/. `corpus` holds the name and notes the viewer shows."""
    bundles = {path.stem[len("text_"):]: path for path in files(ws.ASSETS / "StringTables", "text_*.stringtablebundle")}
    if "enus" not in bundles:
        raise SystemExit("The English string table (text_enus) is required.")
    LOCALES = [pair for pair in ALL_LOCALES if pair[0] in bundles]

    # Text tables: locale -> table name -> id -> text
    tables_by_locale: dict[str, dict[str, dict[int, str]]] = {}
    for locale, _ in LOCALES:
        path = bundles[locale]
        tables_by_locale[locale] = {
            table["Name"].lower(): {entry["ID"]: entry.get("DefaultText", "") for entry in table.get("Entries", []) if "ID" in entry}
            for table in load(path).get("StringTables", [])
        }
    en_tables = tables_by_locale["enus"]

    guid_names = load_guid_names()
    global_tags = {}
    gv_path = files(ws.ASSETS / "GlobalVariables", "*.globalvariablesbundle")[0]
    for group in load(gv_path, "utf-8-sig").get("GlobalVariablesSets", []):
        for variable in group.get("GlobalVariables", []):
            global_tags[variable["ID"]] = variable.get("Tag", "")
    char_labels = build_character_labels(tables_by_locale)
    chars_en = {guid: label for guid, label in char_labels.get("enus", {}).items() if label}
    chars_en[PLAYER_GUID] = chars_en.get(PLAYER_GUID, "Player")

    # dispositions
    disp_path = ws.DOCS / "reference_dispositions.csv"
    with disp_path.open(encoding="utf-8", newline="") as handle:
        dispositions = list(csv.DictReader(handle))
    disp_table = {d["source"].replace("\\", "/").rsplit("/", 1)[-1].lower(): d for d in dispositions if d["kind"] == "missing_table"}
    disp_ids = defaultdict(dict)
    for row in dispositions:
        if row["kind"] == "missing_text_id":
            disp_ids[row["source"].replace("\\", "/").rsplit("/", 1)[-1].lower()][int(row["identifier"])] = row

    # Conversations
    conv_files = files(ws.ASSETS / "Conversations", "*.conversationasset")
    raw_convs = [(path, load(path)) for path in conv_files]
    conv_names = {raw["ID"]: Path(raw["Filename"]).stem for _, raw in raw_convs}
    namer = Namer(guid_names, global_tags, conv_names, chars_en)

    # ---- conversations that share one ID (two files, one GUID) and how alike they are.
    def node_sig(raw):
        return {n.get("NodeID", 0): (short_type(n["$type"]), n.get("SpeakerGuid"), n.get("ListenerGuid"),
                                     tuple(sorted(l.get("ToNodeID", 0) for l in n.get("Links", []))))
                for n in raw["Nodes"]}

    id_groups = defaultdict(list)
    for p, r in raw_convs:
        id_groups[r["ID"]].append((Path(r["Filename"]).with_suffix("").as_posix().lower(), p.stem, r))
    relations = {}
    for group in id_groups.values():
        for table, stem, r in group:
            others = [g for g in group if g[0] != table]
            if not others:
                continue
            rel = {"dup": [{"k": t, "f": s, "n": len(rr["Nodes"]), "tx": t in en_tables} for t, s, rr in others]}
            best = next((g for g in others if g[0] in en_tables), None)
            if table not in en_tables and best:
                a, b = node_sig(r), node_sig(best[2])
                common = set(a) & set(b)
                rel["kin"] = {"of": best[0], "shared": len(common), "same": sum(1 for i in common if a[i][:3] == b[i][:3]),
                              "links": sum(1 for i in common if a[i] == b[i]), "only": sorted(set(a) - set(b))}
            relations[table] = rel

    # ---- where each conversation is used, from gamedata cutscenes/minigames and conversation scripts.
    # Scene objects inside Addressables bundles are not parsed, so "no references" is not "unused".
    def table_of(raw):
        return Path(raw["Filename"]).with_suffix("").as_posix().lower()

    conv_by_id = defaultdict(list)
    for _p, _r in raw_convs:
        conv_by_id[_r["ID"]].append(table_of(_r))
    usage: dict[str, dict] = defaultdict(lambda: defaultdict(list))
    cuts: dict[str, dict] = {}
    for obj in load(ws.GAME_DATA, "utf-8-sig")["GameDataObjects"]:
        kind_name, comp = short_type(obj["$type"]), (obj.get("Components") or [{}])[0]
        if kind_name == "CutsceneGameData":
            cuts[obj["ID"]] = {"n": obj.get("DebugName"), "p": (comp.get("Prefab") or "").replace("prefabs/cutscenes/", ""), "s": comp.get("StartingNodeID", 0)}
            for k in conv_by_id.get(comp.get("Conversation", {}).get("GuidString"), []):
                usage[k]["cut"].append(cuts[obj["ID"]])
        elif kind_name == "MinigameGameData":
            for k in conv_by_id.get(comp.get("MinigameConversation", {}).get("GuidString"), []):
                usage[k]["mini"].append(obj.get("DebugName"))

    def cond_calls(components):
        for comp in components or []:
            if "Components" in comp:
                yield from cond_calls(comp["Components"])
            elif "Data" in comp:
                yield comp["Data"]

    for _p, _r in raw_convs:
        owner = table_of(_r)
        for _n in _r["Nodes"] + [_r.get("ConversationScriptNode") or {}]:
            nid = _n.get("NodeID", 0)
            for group in ("OnEnterScripts", "OnExitScripts", "OnUpdateScripts"):
                for script in _n.get(group, []):
                    fn = script["Data"]["FullName"].split("(")[0].split()[-1]
                    for prm in script["Data"]["Parameters"]:
                        if fn in ("StartCutscene", "TransitionToSceneAndPlayCutscene") and prm in cuts:
                            usage[owner]["st"].append([nid, fn, cuts[prm]["n"]])
                            cuts[prm].setdefault("by", []).append([owner, nid])
                        elif fn == "StartConversationQueued" and prm in conv_by_id:
                            for k in conv_by_id[prm]:
                                usage[k]["start"].append([owner, nid])
            blocks = [_n.get("Conditionals", {}).get("Components")] + [l.get("Conditionals", {}).get("Components") for l in _n.get("Links", [])]
            blocks += [sc.get("Conditional", {}).get("Components") for g in ("OnEnterScripts", "OnExitScripts", "OnUpdateScripts") for sc in _n.get(g, [])]
            for block in blocks:
                for data in cond_calls(block):
                    fn = data["FullName"].split("(")[0].split()[-1]
                    if fn in ("HasConversationNodeBeenPlayed", "DoesConversationNodePass") and data["Parameters"][0] in conv_by_id:
                        for k in conv_by_id[data["Parameters"][0]]:
                            usage[k]["tested"].append([owner, nid, 0 if fn == "HasConversationNodeBeenPlayed" else 1, int(data["Parameters"][1])])

    guid_index: dict[str, int] = {}

    def gi(value):
        if not value:
            return -1
        if value not in guid_index:
            guid_index[value] = len(guid_index)
        return guid_index[value]

    manifest_convs = []
    by_act: dict[str, list] = defaultdict(list)
    text_shards: dict[tuple[str, str], dict] = defaultdict(dict)  # (act, locale) -> table -> id -> text
    totals = Counter()
    speaker_counts, listener_counts = Counter(), Counter()
    setters = defaultdict(list)

    for path, raw in raw_convs:
        act = act_of(path)
        relative = path.relative_to(ws.ASSETS / "Conversations")
        parts = [p.lower() for p in relative.parts]
        sub = "/".join(parts[parts.index("conversations") + 2:-1]) if "conversations" in parts else ""
        table = Path(raw["Filename"]).with_suffix("").as_posix().lower()
        table_present = table in en_tables
        nodes_raw = raw["Nodes"]
        ids = {node.get("NodeID", 0) for node in nodes_raw}
        text_nodes = [n for n in nodes_raw if short_type(n["$type"]) in TEXT_TYPES and "NodeID" in n]
        disposition = disp_table.get(path.name.lower())
        if not text_nodes:
            status = "no_text_nodes"
        elif not table_present:
            status = "no_table"
        else:
            status = "ok"
        nodes, sp_set, li_set = [], set(), set()
        missing_ids = disp_ids.get(path.name.lower(), {})
        edges = 0
        for ordinal, node in enumerate(nodes_raw):
            node_id = node.get("NodeID", 0)
            kind = short_type(node["$type"])
            rec = {"i": node_id, "o": ordinal, "t": TYPE_CODE.get(kind, "?")}
            if kind not in TYPE_CODE:
                rec["ty"] = node["$type"]
            if node.get("SpeakerGuid"):
                rec["s"] = gi(node["SpeakerGuid"]); sp_set.add(rec["s"]); speaker_counts[node["SpeakerGuid"]] += 1
            if node.get("ListenerGuid"):
                rec["l"] = gi(node["ListenerGuid"]); li_set.add(rec["l"]); listener_counts[node["ListenerGuid"]] += 1
            for src, dst in (("HasVO", "vo"), ("DisplayType", "dt"), ("Persistence", "pe"), ("TimelineHash", "th"),
                             ("ContainerNodeID", "ct"), ("IsQuestionNode", "qn"), ("HideSpeaker", "hs"),
                             ("EmotionType", "em"), ("PlayType", "pt"), ("BankNodePlayType", "bp"),
                             ("Feedback", "fb"), ("SceneDirection", "sd")):
                if src in node and node[src] is not False and node[src] != "":
                    rec[dst] = node[src]
            if node.get("ChildNodeIDs"):
                rec["ch"] = node["ChildNodeIDs"]; edges += len(node["ChildNodeIDs"])
            props = [p for p in node.get("ClassExtender", {}).get("ExtendedProperties", []) if p not in DEFAULT_PROPS]
            if props:
                rec["x"] = props
            conds = fmt_conditions(node.get("Conditionals", {}), namer)
            if conds:
                rec["c"] = conds
            scripts = (fmt_scripts(node.get("OnEnterScripts", []), namer), fmt_scripts(node.get("OnExitScripts", []), namer),
                       fmt_scripts(node.get("OnUpdateScripts", []), namer))
            for group in (node.get("OnEnterScripts", []), node.get("OnExitScripts", []), node.get("OnUpdateScripts", [])):
                for script in group:
                    data = script["Data"]
                    if data["FullName"].startswith(("Void SetGlobalValue(", "Void IncrementGlobalValue(", "Void SetGlobalIfGlobal(")) and len(data["Parameters"]) >= 2:
                        setters[data["Parameters"][0]].append((table, node_id, data["FullName"].split("(")[0].split()[-1], data["Parameters"][1]))
            for label, value in zip(("se", "sx", "su"), scripts):
                if value:
                    rec[label] = value
            links = []
            for link in node.get("Links", []):
                to = link["ToNodeID"]
                lrec = [link.get("FromNodeID", 0), to, 1 if link.get("PointsToGhost") else 0]
                lc = fmt_conditions(link.get("Conditionals", {}), namer)
                lrec.append(lc)
                if "QuestionNodeTextDisplay" in link:
                    lrec.append(link["QuestionNodeTextDisplay"])
                if lrec[0] != node_id:
                    raise SystemExit(f"{path.name}: link FromNodeID {lrec[0]} != owner {node_id}")
                if to not in ids:
                    raise SystemExit(f"{path.name}: dangling link {node_id}->{to}")
                links.append(lrec)
            if links:
                rec["k"] = links
            # text status
            if kind in TEXT_TYPES and "NodeID" in node:
                rec["tx"] = 1  # has an expected text reference
                if not table_present:
                    rec["ts"] = "no_table"
                elif node_id not in en_tables[table]:
                    rec["ts"] = "no_id"
            nodes.append(rec)
        totals["nodes"] += len(nodes)
        totals["links"] += sum(len(n.get("k", [])) for n in nodes)
        totals["bank_edges"] += edges
        totals["text_nodes"] += len(text_nodes)

        conv = {
            "k": table, "f": path.stem, "id": raw["ID"], "a": act, "sub": sub, "src": str(relative).replace("\\", "/"),
            "n": len(nodes), "tn": len(text_nodes), "st": status,
            "sp": sorted(sp_set), "li": sorted(li_set),
            "pk": raw.get("Package"), "hash": raw.get("Hash"),
            "cm": [gi(m["Guid"]) for m in raw.get("CharacterMappings", [])],
            "nodes": nodes,
        }
        script_node = raw.get("ConversationScriptNode") or {}
        cs = {lbl: fmt_scripts(script_node.get(key, []), namer)
              for lbl, key in (("se", "OnEnterScripts"), ("sx", "OnExitScripts"), ("su", "OnUpdateScripts"))}
        cs = {k: v for k, v in cs.items() if v}
        if cs:
            conv["cs"] = cs
        if disposition:
            conv["disp"] = disposition["status"]
        if table in relations:
            conv["rel"] = relations[table]
        if table in usage:
            conv["us"] = {k: v for k, v in usage[table].items() if v}
        by_act[act].append(conv)

        # Text for each locale
        for locale, _ in LOCALES:
            table_text = tables_by_locale[locale].get(table)
            if table_text is None:
                continue
            bucket = {}
            for n in text_nodes:
                if n["NodeID"] in table_text:
                    bucket[n["NodeID"]] = table_text[n["NodeID"]]
            if bucket:
                text_shards[(act, locale)][table] = bucket
        manifest_convs.append({k: conv[k] for k in ("k", "f", "id", "a", "sub", "src", "n", "tn", "st")} |
                              ({"disp": conv["disp"]} if "disp" in conv else {}) |
                              ({"rel": conv["rel"]} if "rel" in conv else {}) | {"ai": len(by_act[act]) - 1})

    # ---- quests: structure + per-locale tables. Objective title text id == NodeID and
    # description text id == DescriptionID (convention verified below; unmatched ids are kept raw).
    quest_raw = load(files(ws.ASSETS / "Quests", "*.questbundle")[0])["Quests"]
    quests, quest_issues = [], 0
    for quest in sorted(quest_raw, key=lambda q: (act_of(Path(q["Filename"])), q["UObjectName"].lower())):
        table = Path(quest["Filename"]).with_suffix("").as_posix().lower()
        if table not in en_tables:
            raise SystemExit(f"quest table missing: {table}")
        qn = []
        for node in quest["Nodes"]:
            kind = short_type(node["$type"])
            rec = {"i": node.get("NodeID", 0), "t": {"QuestNode": "Q", "GlobalQuestNode": "G", "GlobalQuestEventGlobalVariableNode": "E", "GlobalVariableObjectiveNode": "O"}.get(kind, "?")}
            cond = node.get("Conditional")
            if cond and "VariableID" in cond:
                rec["v"] = [cond["VariableID"], namer.guid(cond["VariableID"]), cond.get("VariableValue")]
                rec["by"] = [[c, n, fn, val] for c, n, fn, val in setters.get(cond["VariableID"], [])
                             if str(val) == str(cond.get("VariableValue")) or fn in ("IncrementGlobalValue", "SetGlobalIfGlobal")][:15]
            if "ChildFailedConditional" in node:
                rec["cf"] = node["ChildFailedConditional"].get("VariableValue")
            for src, dst in (("DescriptionID", "d"), ("ParentBranchID", "pb")):
                if src in node:
                    rec[dst] = node[src]
            for src, dst in (("AddendumIDs", "ad"), ("AlternateDescriptionIDs", "al")):
                if node.get(src):
                    rec[dst] = node[src]
            if node.get("WaypointsJson") or node.get("WaypointList"):
                rec["wp"] = [node.get("WaypointList"), node.get("WaypointsJson")]
            if node.get("Links"):
                rec["k"] = [[l.get("FromNodeID", 0), l["ToNodeID"]] for l in node["Links"]]
            conds = fmt_conditions(node.get("Conditionals", {}), namer)
            if conds:
                rec["c"] = conds
            scr = fmt_scripts(node.get("OnEnterScripts", []) + node.get("OnExitScripts", []) + node.get("OnUpdateScripts", []), namer)
            if scr:
                rec["s"] = scr
            if kind == "GlobalVariableObjectiveNode":
                if rec["i"] not in en_tables[table]:
                    quest_issues += 1
                if node["DescriptionID"] not in en_tables[table]:
                    quest_issues += 1
            qn.append(rec)
        quests.append({"k": table, "f": quest["UObjectName"], "id": quest["ID"], "a": act_of(Path(quest["Filename"])), "src": quest["Filename"],
                       "w": quest.get("TotalExperienceWeight"), "ad": quest.get("AddendumIDs") or [], "al": quest.get("AlternateDescriptionIDs") or [], "nodes": qn})
    write_js("quests.js", "quests", quests)
    for locale, _ in LOCALES:
        write_js(f"quests_text_{locale}.js", f"qtext:{locale}", {q["k"]: tables_by_locale[locale].get(q["k"], {}) for q in quests})
    guids = [None] * len(guid_index)
    for value, index in guid_index.items():
        guids[index] = value

    # names per locale for every used guid
    for locale, _ in LOCALES:
        names = {}
        for value in guids:
            label = char_labels.get(locale, {}).get(value) or chars_en.get(value) or ""
            if label:
                names[value] = label
        write_js(f"names_{locale}.js", f"names:{locale}", names)

    manifest = {
        "corpus": corpus,
        "locales": [{"code": c, "label": l} for c, l in LOCALES],
        "acts": [{"id": a, "label": ACT_LABELS[a], "count": len(by_act[a])} for a in ("act1", "act2", "act3", "test")],
        "guids": guids,
        "vars": global_tags,
        "playerGuid": PLAYER_GUID,
        "speakerCounts": {g: speaker_counts[g] for g in guids},
        "listenerCounts": {g: listener_counts[g] for g in guids},
        "convs": manifest_convs,
        "dispositions": dispositions,
        "textDisposition": {"missing_ids": [
            {"conv": name, "id": nid, "status": row["status"]} for name, rows in disp_ids.items() for nid, row in rows.items()]},
        "totals": dict(totals),
        "textShards": sorted(f"{act}:{locale}" for act, locale in text_shards),
    }
    write_js("manifest.js", "manifest", manifest)
    for act in ACT_LABELS:
        convs = by_act[act]
        write_js(f"struct_{act}.js", f"struct:{act}", convs)
    for (act, locale), tables in text_shards.items():
        write_js(f"text_{act}_{locale}.js", f"text:{act}:{locale}", tables)

    return {
        "conversations": len(raw_convs),
        **dict(totals),
        "quests": len(quests),
        "quest_text_id_mismatches": quest_issues,
        "conversations_by_act": {act: len(convs) for act, convs in sorted(by_act.items())},
        "locales": [code for code, _ in LOCALES],
        "dispositions_by_status": dict(sorted(Counter(row["status"] for row in dispositions).items())),
    }
