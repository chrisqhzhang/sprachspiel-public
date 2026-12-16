import contextlib
import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from sprachspiel import demo, leakcheck, verify
from sprachspiel.__main__ import run


def shard(out: Path, name: str):
    text = (out / "site/data" / name).read_text(encoding="utf-8")
    return json.loads("[" + text[text.index("(") + 1:text.rindex(")")] + "]")[1]


class DemoBuild(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        root = Path(cls.folder.name)
        demo.write_game(root / "game")
        with contextlib.redirect_stdout(io.StringIO()):
            cls.summary = run(root / "game", root / "a", demo.CORPUS)
            run(root / "game", root / "b", demo.CORPUS)
        cls.a, cls.b = root / "a", root / "b"

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()

    def test_totals(self):
        self.assertEqual((self.summary["nodes"], self.summary["links"], self.summary["bank_edges"]), (16, 11, 2))
        self.assertEqual(self.summary["quest_text_id_mismatches"], 0)
        self.assertEqual(self.summary["dispositions_by_status"], {"intentional_no_text": 1, "stub_unreferenced": 1})

    def test_build_is_deterministic(self):
        self.assertEqual(verify.data_hashes(self.a), verify.data_hashes(self.b))

    def test_output_is_the_same_on_every_platform(self):
        # Changes only when the demo corpus or the output format changes on purpose.
        digest = hashlib.sha256(json.dumps(verify.data_hashes(self.a), sort_keys=True).encode()).hexdigest()
        self.assertEqual(digest, "efb0ae17ea9a187ef1326a97b353e671848b8c21fcd4180b9fab03169bb81025")

    def test_unreviewed_dispositions_are_reported(self):
        table = self.a / "reports/reference_dispositions.csv"
        self.assertEqual(verify.unreviewed(table, table), [])
        self.assertEqual(len(verify.unreviewed(table, verify.REFERENCE / "dispositions.csv")), 2)

    def test_entry_node_gets_id_zero(self):
        for act in ("act1", "act2", "act3", "test"):
            for conversation in shard(self.a, f"struct_{act}.js"):
                self.assertEqual(conversation["nodes"][0]["i"], 0)

    def test_missing_text_is_marked_not_invented(self):
        node = shard(self.a, "struct_act3.js")[0]["nodes"][1]
        self.assertEqual(node["ts"], "no_table")
        self.assertFalse((self.a / "site/data/text_act3_enus.js").exists())

    def test_quest_lists_the_line_that_sets_it(self):
        self.assertEqual(shard(self.a, "quests.js")[0]["nodes"][0]["by"], [["conversations/act1/demo_mill", 2, "SetGlobalValue", "1"]])

    def test_leakcheck_finds_partial_quotes(self):
        strings = {"enus": ["The miller <i>sent</i> you about the bell."], "zhch": ["磨坊主叫你來問昨晚的鐘聲"]}
        documents = {"bad.md": "He says: the miller sent you about\nthe bell", "bad_zh.md": "原文是坊主叫你來問昨晚的鐘", "ok.md": "A miller and a bell."}
        self.assertEqual({(h[0], h[1]) for h in leakcheck.find(documents, strings)}, {("bad.md", "enus"), ("bad_zh.md", "zhch")})


if __name__ == "__main__":
    unittest.main()
