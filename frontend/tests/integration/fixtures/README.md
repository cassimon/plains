# Browser integration fixtures

`valid_perovskite.zip` is a fictional ZIP explorer fixture, copied byte for byte
from the previously untracked `workbench/zip-explorer-fixtures/valid_perovskite.zip`.
The original remains untouched. Tests resolve this versionable copy and need no
`workbench/`, personal `.env`, NOMAD credentials or experimental archives.

Its six synthetic members are `JV Summary.txt`, the FW/RV parameter summaries,
`sample_A_01 Stability (JV) 001.txt`, `README.txt` and a tiny `image.png`.
The user label `researcher` is fictional. Summary efficiencies are 18.9 and
18.0 percent. SHA-256 of `JV Summary.txt` is
`0bb69522d9a6edc24de4675e433a65bf959431dcd0fd254a549ffd66810c943a`;
import-smoke verifies downloaded bytes against this value, database persistence,
and append counts/identities. No NOMAD upload is performed by that test.

`01-precise-perfect-complete.zip` is the existing self-contained synthetic JV
fixture used by the scientific browser workflows; it has not been changed.
