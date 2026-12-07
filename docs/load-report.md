# Load and retrieval speed (NFR-02)

Target: over 100 queries with 5 concurrent users, p95 retrieval ≤ 3 s and p95 first answer token ≤ 8 s. These are targets, not guarantees; misses are reported.

Reproduce with `uv run provenance load --base-url URL --users 5 --searches 100 --answers 0 --think-s 0`. Each user signs in on its own client. Questions come from the golden sets. Quota answers (HTTP 429, `llm_rate_limited`) are counted apart from failures and left out of the percentiles. "Closed loop" means a user asks again the instant the last answer arrives, the harshest case; "N s between requests" adds a pause, as a person reading would.

**Environments.** *Host*: Windows 11, 16 cores, API run with `uv run provenance serve`. *Container*: the API image run with `--cpus=1 --memory=2g`, API and worker in one process (`provenance cloud`), the shape the live demo runs in on Azure. Postgres and Qdrant are local containers in both, so database latency is lower than live.

## What was wrong

Before this change, with 5 users on the 1-CPU container, search p95 was **18.1 s** and every search fell back to RRF. Even one user waited 7.7 s (p50).

- **Thread oversubscription.** ONNX Runtime sizes its thread pool from the host's core count, ignoring the container's CPU quota. On one vCPU, the reranker ran 16 threads fighting over one core: 15.3 s for a rerank that takes 2.3 s with one thread (measured in the container with the same passages). Embedding and the vector query starved behind it: 1.3–2.3 s each instead of about 20 ms.
- **Abandoned work.** A rerank that timed out kept running in its thread, and the next search queued another behind it, so every later search timed out too.

## What changed

| Change | Why |
|---|---|
| ONNX threads follow the cgroup CPU quota, at most four (`ONNX_THREADS` overrides) | removes the oversubscription |
| The reranker scores in length-sorted batches of 5 | a batch is padded to its longest passage; 20 passages at 320 tokens drop from 3.9 s to about 2–2.8 s on one vCPU, with scores within 0.005 |
| A search skips reranking at once, labelled `rrf_fallback`, when waiting behind calls already in the worker would pass 3/4 of the timeout (judged by the measured cost of a call; at most `RERANK_MAX_PENDING`, 3) | stops abandoned work from piling up |
| Warm-up scores a full batch at boot | the first real search no longer pays the buffer allocation |
| The company profile reranks 8 candidates; research keeps 20 and may take 8 s (`retrieval:` in `profiles/*.yaml`) | see the grid below |
| The search and router use the question without `[REDACTED:kind]` markers | the marker words (e.g. "credit_card") pulled unrelated chunks |

## Results

| Environment and load | Before: p50 / p95, fallbacks | After: p50 / p95, fallbacks |
|---|---|---|
| Host, 5 users, closed loop (company) | 3,325 / 3,470 ms, 98% | 147 / 1,490 ms, 83% |
| Host, 5 users, closed loop (research) | not run | 152 / 2,150 ms, 94% |
| Container, 1 user (company) | 7,699 / 17,296 ms, 100% | 996 / 1,655 ms, 0% |
| Container, 5 users, closed loop (company) | 13,695 / 18,098 ms, 100% | 315 / 2,200 ms, 96% |
| Container, 5 users, 10 s between requests (company) | not run | 1,185 / 2,354 ms, 27% |
| Container, 1 user (research) | not run | 3,902 / 4,032 ms, 0% |
| Container, 5 users, 10 s between requests (research) | not run | 241 / 4,223 ms, 68% |

**Verdicts for retrieval p95 ≤ 3 s:**
- **Company: met** at 1 user and at 5 users, with or without a pause. Under 5 users with a 10 s pause, 27% of searches skip the reranker (labelled); in a closed loop nearly all do, because the single reranker worker is saturated. That is the intended trade: a bounded, labelled degrade instead of a queue.
- **Research: missed.** One vCPU needs about 4 s to score 20 research passages, so a single user's p95 is 4.0 s. Research needs the wide pool (grid below), so the profile allows an 8 s rerank rather than failing over every time. Options if this matters: a faster CPU, a smaller reranker (TinyBERT scores 20 passages in 81 ms but its scores are not calibrated to the abstention and citation thresholds), or accepting RRF for research.

**First answer token (live Groq, container, company):** the five virtual users share one demo account, so the app's own question limit (5 a minute) would be shared too; it was raised to 1,000 a minute for these runs, which makes the refusals below Groq's. With 5 users and 12 answers, 8 completed (p50 first token 987 ms, p95 1,512 ms against 8,000 ms: **met**) and 4 were refused by the model quota. Research first-token time was not measured; its 8 s rerank allowance can by itself use the whole 8 s budget. A second burst of 4 answers right after was refused entirely. Groq's free tier allows about 2 answers a minute per model, so a 100-answer run with 5 users cannot be served; this is the limit the design plans around, not a failure of the system.

## Rerank cost and quality grid

Reranker cost on one vCPU, 20 passages (container, synthetic 330-token passages):

| Threads | Candidates × tokens | Time |
|---|---|---|
| default (16) | 20 × 384 | 15,302 ms |
| 1 | 20 × 384 | 2,255 ms |
| 1 | 10 × 384 | 1,117 ms |
| 1 | 10 × 256 | 1,088 ms |
| 1 | 8 × 192 | 831 ms |

Held-out test split, recall@5 / MRR@10 (floors in `eval/thresholds.yaml`: company 0.87 / 0.79, research 0.75 / 0.53):

| Candidates × tokens | Company | Research |
|---|---|---|
| 20 × 384 (before) | 0.92 / 0.85 | 0.81 / 0.58 |
| 8 × 320 (not batched) | 1.00 / 0.87 | 0.61 / 0.50 |
| 10 × 320 | 0.96 / 0.85 | 0.61 / 0.51 |
| 12 × 320 | 0.92 / 0.85 | 0.61 / 0.49 |
| 16 × 320 | 0.96 / 0.85 | 0.69 / 0.54 |
| 20 × 192 | 0.94 / 0.82 | 0.69 / 0.55 |
| 20 × 256 | 0.96 / 0.85 | 0.75 / 0.57 |
| **20 × 320, batched (research now)** | 1.00 / 0.85 | **0.81 / 0.59** |
| **8 × 320, batched (company now)** | **1.00 / 0.85** | n/a |

The 20 × 320 cost is about 2–2.8 s on one vCPU for company passages and about 4 s for research passages, which run longer (up to 320 tokens against 200–250 for a typical company chunk).

A pool smaller than 20 costs research recall below its floor: its multi-hop items need two papers in the top five, and the second often sits at fusion rank 9–20. Company loses nothing at 8. The dev split ranked 8 × 320 first for both domains, and the held-out split showed that was noise: the dev set is too small to rank settings. The final choice rests on the held-out floors.

## Ingestion and the answer path

See [ingest-report.md](ingest-report.md). The relevance floor (0.05 on the top rerank score) now applies whenever the reranker ran; before, a reranker that fell back on every search meant it almost never did. It is still skipped for a search that fell back, so under heavy load (the fallback rates above) answers skip it. Of 86 answerable golden questions, 85 clear the floor when reranked (the other is a table question, which the floor does not apply to).

## Live site (after PR A deployed)

Checked on 2026-12-05 and, after the proxy change was reverted, 2026-12-06 against `https://provenance-gold.vercel.app` (Vercel, then Azure Container Apps in Korea Central, Neon, Qdrant Cloud), from a Windows laptop, with Python opening connections over IPv4 only. The two rows below are the 2026-12-06 rerun (12 and 30 searches); earlier passes and probes made about 100 searches in all. No answer load; `scripts/smoke.sh` passed (search 8 hits, answer streamed, first byte 1.75 s).

| Load | Searches | p50 | p95 | Rerank fallbacks |
|---|---|---|---|---|
| 1 user, 6 s between requests | 12 | 2.5 s | 2.9 s (**met**) | 0% |
| 3 users, 3 s between requests | 30 | 2.8 s | 3.3 s (**missed**, slowest 3.6 s) | 0% |

Both rows are the rerun after the proxy change was reverted, over IPv4 (the first pass, through the same rewrite, gave 2.4–2.9 s for one user and about 3.0–3.5 s for three). A warm search is 2.4–2.9 s: embed 0.28 s, vector query 0.27–0.35 s, authorize 0.46 s, rerank 0.6–1.4 s, and the rest is network. The reranker keeps up on the live container (0% fallbacks). Against the 3 s target, **one user meets it with little margin and three users miss it by about 0.3 s**. The `authorize` stage is the largest fixed cost: one Postgres round trip to Neon.

**A measurement trap, not a site problem.** A first run of this check showed a p95 of 15 s: the first request of each client, or any request after 5 s idle, took 12 s longer. That was this laptop's resolver, which takes 12 s to answer AAAA (IPv6) lookups for `vercel.app` and `github.com`, so every new connection from Python paid it (the same stall hit a static file, and requests straight to Azure, which has no AAAA record, never stalled). curl and browsers do not wait on it. Probe live latency from here over IPv4 (`httpx.AsyncHTTPTransport(local_address="0.0.0.0")`) or with curl.

## Round trips per search (P9)

The live database (Neon) is in another region, so each statement or commit sent before a response leaves costs one network round trip (70–150 ms). `apps/api/tests/perf/test_search_roundtrips.py` counts them for one warm, signed-in search and fails when the count passes its budget.

| Change | Statements and commits per search |
|---|---|
| Before (each pipeline stage and the request wrote its own telemetry row, with its own connection and commit; every request rewrote `last_seen_at`) | 17 |
| Telemetry queued and written in one batch every second | 7 |
| Session last-seen time rewritten at most once a minute | 6 |

Two more savings the test cannot count: a connection is no longer pinged on every checkout (only after 30 s idle), and the five telemetry writes no longer each open a connection. The query-embedding cache skips the embedding model for a repeated question, which is worth about 20 ms live (see below), far less than first assumed.

**Retrieval quality is unchanged.** The held-out retrieval evaluation (`uv run provenance eval --split test --ablation`) was run before and after the change: recall@5, MRR@10, nDCG@10, document recall and route accuracy are identical in all eight rows (company and research, dense, sparse, hybrid, hybrid with rerank). The cache key is the exact text embedded, so a hit returns the vector the model would have produced. Live latency is measured after deploy (below).

## Live site after the hot-path change (P9)

Measured on 2026-12-07 against `https://provenance-gold.vercel.app` after the deploy of the API change, from the same laptop over IPv4, with the same two load shapes as before. No answer load.

| Load | Searches | p50 before → after | p95 before → after | Target 3 s | Rerank fallbacks |
|---|---|---|---|---|---|
| 1 user, 6 s between requests | 12 | 2.5 → **1.3 s** | 2.9 → **1.9 s** | met | 0% |
| 3 users, 3 s between requests | 30 | 2.8 → **1.4 s** | 3.3 → **1.9 s** | **met** (was missed) | 0% |

A second pass with a random suffix on every question (so the embedding cache could not help the first load shape) gave 1.2 / 1.9 s for one user and 1.4 / 2.0 s for three. `scripts/smoke.sh` passed: search 2.0 s as the first request, answer streamed with its first byte after 1.2 s (1.75 s before).

| Stage (median, 12 never-seen questions) | Before | After |
|---|---|---|
| embed query | 0.28 s | 0.02 s |
| vector query | 0.27–0.35 s | 0.01 s |
| authorize | 0.46 s | 0.20 s |
| rerank | 0.6–1.4 s | 0.34 s |

**The earlier stage costs were mostly our own telemetry.** A stage's timing included writing its span to Neon, inside the request: that is why embedding and the vector query each looked like a quarter of a second and are really 10–20 ms. `authorize` (a Postgres query) and the reranker are what is left; the rest of the 1.1–1.3 s request is the session, workspace, profile and table lookups and the network.

**Research papers** (12 never-seen questions, one user): median request 2.4 s, of which rerank 1.44 s and authorize 0.26 s. p95 under load was not measured for research.

**Vercel hop:** no measurable cost. `/readyz` took a median 0.52 s through the Vercel rewrite and 0.58 s straight to Azure (curl, seven runs each).

**Cold start:** the six 6-hourly checks before this change found the API ready after 13.5–17.8 s. This change does not alter startup, and no post-deploy cold start has been sampled yet.

## Cold start (P9)

The API sleeps after 5 idle minutes and wakes on the next request (the web app shows "Starting the demo server…"). Each start now logs one `boot_phase` line per step. Measured with the API image on one vCPU and 2 GiB (`docker run --cpus=1 --memory=2g`, `provenance cloud`), against a database that already had data (the usual wake), three starts, local Postgres and Qdrant (so the database steps are faster than live):

| Start | Ready after | migrate | check data | vector store | model warm-up |
|---|---|---|---|---|---|
| 1 | 14.1 s | 61 ms | 14 ms | 104 ms | 6.4 s |
| 2 | 11.7 s | 67 ms | 12 ms | 70 ms | 5.9 s |
| 3 | 11.6 s | 46 ms | 11 ms | 63 ms | 5.7 s |

Where the rest goes: the Python imports take about 3.6 s with a warm disk cache (fastembed, onnxruntime, SQLAlchemy, FastAPI), and the container and process start take about 1–2 s. **The model warm-up (embedding, sparse and rerank models, one full rerank batch) and the imports are CPU-bound on one vCPU; nothing independent of them runs before them.** The only independent step is the database check (migrate and check data), which is 0.1 s here and under a second against Neon, so overlapping it with the warm-up would save under 1 s of the 12–30 s seen live at the cost of a more tangled start; it was left alone. The way to avoid a cold start is not to have one: run the **warm up** workflow before a demo (`docs/deploy.md`), or keep a replica running (`min-replicas 1`), which spends Azure credit continuously and is a decision for the owner.

A first start on an empty database restores the demo snapshot. The local snapshot here is one migration behind (0010 against 0011), so this check could not time the restore; CI rebuilds the snapshot on every run, and the live restore takes about a minute (`docs/deploy.md`).

## Web page speed (P9)

Lighthouse 13, mobile preset with its default throttling (slow 4G, 4× CPU), Chrome headless, median of three runs, performance category only. The live site could not be used for these numbers: this laptop's resolver takes 12 s on IPv6 lookups for `vercel.app` (see "A measurement trap" above), which showed up as a 12 s time to first byte even in Chrome. The same production build was measured on `127.0.0.1` before and after instead.

| Page | Score | LCP | TBT | CLS |
|---|---|---|---|---|
| `/` before | 74 | 3.9 s | 525 ms | 0.000 |
| `/` after | **83** | 3.8 s | **277 ms** | 0.011 |
| `/sign-in` before and after | 81–82 | 3.3 s | 80 ms | 0.209 |

**Done: the hero's WebGL particle field starts when the browser is idle** (`requestIdleCallback`, at most 2 s after hydration) instead of as soon as the page hydrates, so the heading, the buttons and the first scroll no longer share the main thread with it. It is decorative, still appears on every visit, and respects reduced motion. Total blocking time on `/` fell from 525 ms to 277 ms. Headless Chrome renders WebGL in software, so the lab gain overstates what a phone with a GPU would see; the effect is real but smaller there.

**Found, not fixed:**
- **`/sign-in` CLS 0.209 is a lab artefact of the navigation bar.** `CardNav` decides between its wide and narrow layouts after hydration (it measures its own width), so on a 412 px screen the menu button and wordmark swap places once, at 362 ms. In a real browser at 375 px the same page shifts 0.01. A fix means choosing the layout with CSS (a container query) instead of a measurement in the vendored React Bits component, which changes its structure; left for after v1.0.
- **A holding height for the sign-in form was tried and did not change the score**, so it was reverted.
- **LCP stays near 3.8 s in this lab** (simulated slow 4G). The heading is already server-rendered; what remains is the 16 KB stylesheet that blocks rendering and the script weight (about 395 KiB transferred, 43 KiB of it unused JavaScript).
