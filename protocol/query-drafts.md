# Search query drafts

Enter the actual queries and results in [search-runs.csv](search-runs.csv). If the search interface translates any terms, capture its translation.

## PubMed

Run the common seed with each block separately using AND. Add the publication date range from 1 January 2020 to the actual final search date.

```text
("language model*"[tiab] OR "large language model*"[tiab] OR "small language model*"[tiab]
 OR LLM[tiab] OR LLMs[tiab] OR "generative AI"[tiab])
AND
(clinical[tiab] OR medicine[tiab] OR medical[tiab] OR diagnos*[tiab] OR "health record*"[tiab])
```

| Block | Add to the seed with AND |
| --- | --- |
| A | `("federated learning"[tiab] OR "federated fine-tuning"[tiab] OR "secure aggregation"[tiab] OR "differential privacy"[tiab])` |
| B | `(distill*[tiab] OR "small language model*"[tiab] OR "parameter-efficient"[tiab] OR quantization[tiab] OR pruning[tiab])` |
| C | `(hallucinat*[tiab] OR factuality[tiab] OR "clinical harm"[tiab] OR "patient safety"[tiab] OR "diagnostic error*"[tiab])` |
| D | `("retrieval-augmented generation"[tiab] OR grounding[tiab] OR calibration[tiab] OR abstention[tiab] OR "selective prediction"[tiab] OR uncertainty[tiab])` |
| E | `("rare disease*"[tiab] OR multilingual[tiab] OR Bangla[tiab] OR Bengali[tiab] OR Banglish[tiab] OR Bangladesh[tiab])` |

## Engineering and NLP sources

- **IEEE Xplore** — Run the equivalent phrase combinations in All Metadata. Save each exact query, filters and export.
- **ACL Anthology** — Use supported title search and exact known titles, with venue-indexed and citation searches to supplement. Log these separately and deduplicate across sources.
- **Scopus or Web of Science** — If available, translate the blocks to the platform's title, abstract and keyword fields. Log dates, filters and syntax.
- **Supplemental** — Search for full text by DOI or title with publication version recorded. Check peer-reviewed status when only a preprint is supplied. Track this separately from the database record count.
