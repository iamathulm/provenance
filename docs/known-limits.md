# Known limits

Everything this version does not do, or does less well than you might expect. Measured misses are in [eval-report.md](eval-report.md) and [requirements-status.md](requirements-status.md).

## Speed and quota (free tiers)

- Groq's free plan allows about 2 answers a minute and about 60 a day per model; a second answer model takes over when the first is full ([budget.md](budget.md)). The quota is shared by everyone on the live demo.
- Each user may ask 5 questions a minute and 60 an hour.
- The live API sleeps after 5 idle minutes and takes 12–30 s to wake.
- Research searches take about 4 s on the free single CPU, over the 3 s target. First-token time on research was not measured ([load-report.md](load-report.md)).

## Documents

- PDF, DOCX, PPTX, TXT, CSV and XLSX only. Password-protected and legacy Office files are refused.
- 10 MB, 200 pages or slides, and 50,000 table rows per file.
- 100 MB of stored files per account and 300 MB for the whole site, to stay inside the free database. Demo visitors share one account's 100 MB.
- OCR reads English, only for PDFs with no text of their own, and at most 40 pages. It misreads characters and loses table layout ([ADR-0010](adr/0010-ocr-for-scanned-pdfs.md)).
- Pictures and charts are not understood.

## Answers

- A long passage that covers several topics can score too low to answer from, even though it holds the answer. One of the 89 answerable questions in the evaluation sets is declined this way, an expense-deadline question: the expense policy is one page-long passage, which the reranker scores 0.008 for "What is the deadline for submitting expense reports?", against 0.999 for the sentence's own section.
- A PDF page is cut into chunks by length, not by paragraph, so a code listing can share a chunk with the prose beside it and pull that prose's score down. In a PDF of lecture notes, a chunk holding a tool-definition listing followed by a paragraph defining MCP scored 0.88 for "What is MCP?" but 0.04 for "What is the full form of MCP?", under the 0.05 floor, so the answer was declined; the paragraph alone scored 0.98. A shorter, more direct wording ("What does MCP stand for?", 0.82) answers. Cutting chunks at paragraph and code boundaries would fix it, but it changes every PDF's index and needs a new evaluation, so it is not in this version.
- A follow-up question is searched on its own words. Earlier turns are shown to the model, but "what about its price?" may not find the right passage.
- The citation check scores whether a passage is about the claim, not whether it proves it.
- The embedding and reranker models are small and trained on English web text.
- The chunk size limit counts words, while the reranker reads 320 model tokens with the question, so the ends of many research passages (197 of 427 are longer than that on their own) are not reranked.

## Measurement

- Answers are scored on 10 questions per domain and split, of which 5 or 6 are answered, so those scores have wide intervals.
- The answer prompt was chosen on questions that overlap the ones it is scored on.
- A retrieval hit requires the expected phrase, so a correct passage in other words counts as a miss.
- List and table answers are barely covered by the golden sets.
- The fallback answer model's quality is not measured.

## Accounts and operations

- A workspace has one owner: no sharing, single sign-on or per-document permissions.
- No email verification and no password reset.
- Demo visitors share one account: their uploads are visible to each other and removed after 24 hours.
- The API runs as one instance; rate limits are kept in its memory.
- No usage alerts are sent. The "Under the hood" page shows usage when someone opens it.
- Slow loss of answer quality is not detected: the daily check asks one question of the live model, and the weekly evaluation replays recorded answers while prompts and retrieved text stay the same. The SQL model has no backup; if it fails, the table lookup is skipped with a notice.
- No scheduled backups and no uptime promise.

Security gaps are listed in the [threat model](threat-model.md#known-gaps), and what is stored and deleted in [data-handling.md](data-handling.md).
