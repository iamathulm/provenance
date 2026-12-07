"""`provenance` command line: operational tasks run outside the web process."""

import argparse
import asyncio
import signal
import sys
import time
from collections.abc import Coroutine, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, TextIO, get_args

import httpx
from alembic import command
from alembic.config import Config

from provenance.api.openapi_export import WEB_OPENAPI, export_openapi, render_openapi
from provenance.core.config import REPO_ROOT, get_settings
from provenance.db.engine import create_engine_from_settings, session_factory
from provenance.demo import company_corpus, research_corpus
from provenance.demo.snapshot import (
    SNAPSHOT_DIR,
    SnapshotMismatchError,
    export_snapshot,
    has_users,
    restore_snapshot,
)
from provenance.evaluation.answers import AnswerReport, evaluate_answers
from provenance.evaluation.golden import Domain, Split, load_golden
from provenance.evaluation.guardrail_eval import (
    Classifier,
    PromptGuardClassifier,
    evaluate_guardrails,
    guardrails_json,
    guardrails_markdown,
    labeled_questions,
    local_classifier,
)
from provenance.evaluation.ingest_bench import (
    render_ingest_report,
    run_ingest_bench,
    summarize_ingest,
)
from provenance.evaluation.load import ReportMeta, render_report, run_load, summarize
from provenance.evaluation.optimize import (
    objective,
    optimization_json,
    optimization_markdown,
    optimize,
    pin_winner,
)
from provenance.evaluation.report import (
    answers_json,
    answers_markdown,
    check_sql_threshold,
    check_thresholds,
    load_thresholds,
    run_metadata,
    sql_json,
    sql_markdown,
    to_json,
    to_markdown,
)
from provenance.evaluation.retrieval import NullRecorder, RetrievalReport, evaluate
from provenance.evaluation.runner import eval_runtime, write_report
from provenance.evaluation.sql_eval import evaluate_sql
from provenance.generation.prompts import Prompt
from provenance.ingest.runtime import build_worker
from provenance.observability.boot import boot_phase
from provenance.observability.logging import configure_logging
from provenance.profiles.loader import load_profiles
from provenance.retrieval.embeddings import FastEmbedder
from provenance.retrieval.index import ChunkIndex, connect_qdrant
from provenance.retrieval.rerank import FlashRanker
from provenance.retrieval.search import SEARCH_MODES, Searcher, SearchMode
from provenance.retrieval.warmup import warm_models
from provenance.seed import seed_demo, upload_corpus

ALEMBIC_INI = Path(__file__).resolve().parents[2] / "alembic.ini"
COMPANY_SOURCE = REPO_ROOT / "data" / "company" / "source"
COMPANY_FILES = REPO_ROOT / "data" / "company" / "files"
RESEARCH_MANIFEST = REPO_ROOT / "data" / "research" / "manifest.yaml"
RESEARCH_FILES = REPO_ROOT / "data" / "research" / "files"
PROMPT_GUARD_CASSETTES = REPO_ROOT / "eval" / "cassettes" / "prompt_guard"


def _run[T](coroutine: Coroutine[Any, Any, T]) -> T:
    # psycopg's async driver needs a selector event loop (Windows defaults to Proactor).
    return asyncio.run(coroutine, loop_factory=asyncio.SelectorEventLoop)


def _print_report(text: str, stream: TextIO | None = None) -> None:
    """Print a report; characters a legacy console cannot encode (e.g. cp1252) become '?'."""
    out = stream or sys.stdout
    encoding = out.encoding or "utf-8"
    out.write(text.encode(encoding, errors="replace").decode(encoding) + "\n")


def _say(message: str) -> None:
    print(message, file=sys.stderr)


def _migrate() -> None:
    config = Config(str(ALEMBIC_INI))
    config.set_main_option("sqlalchemy.url", get_settings().database_url)
    command.upgrade(config, "head")


async def _worker(*, until_idle: bool) -> None:
    settings = get_settings()
    engine = create_engine_from_settings(settings)
    qdrant = connect_qdrant(settings)
    try:
        worker = await build_worker(settings, session_factory(engine), qdrant)
        if until_idle:
            await worker.run_until_idle()
            return
        stop = asyncio.Event()
        for signum in (signal.SIGINT, signal.SIGTERM):
            signal.signal(signum, lambda *_: stop.set())
        await worker.run(stop)
    finally:
        await qdrant.close()
        await engine.dispose()


def _bootstrap() -> None:
    """Container start: migrate, then restore the demo snapshot into an empty database.

    Without a usable snapshot an empty database is seeded and indexed from the corpora instead
    (minutes, not seconds); a database that already has users is left alone.
    """
    with boot_phase("migrate"):
        _migrate()
    settings = get_settings()
    with boot_phase("check_data"):
        populated = has_users(settings)
    if populated:
        _say("bootstrap: data present, nothing to restore or seed")
        return
    manifest = SNAPSHOT_DIR / "manifest.json"
    if manifest.exists():
        try:
            with boot_phase("restore_snapshot"):
                restored = restore_snapshot(settings, SNAPSHOT_DIR)
        except SnapshotMismatchError as error:
            _say(f"bootstrap: {error}; seeding from the corpora instead")
        else:
            _say(
                "bootstrap: demo snapshot restored"
                if restored
                else "bootstrap: data present, snapshot skipped"
            )
            return
    else:
        _say("bootstrap: no demo snapshot in this image")
    _run(_seed_demo(with_corpora=True))


async def _seed_demo(*, with_corpora: bool) -> None:
    settings = get_settings()
    engine = create_engine_from_settings(settings)
    factory = session_factory(engine)
    try:
        await seed_demo(factory)
        if not with_corpora:
            return
        research = research_corpus.fetch(RESEARCH_MANIFEST, RESEARCH_FILES)
        company = sorted(COMPANY_FILES.iterdir())
        queued = await upload_corpus(factory, settings, "Company KB", company)
        queued += await upload_corpus(factory, settings, "Research Papers", research)
        _say(f"queued {queued} documents; indexing...")
        started = time.perf_counter()
        qdrant = connect_qdrant(settings)
        try:
            worker = await build_worker(settings, factory, qdrant)
            processed = await worker.run_until_idle()
        finally:
            await qdrant.close()
        _say(f"indexed {processed} jobs in {time.perf_counter() - started:.1f}s")
    finally:
        await engine.dispose()


async def _eval(
    domains: list[Domain],
    split: Split,
    modes: list[SearchMode],
    out: Path | None,
    check: Path | None,
) -> int:
    settings = get_settings()
    engine = create_engine_from_settings(settings)
    factory = session_factory(engine)
    qdrant = connect_qdrant(settings)
    index = ChunkIndex(qdrant, settings.qdrant_collection, settings.embedding_dimension)
    searcher = Searcher(
        FastEmbedder(settings),
        index,
        FlashRanker(settings),
        NullRecorder(),
        settings,
        load_profiles(settings.profiles_dir),
    )
    golden_sets = [load_golden(domain, split) for domain in domains]
    reports: list[RetrievalReport] = []
    try:
        for golden in golden_sets:
            for mode in modes:
                report = await evaluate(factory, searcher, golden, mode)
                recall = report.metrics["recall_at_5"].mean
                _say(f"{golden.domain}/{split} {mode}: recall@5 {recall:.3f}")
                reports.append(report)
    finally:
        await qdrant.close()
        await engine.dispose()
    metadata = run_metadata(golden_sets, settings)
    markdown = to_markdown(reports, metadata)
    _print_report(markdown)
    if out is not None:
        out.mkdir(parents=True, exist_ok=True)
        write_report(out, f"retrieval-{split}", to_json(reports, metadata), markdown)
    if check is None:
        return 0
    failures = check_thresholds(reports, load_thresholds(check))
    for failure in failures:
        _say(f"gate failed: {failure}")
    return 1 if failures else 0


async def _eval_answers(
    domains: list[Domain], split: Split, limit: int | None, use_judge: bool, out: Path | None
) -> int:
    settings = get_settings()
    async with eval_runtime(settings, use_judge=use_judge) as runtime:
        if not runtime.recording:
            _say("no GROQ_API_KEY: answering only from recorded cassettes")
        answerer = runtime.answerer()
        reports = []
        golden_sets = [load_golden(domain, split) for domain in domains]
        for golden in golden_sets:
            report = await evaluate_answers(
                runtime.sessions, answerer, golden, limit, runtime.judge
            )
            _say(f"{golden.domain}/{split}: {len(report.items)} items, {report.errors} errors")
            reports.append(report)
    metadata = run_metadata(golden_sets, settings) | {
        "answer_models": settings.answer_models,
        "judge": runtime.judge.model if runtime.judge is not None else None,
        "limit": limit,
    }
    markdown = answers_markdown(reports, metadata)
    _print_report(markdown)
    if out is not None:
        write_report(out, f"answers-{split}", answers_json(reports, metadata), markdown)
    return 0


async def _eval_sql(
    domains: list[Domain], split: Split, out: Path | None, check: Path | None
) -> int:
    settings = get_settings()
    async with eval_runtime(settings, use_judge=False) as runtime:
        if not runtime.recording:
            _say("no GROQ_API_KEY: generating SQL only from recorded cassettes")
        golden_sets = [load_golden(domain, split) for domain in domains]
        reports = []
        for golden in golden_sets:
            report = await evaluate_sql(runtime.sessions, runtime.llm, runtime.settings, golden)
            accuracy = report.metrics["execution_accuracy"].mean
            _say(f"{golden.domain}/{split}: {len(report.items)} items, accuracy {accuracy:.3f}")
            reports.append(report)
    metadata = run_metadata(golden_sets, settings) | {"sql_model": settings.sql_model}
    markdown = sql_markdown(reports, metadata)
    _print_report(markdown)
    if out is not None:
        write_report(out, f"sql-{split}", sql_json(reports, metadata), markdown)
    if check is None:
        return 0
    failures = check_sql_threshold(reports, load_thresholds(check))
    for failure in failures:
        _say(f"gate failed: {failure}")
    return 1 if failures else 0


async def _eval_guardrails(out: Path | None) -> int:
    settings = get_settings()
    key = settings.groq_api_key.get_secret_value() if settings.groq_api_key else None
    async with httpx.AsyncClient(base_url=settings.groq_base_url) as http:
        prompt_guard = PromptGuardClassifier(http, key, PROMPT_GUARD_CASSETTES)
        classifiers: dict[str, Classifier] = {
            "local": local_classifier,
            "prompt_guard": prompt_guard,
        }
        report = await evaluate_guardrails(labeled_questions(), classifiers)
    metadata = {"created_at": _now(), "git_sha": run_metadata([], settings)["git_sha"]}
    markdown = guardrails_markdown(report, metadata)
    _print_report(markdown)
    if out is not None:
        write_report(out, "guardrails", guardrails_json(report, metadata), markdown)
    return 0


DEFAULT_WORKSPACES: dict[str, str] = {"company": "Company KB", "research": "Research Papers"}


async def _bench_ingest(args: argparse.Namespace) -> None:
    timings = await run_ingest_bench(args.base_url, count=args.count)
    label = args.label or f"{args.count} generated files against {args.base_url}"
    report = render_ingest_report(summarize_ingest(timings), label)
    if args.out:
        args.out.write_text(report, encoding="utf-8")
    _print_report(report)


async def _load(args: argparse.Namespace) -> None:
    domain: Domain = args.domain
    questions = [
        item.question for split in get_args(Split) for item in load_golden(domain, split).items
    ]
    workspace = args.workspace or DEFAULT_WORKSPACES[domain]
    samples = await run_load(
        args.base_url,
        users=args.users,
        searches=args.searches,
        answers=args.answers,
        think_s=args.think_s,
        workspace_name=workspace,
        questions=questions,
    )
    label = args.label or f"{args.users} users against {args.base_url}"
    meta = ReportMeta(args.base_url, args.users, workspace, label)
    report = render_report(summarize(samples), meta)
    if args.out:
        args.out.write_text(report, encoding="utf-8")
    _print_report(report)


async def _optimize(
    dev_limit: int, test_limit: int, pin: bool, out: Path, *, use_judge: bool
) -> int:
    settings = get_settings()
    async with eval_runtime(settings, use_judge=use_judge) as runtime:
        if runtime.judge is None:
            _say("no judge key: the objective uses citation precision and abstention only")

        async def score(prompt: Prompt, split: Split) -> list[AnswerReport]:
            limit = dev_limit if split == "dev" else test_limit
            reports = []
            for domain in get_args(Domain):
                golden = load_golden(domain, split)
                answerer = runtime.answerer(prompt)
                reports.append(
                    await evaluate_answers(runtime.sessions, answerer, golden, limit, runtime.judge)
                )
            _say(f"{prompt.id} on {split}: {objective(reports):.3f}")
            return reports

        result = await optimize(score)
        judge = runtime.judge.model if runtime.judge is not None else None
    metadata = {
        "created_at": _now(),
        "git_sha": run_metadata([], settings)["git_sha"],
        "judge": judge,
        "dev_limit": dev_limit,
        "test_limit": test_limit,
    }
    markdown = optimization_markdown(result, metadata)
    _print_report(markdown)
    write_report(out, "prompt-optimization", optimization_json(result, metadata), markdown)
    (REPO_ROOT / "docs" / "prompt-optimization.md").write_text(
        markdown, encoding="utf-8", newline="\n"
    )
    if pin and result.pin:
        pin_winner(result.winner)
        _say(f"pinned {result.winner} as prompts/answer.yaml")
    return 0


async def _serve(host: str, port: int, *, run_worker: bool = False) -> None:
    import uvicorn

    from provenance.api.app import create_app

    # Serve inside our own selector loop: plain `uvicorn` picks Proactor on Windows, which
    # psycopg's async driver cannot use.
    settings = get_settings().model_copy(update={"run_worker": run_worker})
    config = uvicorn.Config(create_app(settings), host=host, port=port, proxy_headers=True)
    await uvicorn.Server(config).serve()


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="provenance", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("migrate", help="apply database migrations up to head")
    seed = commands.add_parser("seed-demo", help="create demo users and workspaces (idempotent)")
    seed.add_argument(
        "--with-corpora",
        action="store_true",
        help="also upload and index the company and research demo corpora",
    )
    worker = commands.add_parser("worker", help="process ingestion jobs until stopped")
    worker.add_argument(
        "--until-idle", action="store_true", help="exit once no job is ready (seeding, CI)"
    )
    commands.add_parser(
        "warm-models", help="download and load the embedding and reranker models (image build)"
    )
    commands.add_parser(
        "bootstrap", help="migrate, then restore the demo snapshot into an empty database"
    )
    snapshot = commands.add_parser(
        "snapshot-export", help="write the seeded demo database and vectors as a snapshot"
    )
    snapshot.add_argument("--out", type=Path, default=None, help="default: <repo>/snapshot")
    commands.add_parser(
        "build-company-corpus", help="render data/company/source/*.yaml into office files"
    )
    research = commands.add_parser(
        "fetch-research", help="download the pinned CC BY research papers and verify checksums"
    )
    research.add_argument(
        "--refresh", action="store_true", help="re-resolve versions and licenses from arXiv"
    )
    evaluation = commands.add_parser("eval", help="score the system against the golden sets")
    evaluation.add_argument(
        "--suite",
        choices=["retrieval", "answers", "sql", "guardrails"],
        default="retrieval",
        help="retrieval (no model calls), answers (Groq answers, optional RAGAS judge), "
        "sql (text-to-SQL execution accuracy on table items) or "
        "guardrails (local injection rules vs Prompt Guard)",
    )
    evaluation.add_argument(
        "--limit", type=int, help="answers: items per domain, stratified by category"
    )
    evaluation.add_argument(
        "--no-judge", action="store_true", help="answers: skip RAGAS, own metrics only"
    )
    evaluation.add_argument(
        "--domain", choices=[*get_args(Domain), "all"], default="all", help="golden set domain"
    )
    evaluation.add_argument("--split", choices=get_args(Split), default="dev")
    evaluation.add_argument(
        "--ablation", action="store_true", help="score every search mode, not only the default"
    )
    evaluation.add_argument("--out", type=Path, help="write <suite>-<split>.json/.md here")
    evaluation.add_argument(
        "--check", type=Path, help="thresholds YAML; exit 1 if the default mode misses one"
    )
    cloud = commands.add_parser(
        "cloud", help="bootstrap, then serve the API with the ingestion worker in-process"
    )
    cloud.add_argument("--port", type=int, default=8000)
    server = commands.add_parser("serve", help="run the API (selector event loop on Windows)")
    server.add_argument("--host", default="127.0.0.1")
    server.add_argument("--port", type=int, default=8000)
    contract = commands.add_parser(
        "openapi", help="write the OpenAPI document the web client is typed from"
    )
    contract.add_argument("--out", type=Path, default=WEB_OPENAPI)
    contract.add_argument(
        "--check", action="store_true", help="exit 1 if the committed document is out of date"
    )
    optimizer = commands.add_parser(
        "optimize", help="score answer-prompt variants on dev, pick the winner on test"
    )
    optimizer.add_argument("--dev-limit", type=int, default=8, help="dev items per domain")
    optimizer.add_argument("--test-limit", type=int, default=8, help="test items per domain")
    optimizer.add_argument(
        "--pin",
        action="store_true",
        help="write the winner to prompts/answer.yaml if it clears the margin",
    )
    optimizer.add_argument(
        "--no-judge", action="store_true", help="skip RAGAS (record answers now, judge later)"
    )
    optimizer.add_argument("--out", type=Path, default=REPO_ROOT / "eval" / "reports")
    loader = commands.add_parser(
        "load", help="N virtual users search and ask a running API, then print a latency report"
    )
    loader.add_argument("--base-url", default="http://127.0.0.1:8000")
    loader.add_argument("--users", type=int, default=5)
    loader.add_argument("--searches", type=int, default=100)
    loader.add_argument("--answers", type=int, default=0, help="answers need a key or cassettes")
    loader.add_argument(
        "--think-s", type=float, default=0.0, help="pause between a user's requests"
    )
    loader.add_argument("--domain", choices=get_args(Domain), default="company")
    loader.add_argument("--workspace", help="default: the demo workspace of the domain")
    loader.add_argument("--label", help="heading of the report section")
    loader.add_argument("--out", type=Path, help="also write the markdown report here")
    bench = commands.add_parser(
        "bench-ingest",
        help="upload generated files to a running API and time each until searchable",
    )
    bench.add_argument("--base-url", default="http://127.0.0.1:8000")
    bench.add_argument("--count", type=int, default=20)
    bench.add_argument("--label", help="heading of the report section")
    bench.add_argument("--out", type=Path, help="also write the markdown report here")
    args = parser.parse_args(argv)
    configure_logging(get_settings())

    match args.command:
        case "migrate":
            _migrate()
        case "warm-models":
            settings = get_settings()
            warm_models(FastEmbedder(settings), FlashRanker(settings), settings.rerank_candidates)
        case "bootstrap":
            _bootstrap()
        case "snapshot-export":
            manifest = export_snapshot(get_settings(), args.out or SNAPSHOT_DIR)
            _say(f"snapshot: {sum(manifest.tables.values())} rows, {manifest.points} vectors")
        case "worker":
            _run(_worker(until_idle=args.until_idle))
        case "build-company-corpus":
            for path in company_corpus.build(COMPANY_SOURCE, COMPANY_FILES):
                _say(f"wrote {path.relative_to(REPO_ROOT)}")
        case "fetch-research":
            if args.refresh:
                for line in research_corpus.refresh(RESEARCH_MANIFEST, RESEARCH_FILES):
                    _say(line)
            else:
                research_corpus.fetch(RESEARCH_MANIFEST, RESEARCH_FILES)
        case "cloud":
            _bootstrap()
            _run(_serve("0.0.0.0", args.port, run_worker=True))  # noqa: S104 - container
        case "serve":
            _run(_serve(args.host, args.port))
        case "openapi":
            if args.check:
                stale = not args.out.exists() or args.out.read_text(encoding="utf-8") != (
                    render_openapi()
                )
                _say(f"openapi: {'out of date, run provenance openapi' if stale else 'up to date'}")
                return 1 if stale else 0
            export_openapi(args.out)
        case "load":
            _run(_load(args))
        case "bench-ingest":
            _run(_bench_ingest(args))
        case "optimize":
            judged = not args.no_judge
            return _run(
                _optimize(args.dev_limit, args.test_limit, args.pin, args.out, use_judge=judged)
            )
        case "eval":
            domains = list(get_args(Domain)) if args.domain == "all" else [args.domain]
            if args.suite == "guardrails":
                status = _run(_eval_guardrails(args.out))
                _say("eval: done")
                return status
            if args.suite == "sql":
                status = _run(_eval_sql(domains, args.split, args.out, args.check))
                _say(f"eval: {'gate failed' if status else 'done'}")
                return status
            if args.suite == "answers":
                use_judge = not args.no_judge
                status = _run(_eval_answers(domains, args.split, args.limit, use_judge, args.out))
                _say("eval: done")
                return status
            modes: list[SearchMode] = list(SEARCH_MODES) if args.ablation else ["hybrid_rerank"]
            status = _run(_eval(domains, args.split, modes, args.out, args.check))
            _say(f"eval: {'gate failed' if status else 'done'}")
            return status
        case _:
            _run(_seed_demo(with_corpora=args.with_corpora))
    _say(f"{args.command}: done")
    return 0
