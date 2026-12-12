# Retrieval evaluation

Run 2026-12-12T12:52:12+00:00 at `3176b323bdd3`; models: dense `BAAI/bge-small-en-v1.5`, sparse `Qdrant/bm25`, reranker `ms-marco-MiniLM-L-12-v2`. Means with 95% bootstrap CIs; ranking metrics over answerable items only.

| Domain | Split | Mode | Recall@5 | MRR@10 | nDCG@10 | Doc recall@5 | Route acc. | p50 / p95 ms | Rerank fallbacks |
|---|---|---|---|---|---|---|---|---|---|
| company | test | dense | 0.960 (0.88–1.00) | 0.907 (0.81–0.98) | 0.930 (0.86–0.99) | 0.960 (0.88–1.00) | 0.818 (0.67–0.94) | 27 / 30 | – |
| company | test | sparse | 1.000 (1.00–1.00) | 0.923 (0.84–1.00) | 0.939 (0.88–1.00) | 1.000 (1.00–1.00) | 0.727 (0.58–0.88) | 13 / 35 | – |
| company | test | hybrid | 1.000 (1.00–1.00) | 0.933 (0.85–1.00) | 0.950 (0.89–1.00) | 1.000 (1.00–1.00) | 0.758 (0.61–0.91) | 16 / 19 | – |
| company | test | hybrid_rerank | 1.000 (1.00–1.00) | 0.920 (0.84–0.98) | 0.941 (0.88–0.99) | 1.000 (1.00–1.00) | 0.788 (0.64–0.91) | 352 / 681 | 0/33 |
| research | test | dense | 0.667 (0.44–0.89) | 0.325 (0.17–0.48) | 0.409 (0.24–0.56) | 0.944 (0.86–1.00) | 1.000 (1.00–1.00) | 24 / 27 | – |
| research | test | sparse | 0.750 (0.56–0.94) | 0.541 (0.36–0.72) | 0.617 (0.45–0.78) | 1.000 (1.00–1.00) | 1.000 (1.00–1.00) | 13 / 14 | – |
| research | test | hybrid | 0.667 (0.44–0.89) | 0.401 (0.23–0.57) | 0.473 (0.29–0.64) | 0.972 (0.92–1.00) | 1.000 (1.00–1.00) | 17 / 23 | – |
| research | test | hybrid_rerank | 0.806 (0.61–0.94) | 0.594 (0.43–0.75) | 0.653 (0.50–0.80) | 0.972 (0.92–1.00) | 1.000 (1.00–1.00) | 1519 / 1815 | 0/26 |

## company / test (hybrid_rerank)

| Category | n | Recall@5 | MRR@10 |
|---|---|---|---|
| factual | 18 | 1.000 | 0.944 |
| multi_hop | 2 | 1.000 | 1.000 |
| table | 5 | 1.000 | 0.800 |

No misses at 5.

Route misses (7):

| Item | Expected | Predicted | Reasons |
|---|---|---|---|
| `company-test-08` | docs | both | table chunk at rank 3 |
| `company-test-14` | docs | both | table chunk at rank 2 |
| `company-test-24` | both | table | strong aggregate 'how many'; table chunk at rank 2 |
| `company-test-27` | docs | both | strong aggregate 'how much' |
| `company-test-28` | docs | both | table chunk at rank 2 |
| `company-test-29` | docs | both | table chunk at rank 3 |
| `company-test-30` | docs | both | strong aggregate 'how many' |

## research / test (hybrid_rerank)

| Category | n | Recall@5 | MRR@10 |
|---|---|---|---|
| factual | 16 | 0.875 | 0.636 |
| multi_hop | 2 | 0.250 | 0.250 |

Missed at 5 (4):
- `research-test-06` top files: 2309.15217v2.pdf, 2309.15217v2.pdf, 2311.09476v2.pdf
- `research-test-07` top files: 2401.05856v1.pdf, 2401.05856v1.pdf, 2401.05856v1.pdf
- `research-test-17` top files: 2311.09476v2.pdf, 2311.09476v2.pdf, 2311.09476v2.pdf
- `research-test-18` top files: 2403.14403v2.pdf, 2310.07554v3.pdf, 2310.07554v3.pdf
