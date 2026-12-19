import { describe, expect, it } from "vitest";
import { buildDemoRagData, buildRagReport, renderMarkdown, verifyCitations } from "../src/index.js";

describe("ragcheck v0.3.0 — Markdown report & citation CLI logic", () => {
  it("renders Markdown eval table and catches fabricated citations", () => {
    const { chunks, qa } = buildDemoRagData();
    const report = buildRagReport(chunks, qa, 3);
    const md = renderMarkdown(report);
    expect(md).toContain("### 🔎 ragcheck Evaluation");
    expect(md).toContain("Recall@3");

    const cit = verifyCitations("Verified fact [doc_1] and hallucinated [doc_999].", chunks.map((c) => c.id));
    expect(cit.faithful).toBe(false);
    expect(cit.fabricatedCitations).toEqual(["doc_999"]);
  });
});
