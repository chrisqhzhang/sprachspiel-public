# Methods

## Sources

The corpus is built from five kinds of file in the *Pentiment* install, all plain JSON: conversations, string tables, quests, global variables, and the game-data bundle. [`manifest.csv`](../reference/pentiment/manifest.csv) lists each file with its size and SHA-256.

The files use the conversation format of Obsidian's editor. The starting point was [ObsidianKnapper](https://github.com/jackburkhardt/ObsidianKnapper) 0.2.0 by Jack Burkhardt. Its README and *Pentiment* configuration identified which file types hold the narrative data and showed that they are plain text, and the names of its reader classes guided the first validation. The extraction itself does not run ObsidianKnapper or contain its code: the files are copied unchanged from the install and parsed by Sprachspiel's own Python code.

## Steps

1. **Stage**: copy the files and verify each copy.
2. **Validate**: parse everything and list each reference that does not resolve.
3. **Review**: separate conversations that need no text from those whose text is missing.
4. **Enrich**: build the character and location catalogs, and assign a disposition to every unresolved reference.
5. **Gate**: validate again. Continue only with zero parse errors and no broken links. Dispositions are assigned by rule; the build warns about any that are not in the reviewed table for the reference version.
6. **Build**: write the viewer data.

The build is deterministic: the same game files give byte-identical output. The reference was made on Windows with Python 3.14. The automated tests check the invented corpus against fixed checksums on Linux and Windows.

## Reading decisions

- **Entry nodes.** The files omit default values. A node without `NodeID` is the entry node, ID 0. A link without `FromNodeID` starts there. Entry nodes have no text.
- **Text** is looked up by language, table name and entry ID together, never by ID alone. If a translation is missing, the viewer shows English and marks it.
- **Nothing is invented.** A missing table or entry stays visible as "Text unavailable", with its graph intact. Similar table names are never substituted.
- **Bank nodes.** `ChildNodeIDs` gives the edges. `ContainerNodeID` was found to be its exact inverse, so each edge is written once.
- **Conditions** are shown as stored. "OR" marks an operand whose stored operator is 1. Most conditions sit on nodes, not on links.
- **Names** come from character records in the game data. When one speaker ID belongs to several records, all names are shown. The player ID covers both protagonists.
- **Quests.** An objective's title uses its node ID as text ID, and its description uses `DescriptionID`. This holds for every objective in the reference version.

## Limits

- "Reachable" in the viewer means reachable in the graph. The simulation evaluates only global variables and constant-false conditions; everything else counts as unknown.
- Scene files are not read. An empty "where used" panel does not prove that a conversation is unused.
- There is no location filter, because no verified link between conversations and locations was found.
- The classification of missing text is partly inference. See [Missing text](MISSING_TEXT.md).
