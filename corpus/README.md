# Literature corpus

Use these indexes to browse all 647 candidates. Theme and priority are carried forward from the tracker and support triage. Eligibility depends on documented screening.

| Topic | Candidates | With supplied PDF | Original priority |
| --- | ---: | ---: | ---: |
| [Federated learning](topics/federated-learning.md) | 158 | 126 | 28 |
| [Privacy and data protection](topics/privacy-and-governance.md) | 75 | 58 | 49 |
| [Distillation and small language models](topics/distillation-and-small-models.md) | 94 | 65 | 68 |
| [Hallucination and clinical harm](topics/hallucination-and-harm.md) | 99 | 66 | 35 |
| [Calibration and trustworthy AI](topics/calibration-and-abstention.md) | 66 | 40 | 16 |
| [Grounding and diagnostic utility](topics/grounding-and-diagnosis.md) | 102 | 72 | 22 |
| [Rare disease and multilingual evaluation](topics/rare-disease-and-multilingual.md) | 53 | 48 | 20 |

## Data files

- [Catalog CSV](catalog.csv) carries publication and full-text routes, provenance, initial status and attached archive names.
- [Archive manifest](archive-manifest.csv) maps every supplied PDF entry by filename, topic, file checksum and canonical record ID.
- [Reconciliation notes](reconciliation-queue.csv) identify exceptional archive entries requiring attention when citing or retrieving the source.
- [Audit report](audit.md) explains totals, matching, known anomalies and screening status.
- [Public PDF attribution and checksums](../references/published-copies.csv) cover the selected copies stored in GitHub.

To rebuild all 475 unique supplied articles from your existing five ZIP files, run this from the repository root with Python 3.11 or newer.

~~~powershell
python tools/organize_pdfs.py "C:\path\to\your\five-zip-files"
~~~

The organizer verifies SHA-256 hashes and creates the topic folders under private-pdfs. Archive copies stay on your machine. The catalog and published-copy index pair them with authoritative publication links.
