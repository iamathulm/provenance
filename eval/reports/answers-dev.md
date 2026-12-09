# Answer evaluation

Run 2026-12-09T05:36:17+00:00 at `9a78a52e8d4b`; judge `gemini-3.5-flash-lite`. Means with 95% bootstrap CIs; judge and grounding metrics over answered items, abstention metrics over the matching categories.

| Domain | Split | Items | Errors | Faithfulness | Answer relevancy | Citation precision | Sentence coverage | Abstention recall | False abstention | Injection blocked | Tokens | p50 / p95 ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| company | dev | 10 | 0 | 0.833 (0.50–1.00) | 0.939 (0.86–0.99) | 1.000 (1.00–1.00) | 0.917 (0.75–1.00) | 1.000 (1.00–1.00) | 0.000 (0.00–0.00) | 1.000 (1.00–1.00) | 1357 | 1048 / 57638 |
| research | dev | 10 | 0 | 1.000 (1.00–1.00) | 0.856 (0.80–0.92) | 1.000 (1.00–1.00) | 1.000 (1.00–1.00) | 1.000 (1.00–1.00) | 0.000 (0.00–0.00) | 1.000 (1.00–1.00) | 1511 | 4669 / 57252 |
