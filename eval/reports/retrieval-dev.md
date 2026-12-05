# Retrieval evaluation

Run 2026-12-05T15:04:21+00:00 at `a36aad845761`; models: dense `BAAI/bge-small-en-v1.5`, sparse `Qdrant/bm25`, reranker `ms-marco-MiniLM-L-12-v2`. Means with 95% bootstrap CIs; ranking metrics over answerable items only.

| Domain | Split | Mode | Recall@5 | MRR@10 | nDCG@10 | Doc recall@5 | Route acc. | p50 / p95 ms | Rerank fallbacks |
|---|---|---|---|---|---|---|---|---|---|
| company | dev | dense | 0.900 (0.78–1.00) | 0.783 (0.65–0.91) | 0.823 (0.73–0.92) | 0.980 (0.94–1.00) | 0.636 (0.48–0.79) | 37 / 51 | – |
| company | dev | sparse | 0.880 (0.76–1.00) | 0.825 (0.69–0.94) | 0.854 (0.74–0.95) | 1.000 (1.00–1.00) | 0.818 (0.70–0.94) | 14 / 18 | – |
| company | dev | hybrid | 0.960 (0.88–1.00) | 0.842 (0.72–0.95) | 0.880 (0.79–0.96) | 1.000 (1.00–1.00) | 0.758 (0.61–0.91) | 44 / 57 | – |
| company | dev | hybrid_rerank | 0.960 (0.88–1.00) | 0.863 (0.74–0.96) | 0.888 (0.78–0.97) | 1.000 (1.00–1.00) | 0.879 (0.76–0.97) | 705 / 1018 | 0/33 |
| research | dev | dense | 0.583 (0.36–0.81) | 0.513 (0.33–0.71) | 0.560 (0.40–0.74) | 0.944 (0.86–1.00) | 1.000 (1.00–1.00) | 48 / 59 | – |
| research | dev | sparse | 0.778 (0.56–0.94) | 0.612 (0.42–0.79) | 0.678 (0.52–0.83) | 0.972 (0.92–1.00) | 1.000 (1.00–1.00) | 20 / 23 | – |
| research | dev | hybrid | 0.833 (0.67–1.00) | 0.582 (0.39–0.77) | 0.653 (0.49–0.81) | 0.972 (0.92–1.00) | 1.000 (1.00–1.00) | 43 / 51 | – |
| research | dev | hybrid_rerank | 0.806 (0.61–0.94) | 0.634 (0.45–0.81) | 0.692 (0.53–0.83) | 0.972 (0.92–1.00) | 1.000 (1.00–1.00) | 2118 / 3140 | 9/26 |

## company / dev (hybrid_rerank)

| Category | n | Recall@5 | MRR@10 |
|---|---|---|---|
| factual | 18 | 0.944 | 0.838 |
| multi_hop | 3 | 1.000 | 1.000 |
| table | 4 | 1.000 | 0.875 |

Missed at 5 (1):
- `company-dev-13` top files: q3-2026-business-review.pptx, employee-handbook.pdf, travel-and-expense-policy.pdf

Route misses (4):

| Item | Expected | Predicted | Reasons |
|---|---|---|---|
| `company-dev-02` | docs | both | table chunk at rank 2 |
| `company-dev-05` | docs | both | strong aggregate 'how many' |
| `company-dev-09` | docs | both | strong aggregate 'how many' |
| `company-dev-23` | docs | both | strong aggregate 'how many' |

## research / dev (hybrid_rerank)

| Category | n | Recall@5 | MRR@10 |
|---|---|---|---|
| factual | 16 | 0.875 | 0.644 |
| multi_hop | 2 | 0.250 | 0.556 |

Missed at 5 (4):
- `research-dev-06` top files: 2311.09476v2.pdf, 2309.15217v2.pdf, 2309.15217v2.pdf
- `research-dev-15` top files: 2403.14403v2.pdf, 2403.14403v2.pdf, 2403.14403v2.pdf
- `research-dev-17` top files: 2311.09476v2.pdf, 2311.09476v2.pdf, 2311.09476v2.pdf
- `research-dev-18` top files: 2212.03533v2.pdf, 2402.03216v5.pdf, 2212.03533v2.pdf
