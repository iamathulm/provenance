# Prompt optimization

Run 2026-11-28T07:09:36+00:00 at `1538050af52d`. Objective = mean of faithfulness, citation precision and abstention accuracy per domain, averaged over domains. Top 2 on dev plus the baseline are re-scored on the held-out test split; the winner replaces the baseline only if it leads by ≥ 0.02.

| Prompt | Dev objective | Dev tokens | Test objective |
|---|---|---|---|
| answer.strict_citation | 0.958 | 1225 | 0.969 |
| answer.abstention_first | 0.946 | 1214 | 0.921 |
| answer | 0.938 | 1193 | 0.908 |
| answer.concise | 0.915 | 1169 | – |

Winner on test: `answer.strict_citation` (+0.061 vs baseline); pinned as the new baseline.

## Layout rule (2026-12-09)

`answer.structured` is `answer.strict_citation` with rule 6 replaced: pick the shape that fits (a sentence or two for one fact, a "- " list for several items, a numbered list for steps, a table to compare), no headings, every sentence, item and row ends with its source ids, under 180 words. The answer token limit went from 450 to 700 so a table is not cut off.

It was scored on the same 10 dev and 10 test items per domain as the pinned prompt, and kept because the gates held: abstention recall and injections blocked unchanged (1.00), false abstentions 0.00, citation precision 1.00, sentence coverage not lower by more than 0.02 on dev, and faithfulness not lower by more than 0.05 (research test 1.00 → 0.95, company unchanged at 0.82). See `eval/reports/answers-*.md` and `docs/eval-report.md`. Prompt text changes the cassette keys, so the answer cassettes were re-recorded.

**Limit of this evidence:** Most golden questions ask for one fact, so the recorded answers are mostly prose: of the 23 answered items, 2 are lists and none is a table. These scores show that the layout rule did not hurt prose answers; they do not measure how faithful list or table answers are. That rests on the verifier's unit tests and on live checks until the golden set gains structured questions (which would change which items a 10-item run picks, so it is a re-baseline, not a quiet addition).
