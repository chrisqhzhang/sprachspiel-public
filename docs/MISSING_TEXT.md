# Conversations without text

In the reference version, 29 conversations contain text-bearing nodes but no string table of the same name ships in any language. Six more text IDs, all in `act2_lenhardthunting_tbe`, are missing from a table that does exist. Nine other conversations have no table because they need none: they hold structure and scripts only.

**Conclusion:** this is not an extraction error. The text was not found anywhere in the shipped files.

## Evidence

| Question | Result |
| --- | --- |
| Do table names collide? | No. 403 tables per language, no duplicates |
| Do all 11 languages carry the same tables? | Yes |
| Could a differently named table belong to a missing conversation? | No credible match among all 368 conversation tables. Only stubs with one to three lines match by chance |
| Is the text elsewhere in the install? | Not found. A separate one-off scan of 1,755 asset bundles found neither the table names nor known control lines |

The asset-bundle scan is not part of this repository, so `build` does not reproduce that row.

## What they are

- **11 stubs**, each a single line for one character.
- **5 developer tests**, with names starting `00_`.
- **13 fully structured conversations**, mostly from Act 3, with branches and player choices.

[`dispositions.csv`](../reference/pentiment/dispositions.csv) uses a simple size rule, so its status counts group these slightly differently: every conversation of six nodes or fewer is a `stub_unreferenced`.

## Shared IDs

Two pairs of files carry the same conversation ID:

- `act3_pagan_mural` and `act3_early_history_mural`
- `act3_magdelene_roman_history` and `act3_magdelene_early_history_start`

In each pair only the second has text. Cutscenes refer to conversations by ID, so the data alone cannot show which file the game loads. The textless files share most node IDs with their siblings and look like reduced variants.

## Uncertainty

That these conversations are unused, or are older drafts, is inferred from the absence of references in readable files. Game code could start one by name. Only observing the running game would settle it.
