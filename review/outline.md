# FedTRACE-Dx review manuscript outline

**Working title** — Federated Clinical Language Models for Trustworthy Diagnosis: A Scoping Review of Privacy, Harm-Aware Distillation, and Risk Calibration

The review maps how published work evaluates privacy, safety and utility in clinical language models. Use direct clinical language model evidence for the main synthesis. Draw on imaging, general federated learning and governance work for technical context. Discuss the planned FedTRACE-Dx experiments in the research agenda.

**Abstract structure** — Background covers privacy constraints, limited deployment resources and potentially harmful output. State the review objective, databases, last search date, eligibility rules and synthesis method. After locking the evidence, report final counts, findings with denominators and the main validation gaps.

**Index terms** — Clinical language models, federated learning, knowledge distillation, diagnostic support, calibration, clinical safety, scoping review.

| Review question | Section | Comparison |
| --- | --- | --- |
| RQ1. How are clinical language models federated and what information is protected? | IV-A | Client definition, real versus simulated sites, aggregation, updates, protected unit, threat model and privacy budget |
| RQ2. How are clinical models compressed or distilled and what evidence tracks error inheritance and spread? | IV-B and IV-C | Teacher and student, supervision, corrected-supervision and aggregation controls |
| RQ3. How do studies evaluate grounding, hallucination, potential harm, uncertainty and deferral? | IV-C and IV-D | Error unit and denominator, clinician assessment, grounding protocol, calibration and matched coverage |
| RQ4. What is known about joint trade-offs and transfer across clinical and deployment settings? | V and VI | Privacy, harm and utility in the same setup, external sites, rare disease, language and cost |

## I. Introduction

1. Define diagnostic usefulness, potential clinical harm and protection of patient information as distinct review outcomes.
2. Compare prior surveys in Table I. Use their organizing principles to explain the review's focus on clinical language models and diagnosis.
3. State the four RQs and link each to a results section.
4. Explain why text-based diagnosis and differential diagnosis are central and how clinical QA, extraction and documentation can inform mechanisms and evaluation.

## II. Review methods

1. Describe the review design, evidence sources, date window, exact queries and the role of the previous collection.
2. Document DOI, PMID and title deduplication and report-to-study linkage. Distinguish identified records, retrieved reports and included studies.
3. Define eligibility, screening stages, independent reviewers and adjudication. Add the flow figure when counts reconcile.
4. Record charting fields, page locators, evidence appraisal and handling of missing or conflicting information.
5. Describe thematic synthesis, denominators and within-study comparisons. Follow the [review protocol](../protocol/review-protocol.md).

## III. Characteristics of included evidence

- Report final counts by year, venue, clinical task, modality and evidence role. Distinguish real, simulated, hybrid and unspecified site settings.
- Show a taxonomy by pipeline stage and outcome. Label multi-tag totals.
- Summarize evidence maturity by benchmark development, internal or external retrospective evaluation, reader studies and prospective workflows.

## IV. Thematic evidence synthesis

### A. Federated training and privacy

Compare cross-silo and simulated FL, flat and hierarchical aggregation, personalization, and shared adapters or logits. Record secure aggregation separately from differential privacy (DP). Extract the protected unit, adjacency, epsilon, delta, accountant and what is released. Compare Fed-MedLoRA and FedKGC at the level of the reported tasks and controls.

### B. Distillation and efficient clinical language models

Extract teacher/student size, supervision, training objective, PEFT versus compression, and how reference labels are checked. Report task quality alongside measured latency, memory, tokens or communication. Separate evidence on radiology negation, medical FAQs and patient-level differential diagnosis.

### C. Grounding, hallucination and potential clinical harm

Distinguish fabricated citations, unsupported claims, conflicts, unsafe recommendations and omissions. Chart rater expertise, agreement, severity, ground truth, and evidence snapshot. Discuss teacher-to-student error inheritance and cross-client spread as separate mechanisms requiring different controls.

### D. Calibration and selective prediction

Chart calibration split, metric definition, threshold selection, accepted-case risk, coverage, subgroup results and external validation. Compare harm under selective prediction at equivalent coverage where the evidence allows.

## V. Joint privacy, safety and utility

Create an evidence matrix of which outcomes each study measures in the same experiment. Identify evidence with matched privacy/training budgets, comparable baselines, aligned endpoints and external cohorts. Report subgroup denominators and uncertainty. Evaluate the strength of trade-off claims against each comparison's design.

## VI. Translational context

Review rare-disease generalization, real multi-site performance and Bangladesh or Bangla/Banglish evidence. Track language, local guidelines, clinician oversight, site resources and clinical workflow. Use separate denominators and settings for rare and multilingual outcomes.

## VII. Discussion and research agenda

1. Answer each RQ from verified evidence and discuss when results transfer across settings.
2. Discuss literature search limitations, unavailable reports, language bias, patient overlap, pretraining exposure and single-source simulations.
3. Position FedTRACE-Dx as a testable research agenda. Isolate vertical inheritance with corrected supervision and horizontal spread with matched aggregation and pre/post-round controls. Compare severe potential harm at matched budgets and coverage.
4. Identify evidence gaps in formal privacy guarantees, clinician adjudication, external validation and resource reporting.

## VIII. Conclusion

Answer the review objective in one paragraph. Report the strongest findings from the final evidence chart and identify the highest-priority unanswered questions.

| Item | Draft mapping |
| --- | --- |
| Table I–II | Prior-review comparison and eligibility |
| Table III–VI | Privacy, distillation, safety/calibration and joint evidence |
| Fig. 1 | Research questions mapped to sections |
| Fig. 2 | Selection flow with reconciled counts |
| Fig. 3 | Taxonomy across training, generation, decision and evaluation |
| Fig. 4 | Evidence matrix by task, evaluation setting and outcome |
| Supplement | Search strategies, screening decisions, extraction, linked reports and exclusion reasons |

Use IEEE-style numbered citations in order of first appearance. If IEEE Access is the target, prepare the final paper with its required double-column, single-spaced template. [IEEE Access submission checklist](https://ieeeaccess.ieee.org/wp-content/uploads/2025/09/IEEE-Access-Submission-Checklist.pdf)
