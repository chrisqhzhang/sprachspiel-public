# Sprachspiel

Sprachspiel turns the branching dialogue of a game into a corpus you can search, read and cite. It runs offline in a browser. The first supported game is *Pentiment* (Obsidian Entertainment, 2022).

**This repository contains no game text and no game files.** To rebuild the *Pentiment* corpus you need your own lawfully obtained copy of the game. Without one, you can still try everything on a small invented corpus.

## Try it without the game

Requires Python 3.11 or later and nothing else.

```
python -m sprachspiel demo
```

Then open `build/demo/site/index.html`.

## Rebuild the Pentiment corpus

```
python -m sprachspiel build --game-dir "<folder that contains Pentiment_Data>"
python -m sprachspiel verify
```

`build` copies the narrative files out of the install, checks each copy by SHA-256, validates them, and writes the viewer to `build/pentiment/site/`. The install is only read, never changed. It stops on parse errors and broken links. Missing text is classified by rule, and any classification that is not in the reviewed [dispositions table](reference/pentiment/dispositions.csv) is listed as a warning.

`verify` compares three things with the published reference in [`reference/pentiment/`](reference/pentiment/): your game files, the corpus totals, and every generated data file. If your game version differs, it says so. Please report your Steam build ID together with your results.

| Reference (Steam build 25003986) | |
| --- | ---: |
| Conversations | 406 |
| Nodes | 36,624 |
| Links | 43,327 |
| Bank-child edges | 275 |
| Text-bearing nodes | 33,662 |
| Languages | 11 |

**Do not publish `build/`.** It holds copyrighted game text. Git ignores it.

## What this reproduces, and what it does not

It reproduces the corpus: the dialogue graphs, their text in every language, conditions, scripts, quests, and the record of what is missing. It does not contain the interpretations or analyses of any publication based on that corpus.

## Documentation

- [Methods](docs/METHODS.md): how the data is read, and what is inferred
- [Missing text](docs/MISSING_TEXT.md): why 29 conversations have no text
- [Dispositions](reference/pentiment/dispositions.csv): the classification of every missing or ambiguous reference
- [Rights and responsibilities](NOTICE.md)

## Citing

Cite the version you used; see [`CITATION.cff`](CITATION.cff). To cite a line of dialogue, give the conversation name, node ID, language and Steam build ID, for example `act1_aedoc`, node 1, enus, build 25003986.

## Development

`python -m unittest` runs the tests on the invented corpus. Before publishing any change, build the real corpus and run `python -m sprachspiel leakcheck`. It looks for game text, in every language, in all files and in the git history.

## License

Code: [GPL-3.0-only](LICENSE). Documentation in `docs/` and the tables in `reference/`: [CC BY 4.0](docs/LICENSE-CC-BY-4.0.txt). Neither license covers *Pentiment* or anything generated from it.
