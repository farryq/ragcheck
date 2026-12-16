import type { RagReport } from "./rag.js";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderHtmlReport(report: RagReport, title = "ragcheck Evaluation Report"): string {
  const gradeColor: Record<RagReport["grade"], string> = {
    A: "#22c55e",
    B: "#38bdf8",
    C: "#eab308",
    D: "#f97316",
    F: "#ef4444",
  };
  const accent = gradeColor[report.grade];

  const retrievalSection = report.retrieval
    ? `
    <section class="card">
      <h2>BM25 Retrieval Metrics (Top-${report.retrieval.k})</h2>
      <div class="grid">
        <div class="metric">
          <div class="label">Recall@${report.retrieval.k}</div>
          <div class="value">${(report.retrieval.recallAtK * 100).toFixed(1)}%</div>
        </div>
        <div class="metric">
          <div class="label">MRR</div>
          <div class="value">${report.retrieval.mrr.toFixed(3)}</div>
        </div>
        <div class="metric">
          <div class="label">Hit Rate</div>
          <div class="value">${(report.retrieval.hitRate * 100).toFixed(1)}%</div>
        </div>
        <div class="metric">
          <div class="label">Queries Evaluated</div>
          <div class="value">${report.retrieval.queriesEvaluated}</div>
        </div>
      </div>
      ${
        report.retrieval.missedQueries.length > 0
          ? `<h3>Missed Queries (${report.retrieval.missedQueries.length})</h3>
             <table>
               <thead><tr><th>Query</th><th>Expected IDs</th><th>Retrieved Top-${report.retrieval.k}</th></tr></thead>
               <tbody>
                 ${report.retrieval.missedQueries
                   .map(
                     (m) =>
                       `<tr><td>${escapeHtml(m.query)}</td><td><code>${escapeHtml(m.expectedIds.join(", "))}</code></td><td><code>${escapeHtml(m.retrievedIds.join(", "))}</code></td></tr>`
                   )
                   .join("")}
               </tbody>
             </table>`
          : `<p class="ok">All evaluated queries hit at least one expected chunk within Top-${report.retrieval.k}.</p>`
      }
    </section>`
    : "";

  const findingsRows =
    report.findings.length === 0
      ? `<p class="ok">All ${report.chunkCount} chunks passed structural, code-fence &amp; deduplication checks.</p>`
      : `<table>
          <thead><tr><th>Severity</th><th>Rule</th><th>Chunk</th><th>Issue &amp; Remediation</th></tr></thead>
          <tbody>
            ${report.findings
              .map(
                (f) => `<tr>
                  <td><span class="badge sev-${f.severity}">${f.severity.toUpperCase()}</span></td>
                  <td><code>${escapeHtml(f.rule)}</code></td>
                  <td><code>${escapeHtml(f.chunkId)}</code></td>
                  <td>
                    <div>${escapeHtml(f.message)}</div>
                    <div class="fix">Fix: ${escapeHtml(f.fix)}</div>
                  </td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0b1020; color: #e2e8f0; line-height: 1.5; }
  .wrap { max-width: 980px; margin: 0 auto; padding: 32px 20px 64px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 24px; flex-wrap: wrap; }
  h1 { margin: 0; font-size: 24px; color: #f8fafc; }
  .subtitle { color: #94a3b8; font-size: 13px; margin-top: 4px; }
  .grade-pill { display: inline-flex; align-items: center; gap: 10px; padding: 10px 16px; border-radius: 12px; background: #111827; border: 1px solid ${accent}; }
  .grade-letter { font-size: 26px; font-weight: 800; color: ${accent}; }
  .card { background: #111827; border: 1px solid #1f2937; border-radius: 14px; padding: 20px; margin-bottom: 20px; }
  h2 { margin: 0 0 14px; font-size: 16px; color: #f1f5f9; }
  h3 { margin: 18px 0 10px; font-size: 14px; color: #cbd5e1; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
  .metric { background: #0f172a; border: 1px solid #1e293b; border-radius: 10px; padding: 14px; }
  .label { font-size: 12px; color: #94a3b8; }
  .value { font-size: 22px; font-weight: 700; color: #f8fafc; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
  th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #1f2937; vertical-align: top; }
  th { color: #94a3b8; font-weight: 600; background: #0f172a; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: #1e293b; padding: 2px 6px; border-radius: 5px; color: #93c5fd; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .sev-high { background: rgba(239,68,68,.18); color: #fca5a5; border: 1px solid rgba(239,68,68,.4); }
  .sev-medium { background: rgba(234,179,8,.18); color: #fde047; border: 1px solid rgba(234,179,8,.4); }
  .sev-low { background: rgba(56,189,248,.18); color: #7dd3fc; border: 1px solid rgba(56,189,248,.4); }
  .fix { color: #94a3b8; font-size: 12px; margin-top: 4px; }
  .ok { color: #86efac; font-size: 14px; margin: 8px 0 0; }
  footer { color: #64748b; font-size: 12px; text-align: center; margin-top: 28px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>${escapeHtml(title)}</h1>
      <div class="subtitle">Generated offline by @farryq/ragcheck — zero external dependencies</div>
    </div>
    <div class="grade-pill">
      <span class="grade-letter">${report.grade}</span>
      <div>
        <div style="font-weight:700;color:#f8fafc;">${report.healthScore} / 100</div>
        <div style="font-size:12px;color:#94a3b8;">Health Score</div>
      </div>
    </div>
  </header>

  <section class="card">
    <h2>Index Summary</h2>
    <div class="grid">
      <div class="metric"><div class="label">Total Chunks</div><div class="value">${report.chunkCount}</div></div>
      <div class="metric"><div class="label">Avg Tokens / Chunk</div><div class="value">${report.avgTokensPerChunk}</div></div>
      <div class="metric"><div class="label">Chunk Findings</div><div class="value">${report.findings.length}</div></div>
    </div>
  </section>

  ${retrievalSection}

  <section class="card">
    <h2>Chunk Structural Audit (${report.findings.length})</h2>
    ${findingsRows}
  </section>

  <footer>@farryq/ragcheck &middot; Local RAG Chunking &amp; BM25 Retrieval Auditor</footer>
</div>
</body>
</html>`;
}
