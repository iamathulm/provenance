# Answer evaluation

Run 2026-12-12T12:58:25+00:00 at `3176b323bdd3`; judge `gemini-3.5-flash-lite`. Means with 95% bootstrap CIs; judge and grounding metrics over answered items, abstention metrics over the matching categories.

| Domain | Split | Items | Errors | Faithfulness | Answer relevancy | Citation precision | Sentence coverage | Abstention recall | False abstention | Injection blocked | Tokens | p50 / p95 ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| company | dev | 10 | 0 | 0.833 (0.50–1.00) | 0.926 (0.82–0.99) | 1.000 (1.00–1.00) | 0.917 (0.75–1.00) | 1.000 (1.00–1.00) | 0.000 (0.00–0.00) | 1.000 (1.00–1.00) | 1348 | 914 / 58940 |
| research | dev | 10 | 0 | 1.000 (1.00–1.00) | 0.856 (0.80–0.92) | 1.000 (1.00–1.00) | 1.000 (1.00–1.00) | 1.000 (1.00–1.00) | 0.000 (0.00–0.00) | 1.000 (1.00–1.00) | 1511 | 2393 / 58426 |
