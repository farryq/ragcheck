import { describe, expect, it } from "vitest";
import { buildDemoRagData, buildRagReport, verifyCitations } from "../src/index.js";

describe("ragcheck chunk auditor, BM25 retrieval & citation verifier", () => {
  it("detects near-duplicates, broken code fences, tiny chunks, and computes BM25 Recall@K & MRR", () => {
    const { chunks, qa } = buildDemoRagData();
    const report = buildRagReport(chunks, qa, 3);
    const rules = new Set(report.findings.map((f) => f.rule));

    expect(rules.has("RAG005-NEAR-DUPLICATE-CHUNK")).toBe(true);
    expect(rules.has("RAG004-BROKEN-CODE-FENCE")).toBe(true);
    expect(rules.has("RAG002-TINY-ORPHAN-CHUNK")).toBe(true);
    expect(report.retrieval?.recallAtK).toBe(1);
    expect(report.retrieval?.mrr).toBeGreaterThan(0.5);
  });

  it("catches fabricated citations not present in retrieved chunks", () => {
    const res = verifyCitations("Access tokens expire in 15m [doc_1] and use KMS [doc_99].", ["doc_1", "doc_3"]);
    expect(res.faithful).toBe(false);
    expect(res.validCitations).toEqual(["doc_1"]);
    expect(res.fabricatedCitations).toEqual(["doc_99"]);
  });
});
