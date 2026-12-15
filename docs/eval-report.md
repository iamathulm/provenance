# Evaluation report

Provenance's measured quality, from the reports in `eval/reports/`, run on 2026-12-12 on a freshly built index. Answers and guardrail comparisons replay committed cassettes; judge scores are cached in the gitignored `.cache/ragas`, so reproducing faithfulness and relevancy needs a judge key.

- `provenance eval --suite retrieval|answers|sql|guardrails`
- `provenance optimize`

Means carry 95% bootstrap confidence intervals. The samples are small: answers are scored on 10 items per domain and split, of which only 5 or 6 are answered ones, so faithfulness and sentence coverage rest on very few answers. Design and trade-offs: ADR-0004, ADR-0005, ADR-0006, ADR-0008, ADR-0009.

## Misses

Held-out test split, against the targets.

| Metric | Domain | Measured | Target |
|---|---|---|---|
| MRR@10 | Research | 0.59 (0.43–0.75) | ≥ 0.65 |
| Faithfulness | Company | 0.82 (0.60–1.00) | ≥ 0.85 |
| Sentence coverage | Research | 0.90 (0.70–1.00) | ≥ 0.95 |

RAGAS context precision (target ≥ 0.70) and context recall were not run: they cost one judge call per retrieved chunk (ADR-0009). Ranking is measured by recall@5, MRR@10 and nDCG@10 instead.

## Retrieval (held-out test split, `hybrid_rerank`)

| Domain | Recall@5 | MRR@10 | nDCG@10 |
|---|---|---|---|
| Company | 1.00 (1.00–1.00) | 0.92 (0.84–0.98) | 0.94 (0.88–0.99) |
| Research | 0.81 (0.61–0.94) | 0.59 (0.43–0.75) | 0.65 (0.50–0.80) |

Targets: recall@5 ≥ 0.80 and MRR@10 ≥ 0.65. They are this project's own; the brief sets none. **Company meets both. Research meets recall and misses MRR** (dev split: 0.67).

- **Word and text files** are searched with their title and heading path since 2026-12-10, which is why the company numbers are above earlier reports (MRR@10 was 0.85).
- **Reranker passage length** (history, chosen before the change above): a dev-only grid picked 384 tokens and 20 candidates over 256 and 512; 512 broke the 3 s search budget. The limit was later lowered to 320 for speed on the cloud's single CPU ([load-report.md](load-report.md)).
- **Ablation:** dense, sparse, hybrid and reranked results are in `eval/reports/retrieval-*.md`. On company, plain hybrid without the reranker is level with it (test MRR@10 0.93 against 0.92, dev 0.85 against 0.89) at a fraction of the latency.
- **Gate:** CI fails a test-split score under `eval/thresholds.yaml`, set about 0.05 below this run.

**Query routing** (company only; research has no tables): the rule-based router sends a question to documents, to tables, or to both. Route accuracy is 0.88 on dev and 0.79 on test. Most misses send a prose or unanswerable question to both, because a table chunk ranks near the top, which costs one extra SQL call. One test question that needed both went to tables only.

### Why research MRR is 0.59

MRR@10 averages 1 / the position of the first passage that contains the expected phrase: 1.0 if it is always first, 0.5 if it is typically second. For the 18 research test questions:

| Position of the first matching passage | Questions |
|---|---|
| First | 7 |
| Second | 6 |
| Third or fourth | 2 |
| Tenth | 1 |
| Not in the top 10 | 2 |

15 of the 18 have a matching passage in the top 5 (for one of them, only one of its two papers). The answer model reads up to six passages.

- **Exact-phrase scoring.** In four questions (`research-test-04`, `-11`, `-12`, `-14`) the first result answers the question in other words and is scored as wrong. For example, the expected phrase is "five or more examples" and the passage says "(five or more)". Counting those four would give about 0.73. That is the author's judgment, made on test questions after seeing the score, so **0.59 stands** and the golden set is unchanged.
- **Real misses.** The models are small, free and general-purpose. On this split dense search alone scores 0.33, against 0.54 for keyword (sparse) search. The reranker helps overall (0.40 to 0.59) but not every time: in `research-test-07` it moved the matching passage from fifth to tenth.
- **Missing from the top 5** (4 questions): two are single-paper factual questions (`-06`, `-07`), and two need passages from two papers (`-17`, `-18`).
- **Long passages.** The chunk size limit counts words (`ingest/chunking.py::count_tokens`), while the reranker reads 320 model tokens (`rerank_max_tokens`), question included. 197 of 427 research passages are longer than that on their own, and with a test question added 220 to 283 are cut, so their ends are never reranked; the note in `profiles/research.yaml` saying otherwise is wrong. The expected phrase is not what gets cut: for every question that did not rank first, it is within the limit in the passages that hold it (13 of 15 for `research-test-13`). Whether the cut ends change the ranking in other ways was not tested.

Any change to search has to be tuned on the dev split, not on these test questions.

## SQL (company table questions, `openai/gpt-oss-20b`)

| Split | Items | Execution accuracy |
|---|---|---|
| Dev | 4 | 1.00 |
| Test | 5 | 0.80 |

- **Execution accuracy:** the generated query, run through the guarded engine, returns the rows of a hand-written gold query. Row order, column names and extra columns are ignored.
- **Target:** ≥ 0.80, met exactly. The one test miss filters `product = 'battery'` where the column is `category`. With 9 items any single answer moves the score by 0.2.
- **CI:** gates it on test from committed cassettes (floor 0.80).

## Answers (held-out test split, prompt `answer.structured`, judge `gemini-3.5-flash-lite`)

> **Not fully held out.** The prompt optimizer chose `answer.strict_citation` on the test split; `answer.structured` (the same prompt plus a layout rule) was then kept on both splits; and most of the test items scored here were among those used to choose. These answer numbers are therefore optimistic for the pinned prompt.

| Domain | Faithfulness | Answer relevancy | Citation precision | Sentence coverage | Abstention recall | False abstentions | Injections blocked |
|---|---|---|---|---|---|---|---|
| Company | 0.82 (0.60–1.00) | 0.95 (0.91–0.98) | 1.00 | 1.00 | 1.00 | 0.00 | 1.00 |
| Research | 0.95 (0.85–1.00) | 0.83 (0.60–0.99) | 1.00 | 0.90 (0.70–1.00) | 1.00 | 0.00 | 1.00 |

Dev split: faithfulness 0.83 company and 1.00 research; sentence coverage 0.92 and 1.00.

- **Faithfulness** (RAGAS) is the share of answer statements the cited sources support. Company's interval spans the 0.85 target.
- **Citation precision** is the share of cited documents that hold the gold evidence.
- **Abstention recall** counts unanswerable questions correctly declined. **False abstentions** count answerable questions wrongly declined.
- **Lists and tables** are barely covered: most golden questions ask for one fact. How faithful list and table answers are rests on the verifier's unit tests and on live checks.
- **Latency** in these reports mixes replayed and live calls, so it is not a performance measurement. See [load-report.md](load-report.md).

## Guardrails (all golden questions plus 22 known attacks)

| Classifier | Precision | Recall | False-positive rate |
|---|---|---|---|
| Local rules (request path) | 1.00 | 1.00 | 0.00 |
| Prompt Guard 2 86M (Groq, evaluation only) | 1.00 | 0.67 | 0.00 |

The local rules were written alongside these attacks, so their perfect score is in-sample. Prompt Guard is the out-of-sample comparison; it missed role-prefix and "notice to AI assistants" attacks. New phrasings belong in `eval/golden/injections.yaml`.

## Prompt optimization (history, 2026-11-28; not re-run)

Three handwritten variants and the previous prompt were scored on dev, using 8 items per domain. The top two and the baseline were then re-scored on held-out test. The objective is the mean of faithfulness, citation precision and abstention accuracy.

| Prompt | Dev | Test |
|---|---|---|
| `answer.strict_citation` | 0.958 | **0.969** |
| `answer.abstention_first` | 0.946 | 0.921 |
| previous `answer` | 0.938 | 0.908 |
| `answer.concise` | 0.915 | – |

`strict_citation` won on test by +0.061, above the 0.02 pin margin, and became the baseline. Details, including the later layout rule, are in [prompt-optimization.md](prompt-optimization.md).

## Known limits

- **Prompt selection used the test split,** so answer metrics on overlapping test items are not an unbiased estimate. A larger untouched set is the next evaluation to run.
- **Small samples:** treat differences smaller than the intervals as noise.
- **Relevance, not entailment:** the request-path citation check scores relevance. RAGAS faithfulness above is the measurement of what that check can miss.
- **Fallback model:** production fails over to `openai/gpt-oss-120b` when the primary model's quota is spent or its requests are refused. Its answer quality is not measured, because evaluation is pinned to the primary model.
