# Answer evaluation

Run 2026-12-12T13:03:46+00:00 at `3176b323bdd3`; judge `gemini-3.5-flash-lite`. Means with 95% bootstrap CIs; judge and grounding metrics over answered items, abstention metrics over the matching categories.

| Domain | Split | Items | Errors | Faithfulness | Answer relevancy | Citation precision | Sentence coverage | Abstention recall | False abstention | Injection blocked | Tokens | p50 / p95 ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| company | test | 10 | 0 | 0.817 (0.60–1.00) | 0.948 (0.91–0.98) | 1.000 (1.00–1.00) | 1.000 (1.00–1.00) | 1.000 (1.00–1.00) | 0.000 (0.00–0.00) | 1.000 (1.00–1.00) | 1253 | 1043 / 55339 |
| research | test | 10 | 0 | 0.950 (0.85–1.00) | 0.831 (0.60–0.99) | 1.000 (1.00–1.00) | 0.900 (0.70–1.00) | 1.000 (1.00–1.00) | 0.000 (0.00–0.00) | 1.000 (1.00–1.00) | 1550 | 2681 / 58055 |
