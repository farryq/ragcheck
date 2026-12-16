import { describe, expect, it } from "vitest";
import { auditChunks, buildDemoRagData, buildRagReport, rechunkMarkdown, renderHtmlReport } from "../src/index.js";

describe("ragcheck v0.2.0 — Markdown-aware rechunker & HTML report", () => {
  it("keeps fenced code blocks and tables atomic and attaches heading breadcrumbs", () => {
    const md = `# Auth Guide

## JWT Tokens

JWT access tokens expire after 15 minutes and use RS256 signing keys stored in KMS. Always verify the issuer and audience claims before accepting a token.

\`\`\`ts
export function verifyJwt(token: string) {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid token");
  return parts[1];
}
\`\`\`

## Rate Limits

| Tier | Req/Min | Burst |
| --- | --- | --- |
| Free | 60 | 10 |
| Pro | 600 | 100 |

Configure Redis sliding-window rate limits per API key to protect upstream LLM endpoints from runaway agent loops.
`;

    const chunks = rechunkMarkdown(md, { maxTokens: 120, minTokens: 20, source: "auth.md", idPrefix: "auth" });
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].text).toContain("[Section: Auth Guide");
    expect(chunks.some((c) => c.text.includes("```ts") && c.text.includes("return parts[1];\n}\n```"))).toBe(true);

    // Every generated chunk must pass ragcheck's own audit with ZERO broken code fences or duplicates
    const findings = auditChunks(chunks, { minTokens: 20 });
    expect(findings.some((f) => f.rule === "RAG004-BROKEN-CODE-FENCE")).toBe(false);
    expect(findings.some((f) => f.rule === "RAG005-NEAR-DUPLICATE-CHUNK")).toBe(false);
  });

  it("renders a self-contained dark-mode HTML evaluation report with XSS escaping", () => {
    const { chunks, qa } = buildDemoRagData();
    chunks.push({ id: "xss_<script>", text: "Short <img src=x onerror=alert(1)>" });
    const report = buildRagReport(chunks, qa, 3);
    const html = renderHtmlReport(report, "CI RAG Audit <v0.2>");

    expect(html).toContain("<!doctype html>");
    expect(html).toContain("BM25 Retrieval Metrics");
    expect(html).toContain("Recall@3");
    expect(html).toContain("RAG004-BROKEN-CODE-FENCE");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
