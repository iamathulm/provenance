# ADR-0013: Domain profiles as configuration

- **Status:** Accepted
- **Date:** 2026-12-12 (records a decision made on 2026-11-26)

## Context

The brief asks for two domains. Company documents are short and full of tables and slides; research papers are long, with dense terminology. One set of chunking and reranking settings served neither well.

## Decision

Each workspace has a profile, a YAML file in `profiles/`, validated at start-up. It sets chunk size and overlap, rows per table chunk, and optionally how many passages the reranker scores and how long it may take. No code branches on the domain's name. Changing a workspace's profile re-indexes its documents.

- `company`: 350-word chunks; the reranker scores 8 passages, which keeps a one-CPU search near a second.
- `research`: 220-word chunks; the default 20 passages, because 8 lost recall, and 8 s for them.

## Alternatives considered

- **One global configuration:** simpler, but company searches would pay research's rerank time.
- **Code per domain:** every new domain would be a change to the pipeline.

## Consequences

- A new domain is one file (`profiles/test_profiles.py::test_new_domain_needs_only_a_yaml_file`).
- Prompts, embedding model and guardrails are shared by all profiles.
- Chunk limits count words, not model tokens ([known limits](../known-limits.md)).
