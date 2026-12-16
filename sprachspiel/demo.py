"""A tiny invented corpus in the same file format, so the tool can be tried and tested without the game.

Every name and line here was written for this project. None of it comes from any game.
"""

from __future__ import annotations

import json
import uuid
from pathlib import Path

CORPUS = {
    "name": "Demo",
    "description": "A small invented corpus that ships with Sprachspiel. It contains no game content.",
    "notice": "Written for this project; free to share.",
}
PLAYER = "b1a8e901-0000-0000-0000-000000000000"
LOCALES = ("enus", "dede", "zhch")
SETTINGS = "Pentiment_Data/StreamingAssets"
EMPTY = {"Components": []}


def guid(name: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "sprachspiel-demo/" + name))


def call(function: str, *parameters: str) -> dict:
    return {"FullName": function, "Parameters": list(parameters)}


def is_set(variable: str) -> dict:
    data = call("Boolean IsGlobalValue(Guid, Operator, Int32)", guid(variable), "EqualTo", "1")
    return {"Components": [{"$type": "OEIFormats.FlowCharts.ConditionalCall, OEIFormats", "Data": data}]}


def node(kind: str, number: int, *targets: int, speaker=None, listener=None, when=None, sets=None, **extra) -> dict:
    space = "FlowCharts" if kind == "BankNode" else "FlowCharts.Conversations"
    out = {"$type": f"OEIFormats.{space}.{kind}, OEIFormats", **extra, "Links": [], "Conditionals": when or EMPTY,
           "OnEnterScripts": [], "OnExitScripts": [], "OnUpdateScripts": []}
    if number:  # like the real files, the entry node leaves out its ID
        out["NodeID"] = number
    if speaker:
        out["SpeakerGuid"], out["ListenerGuid"] = speaker, listener
    for target in targets:
        link = {"ToNodeID": target, "Conditionals": EMPTY}
        if number:
            link["FromNodeID"] = number
        out["Links"].append(link)
    if sets:
        out["OnEnterScripts"].append({"Data": call("Void SetGlobalValue(Guid, Int32)", guid(sets), "1"), "Conditional": EMPTY, "TimelineName": ""})
    return out


def write_game(root: Path) -> None:
    """Write a fake install folder."""
    miller, ferry = guid("miller"), guid("ferry")
    talk, reply = "TalkNode", "PlayerResponseNode"
    conversations = {
        "Act1/demo_mill": [
            node(talk, 0, 1), node(talk, 1, 2, 3, speaker=miller, listener=PLAYER),
            node(reply, 2, 4, speaker=PLAYER, listener=miller, sets="asked_about_bell"), node(reply, 3, 5, speaker=PLAYER, listener=miller),
            node(talk, 4, 6, speaker=miller, listener=PLAYER), node(talk, 5, 6, speaker=miller, listener=PLAYER), node("ScriptNode", 6)],
        "Act2/demo_ferry": [
            node(talk, 0, 1), node("BankNode", 1, 4, ChildNodeIDs=[2, 3]),
            node(talk, 2, speaker=ferry, listener=PLAYER, when=is_set("asked_about_bell")), node(talk, 3, speaker=ferry, listener=PLAYER),
            node(reply, 4, speaker=PLAYER, listener=ferry)],
        "Act3/demo_unwritten": [node(talk, 0, 1), node(talk, 1, speaker=miller, listener=PLAYER)],  # deliberately has no text
        "demo_structure_only": [node(talk, 0, 1), node("ScriptNode", 1)],
    }
    text = {
        "Conversations/Act1/demo_mill": {
            1: ("You are early. The wheel is still frozen.", "Du bist früh dran. Das Rad ist noch gefroren.", "你來早了，水車還凍著呢。"),
            2: ("Who rang the bell last night?", "Wer hat gestern Nacht geläutet?", "昨晚是誰敲的鐘？"),
            3: ("I can wait.", "Ich kann warten.", "我可以等。"),
            4: ("Ask at the ferry. I was <i>asleep</i>.", "Frag an der Fähre. Ich habe <i>geschlafen</i>.", "去渡口問問，我<i>睡著了</i>。"),
            5: ("Then sit by the stove.", "Dann setz dich an den Ofen.", None)},  # no Chinese: shows the fallback
        "Conversations/Act2/demo_ferry": {
            2: ("The miller sent you about the bell.", "Der Müller schickt dich wegen der Glocke.", "磨坊主叫你來問鐘的事。"),
            3: ("One coin to cross.", "Eine Münze für die Überfahrt.", "過河一枚硬幣。"),
            4: ("Not today.", "Heute nicht.", "今天不過河。")},
        "Quests/Act1/demo_bell": {1: ("The bell", "Die Glocke", "鐘聲"), 10001: ("Someone rang it at night.", "Jemand hat sie nachts geläutet.", "有人在夜裡敲了鐘。")},
        "game/characters": {1: ("Miller", "Müller", "磨坊主"), 2: ("Ferrywoman", "Fährfrau", "渡船人"), 3: ("Visitor", "Besucher", "訪客")},
    }

    def write(relative: str, payload: dict) -> None:
        path = root / SETTINGS / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8", newline="\n")

    for name, nodes in conversations.items():
        write(f"design/conversations/{name.lower()}.conversationasset", {
            "ID": guid(name), "Filename": f"Conversations/{name}.conversation", "Nodes": nodes, "CharacterMappings": []})
    for index, locale in enumerate(LOCALES):
        write(f"localized/{locale}/text/text_{locale}.stringtablebundle", {"StringTables": [
            {"Name": name, "Entries": [{"ID": i, "DefaultText": line[index]} for i, line in lines.items() if line[index]]} for name, lines in text.items()]})
    write("design/globalvariables/game.globalvariablesbundle", {"GlobalVariablesSets": [
        {"GlobalVariables": [{"ID": guid("asked_about_bell"), "Tag": "bAskedAboutBell"}]}]})
    condition = {"VariableID": guid("asked_about_bell"), "VariableValue": 1}
    write("design/quests/quests.questbundle", {"Quests": [{
        "ID": guid("quest"), "Filename": "Quests/Act1/demo_bell.quest", "UObjectName": "demo_bell", "Nodes": [
            {"$type": "OEIFormats.FlowCharts.Quests.GlobalVariableObjectiveNode, OEIFormats", "NodeID": 1, "DescriptionID": 10001,
             "Conditional": condition, "Links": []}]}]})
    write("design/gamedata/bundle.gamedatabundle", {"GameDataObjects": [
        {"$type": "Demo.CharacterGameData, Assembly-CSharp", "ID": guid("record-" + name), "DebugName": name, "Components": [
            {"$type": "Demo.CharacterComponent, Assembly-CSharp", "SpeakerReference": {"GuidString": who}, "NameplateNameOverride": label}]}
        for name, who, label in (("miller", miller, 1), ("ferry", ferry, 2), ("player", PLAYER, 3))]})
