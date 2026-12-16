# @farryq/ragcheck

[![npm version](https://img.shields.io/npm/v/@farryq/ragcheck)](https://www.npmjs.com/package/@farryq/ragcheck)
[![CI](https://github.com/farryq/ragcheck/actions/workflows/ci.yml/badge.svg)](https://github.com/farryq/ragcheck/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**Zero-dependency local RAG chunking, BM25 Recall@K/MRR retrieval quality & citation faithfulness auditor — catch broken Markdown code-fence splits, near-duplicate chunks, retrieval regressions & fabricated `[doc_id]` citations in CI (100% offline, \$0 embedding API cost).**

## Quick Start

```bash
# Instant demo showing broken code-fence splits, near-duplicates, and BM25 Recall@K/MRR
npx @farryq/ragcheck --demo

# Audit your chunk corpus + golden Q&A set in CI
npx @farryq/ragcheck chunks.jsonl --eval qa.jsonl --k 5 --min-recall 0.85 --min-score 80
```

## Programmatic Citation Faithfulness Guard

```ts
import { verifyCitations } from "@farryq/ragcheck";

const check = verifyCitations(llmAnswer, retrievedChunkIds);
if (!check.faithful) {
  console.error("Fabricated citations detected:", check.fabricatedCitations);
}
```

## Related AI Agent Engineering Tools

- **Mock OpenAI & Anthropic APIs in CI**: [`@farryq/llmmock`](https://github.com/farryq/llmmock)
- **Debug Agent Trajectories & Tool Loops**: [`@farryq/agenttrace`](https://github.com/farryq/agenttrace)
- **Diff LLM Eval Runs in CI**: [`@farryq/evaldiff`](https://github.com/farryq/evaldiff)
- **Pack Repo Context into Exact Token Budgets**: [`@farryq/ctxpack`](https://github.com/farryq/ctxpack)
