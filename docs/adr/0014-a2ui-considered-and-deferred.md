# ADR-0014: A2UI generated interfaces, considered and not adopted

- **Status:** Accepted
- **Date:** 2026-12-09

## Context

[A2UI](https://a2ui.org/concepts/overview/) lets a model describe an interface that the client renders from a fixed catalog of components. Richer answer screens were wanted; the question was whether to have the model generate them. The budget is Groq's free tier, 8,000 tokens a minute per model.

## The test

A throwaway run on `qwen/qwen3.8-27b` with the A2UI SDK and its v1.0 basic catalog, against the same questions answered as text. The live site was not changed.

- 17 completed calls averaged 4,931 tokens against 1,810 for a text answer (2.7 times).
- The instructions for the model were about 3,100 tokens with a pruned catalog and 5,800 with the full one.
- 2 of 19 requests were too large (HTTP 413) with the pruned catalog, and 4 of 4 with the full one.
- Every generated interface used only Card, Column and Text.
- Answer quality was not judged.

## Decision

Stay with text answers (prose, lists and tables). If richer screens are wanted, build them on the server from verified data.

## Alternatives considered

- **Adopt A2UI with the pruned catalog:** under half the answers a minute, for layouts no richer than the text ones.
- **Server-built components:** no model tokens and every value already verified. Not built in this version.

## Consequences

- No dependency on a generative-UI protocol, and no model output that needs a renderer.
- The test is worth repeating if the token budget grows.
