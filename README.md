# ragcheck

[![npm version](https://img.shields.io/npm/v/@farryq/ragcheck.svg)](https://www.npmjs.com/package/@farryq/ragcheck)
[![CI](https://github.com/farryq/ragcheck/actions/workflows/ci.yml/badge.svg)](https://github.com/farryq/ragcheck/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Zero-dependency local RAG chunking auditor, Markdown-aware auto-chunker, BM25 `Recall@K` / `MRR` retrieval evaluator, and citation faithfulness verifier — catch broken code-fence splits, near-duplicate chunks, retrieval regressions & fabricated citations in CI without API keys or vector DBs.

## Quick Start

```bash
# Audit chunks + run BM25 retrieval eval against a Q&A set
npx @farryq/ragcheck chunks.jsonl --eval qa.jsonl --k 5 --min-recall 0.85 --min-score 80

# Generate a self-contained dark-mode HTML evaluation report
npx @farryq/ragcheck chunks.jsonl --eval qa.jsonl --html rag-report.html

# Markdown-aware rechunker (keeps fenced code blocks & tables atomic + preserves heading breadcrumbs)
npx @farryq/ragcheck rechunk docs/guide.md --max-tokens 400 --out chunks.jsonl

# Try built-in demo
npx @farryq/ragcheck --demo
```

## What It Catches & Fixes

| Capability | Details |
| --- | --- |
| **Structural Chunk Audit** | Flags empty chunks (`RAG001`), tiny orphan fragments (`RAG002`), oversized chunks (`RAG003`), broken Markdown code-fence splits (`RAG004`), and Jaccard near-duplicates (`RAG005`) |
| **Markdown-Aware Rechunker (`rechunk`)** | Splits `.md` docs along heading boundaries, keeps ```` ``` ```` / `~~~` code blocks and Markdown tables 100% intact, attaches `[Section: H1 > H2]` breadcrumbs, merges tiny trailing fragments, and deduplicates |
| **Local BM25 Retrieval Eval** | Built-in BM25 ranker computes `Recall@K`, `MRR`, `HitRate`, and lists missed queries with expected vs retrieved IDs |
| **Citation Faithfulness (`verifyCitations`)** | Verifies `[chunk_id]` citations in LLM answers against retrieved chunks to detect fabricated citations |
| **Dark-Mode HTML Dashboard (`--html`)** | Zero-dependency single-file HTML report for CI artifacts and PR reviews |

## Programmatic API

```ts
import {
  rechunkMarkdown,
  buildRagReport,
  verifyCitations,
  renderHtmlReport,
} from "@farryq/ragcheck";

const chunks = rechunkMarkdown(markdownText, { maxTokens: 400, source: "guide.md" });
const report = buildRagReport(chunks, [{ query: "How does JWT work?", expectedIds: ["chunk_1"] }], 5);
const citationCheck = verifyCitations("Tokens expire in 15m [chunk_1] [fake_99].", ["chunk_1"]);
const html = renderHtmlReport(report);
```

## GitHub Actions

```yaml
- uses: farryq/ragcheck@v0.4.0
  with:
    target: chunks.jsonl
    markdown-summary: "true"
```

## License

MIT © farryq
