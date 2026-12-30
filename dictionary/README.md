# The built-in dictionaries

`build.py` makes the `dict-*.txt` files in `web/`. It only needs to run again when a source or `extra.txt` changes.

| File | Source | Licence |
|---|---|---|
| `dict-en.txt` | [WordNet 3.1](https://wordnet.princeton.edu/), copyright 2011 by Princeton University, irregular forms from WordNet 3.0, and `extra.txt`, written for this app | [WordNet licence](https://wordnet.princeton.edu/license-and-commercial-use) |
| `dict-hi`, `ta`, `te`, `bn`, `mr`, `ur` | [Langle](https://github.com/stkhat/langle) (`@langle/en-hi` and so on, version 2026.1224.1), made from English Wiktionary by its contributors, Wikidata and word frequency lists. Some meanings were written by AI. | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `dict-ml.txt` | [Olam English-Malayalam dataset](https://olam.in/open/enml/) by Kailash Nadh and contributors, from [this copy](https://github.com/akshays-repo/olam-enml-json) | [ODbL](https://opendatacommons.org/licenses/odbl/) |

Changes from the sources: entries were selected, shortened, put in a new order and written in another format. The changed files are shared under the same licences.

**To add or correct an English word**, edit `extra.txt` (its first lines explain the format) and run `build.py`.

Kannada isn't included: the open Kannada to English dictionary, turned around, mostly gives old literary words.
