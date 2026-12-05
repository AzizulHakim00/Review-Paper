# FedTRACE-Dx review protocol v0.1

**Status** — Draft for team ratification. The archived search and supplied downloads are supplementary discovery evidence. Screening decisions and study selection counts are open.

## Review design

Use a scoping review with a reproducible search and evidence map for the heterogeneous study designs, model tasks and outcomes. Report against PRISMA-ScR and PRISMA-S, and use an adapted selection flow if suitable. Timestamp the frozen protocol and log amendments with their date and rationale. [PRISMA-ScR](https://doi.org/10.7326/M18-0850) · [PRISMA-S](https://doi.org/10.1186/s13643-020-01542-z) · [PRISMA 2020](https://doi.org/10.1136/bmj.n71)

| Criterion | Direct synthesis | Contextual or excluded |
| --- | --- | --- |
| Population and context | Human health and clinical tasks using clinical, benchmark or synthetic cases with the context stated | Nonclinical methods may explain architectures |
| Model and topic | Clinical language model with an empirical evaluation tied to FL/privacy, distillation/efficiency, hallucination/harm, calibration/abstention, grounding, or diagnostic utility | Image-only, biomedical signals, generic methods and policy can provide context |
| Modality and task | Text is central or independently evaluated. Prioritize diagnosis, differential diagnosis and clinical reasoning. Label extraction, documentation and QA by task | Imaging-only classification, nonclinical QA and speculative editorials fall outside direct evidence |
| Publication type | Published peer-reviewed journal articles and full proceedings. Link reports of one study | Preprint-only, abstract-only, corrections and retractions are ineligible. Published surveys support background and citation chasing |
| Time window | 1 January 2020 through the frozen final search date | Older foundational references may inform the introduction |
| Language | Reports the team can assess in English are the default. Log other-language items and how they were handled | Code the model/patient language separately from publication language |

Report journal or venue rankings as descriptive fields after checking year, category and ranking source. The draft uses ranking to help prioritize reading and uses study criteria to govern inclusion.

## Search and reporting

1. Run logged native searches in PubMed, IEEE Xplore and ACL Anthology. Add Scopus or Web of Science if the team has access and logs its coverage. Use backward and forward citation checks.
2. Use parallel search blocks connected to clinical language models: **A** federation/privacy, **B** distillation/efficiency, **C** hallucination/harm, **D** grounding/calibration/abstention, and **E** rare disease/multilingual context. Test the blocks with known seeds and run a focused clinical FL and distillation intersection.
3. Record source, interface, exact query, date, filters, hits, exports and reruns. Archive bibliographic exports and link each result back to its search run. Use [query drafts](query-drafts.md) and the [run log](search-runs.csv). The [inherited search log](inherited-search-log.csv) documents earlier targeted discovery and may lack raw hit counts.
4. Deduplicate DOI, PMID, then normalized title plus author/year. Confirm the publication version and audit conference/journal extensions before counting unique studies.

## Screening and extraction

Two reviewers should independently pilot about 20 mixed records. Resolve disagreements and freeze the rubric before scaling. Use the two independent columns in the [decision ledger](../screening/decisions.csv). A third reviewer or consensus meeting can resolve disagreements. Record one reason per full-text exclusion and log retrieval attempts.

Assign a shared study ID to related reports. Record design, baseline, clinical task, modality, patient and site split, what is transmitted, privacy, safety, calibration, model cost, external validation, and page or table reference. Enter data in the [study chart](../screening/study-chart.csv) and [outcome chart](../screening/outcome-chart.csv). Use the documented [screening codes](../screening/README.md).

## Evidence appraisal and synthesis

- Assess evidence maturity, cohort representativeness, leakage, outcome labels, comparator fairness, privacy reporting, and validation. Document the basis for each judgment and match any formal appraisal tool to the design.
- Group by clinical task, outcome unit, privacy mechanism, site setup and validation. Report denominators and multi-tag totals. Use descriptive mapping and aligned within-study contrasts. Reassess pooling only if the task, population, comparator and metric align.
- Compare severe potential harm at matched coverage when thresholds were tested on equivalent sets. Record the DP unit exactly, per-site or rare-subgroup denominators, and uncertainty.
- Reconcile the [flow counts](selection-counts.csv) to logged search runs, retrievals and screening before generating the final selection figure.

| Version | Date | Change | Status |
| --- | --- | --- | --- |
| 0.1 | 2026-12-06 | Initial scoping protocol from the proposal and reference set | Draft |
