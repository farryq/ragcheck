import fs from "node:fs";

export interface RagChunk {
  id: string;
  text: string;
  source?: string;
  metadata?: Record<string, unknown>;
}

export interface EvalQuery {
  query: string;
  expectedIds: string[];
}

export interface ChunkFinding {
  chunkId: string;
  rule: string;
  severity: "high" | "medium" | "low";
  message: string;
  fix: string;
}

export interface RetrievalMetrics {
  k: number;
  queriesEvaluated: number;
  recallAtK: number;
  mrr: number;
  hitRate: number;
  missedQueries: Array<{ query: string; expectedIds: string[]; retrievedIds: string[] }>;
}

export interface CitationAuditResult {
  citedIds: string[];
  validCitations: string[];
  fabricatedCitations: string[];
  faithful: boolean;
}

export interface RagReport {
  chunkCount: number;
  avgTokensPerChunk: number;
  findings: ChunkFinding[];
  retrieval?: RetrievalMetrics;
  healthScore: number;
  grade: "A" | "B" | "C" | "D" | "F";
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export function estimateTokens(text: string): number {
  return Math.max(0, Math.ceil(text.trim().length / 3.8));
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

export function auditChunks(
  chunks: RagChunk[],
  options: { minTokens?: number; maxTokens?: number; dupThreshold?: number } = {}
): ChunkFinding[] {
  const minTokens = options.minTokens ?? 25;
  const maxTokens = options.maxTokens ?? 900;
  const dupThreshold = options.dupThreshold ?? 0.85;
  const findings: ChunkFinding[] = [];
  const tokenSets: Array<{ id: string; set: Set<string> }> = [];

  for (const c of chunks) {
    const trimmed = c.text.trim();
    const toks = estimateTokens(trimmed);
    if (!trimmed) {
      findings.push({
        chunkId: c.id,
        rule: "RAG001-EMPTY-CHUNK",
        severity: "high",
        message: `Chunk "${c.id}" is empty and wastes vector index capacity.`,
        fix: "Filter empty/whitespace chunks before embedding.",
      });
      continue;
    }
    if (toks < minTokens) {
      findings.push({
        chunkId: c.id,
        rule: "RAG002-TINY-ORPHAN-CHUNK",
        severity: "medium",
        message: `Chunk "${c.id}" has only ${toks} tokens (< ${minTokens}), lacking standalone semantic context.`,
        fix: "Merge tiny trailing fragments into the adjacent chunk or attach heading breadcrumbs.",
      });
    }
    if (toks > maxTokens) {
      findings.push({
        chunkId: c.id,
        rule: "RAG003-OVERSIZED-CHUNK",
        severity: "high",
        message: `Chunk "${c.id}" has ${toks} tokens (> ${maxTokens}), diluting embedding precision and risking truncation.`,
        fix: "Split chunks at 250–600 tokens with semantic boundaries.",
      });
    }
    const fenceCount = (trimmed.match(/^\s*```/gm) ?? []).length;
    if (fenceCount % 2 === 1) {
      findings.push({
        chunkId: c.id,
        rule: "RAG004-BROKEN-CODE-FENCE",
        severity: "high",
        message: `Chunk "${c.id}" splits a Markdown code block in half (odd number of \`\`\` fences).`,
        fix: "Use a Markdown/AST-aware splitter that preserves fenced code blocks intact.",
      });
    }

    const tset = new Set(tokenize(trimmed));
    for (const prev of tokenSets) {
      const sim = jaccardSimilarity(tset, prev.set);
      if (sim >= dupThreshold) {
        findings.push({
          chunkId: c.id,
          rule: "RAG005-NEAR-DUPLICATE-CHUNK",
          severity: "medium",
          message: `Chunk "${c.id}" is ${(sim * 100).toFixed(0)}% similar to "${prev.id}", crowding top-K retrieval slots.`,
          fix: "Deduplicate chunks (or reduce chunk overlap) before indexing.",
        });
        break;
      }
    }
    tokenSets.push({ id: c.id, set: tset });
  }

  return findings;
}

export function bm25Search(chunks: RagChunk[], query: string, k = 5): Array<{ id: string; score: number }> {
  const k1 = 1.5;
  const b = 0.75;
  const docs = chunks.map((c) => {
    const terms = tokenize(c.text);
    const tf = new Map<string, number>();
    for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + 1);
    return { id: c.id, len: terms.length, tf };
  });
  const N = docs.length;
  if (N === 0) return [];
  const avgdl = docs.reduce((s, d) => s + d.len, 0) / N || 1;
  const qTerms = tokenize(query);

  const df = new Map<string, number>();
  for (const qt of new Set(qTerms)) {
    let count = 0;
    for (const d of docs) if (d.tf.has(qt)) count++;
    df.set(qt, count);
  }

  const scored = docs.map((d) => {
    let score = 0;
    for (const qt of qTerms) {
      const f = d.tf.get(qt) ?? 0;
      if (f === 0) continue;
      const nq = df.get(qt) ?? 0;
      const idf = Math.log((N - nq + 0.5) / (nq + 0.5) + 1);
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (d.len / avgdl))));
    }
    return { id: d.id, score: Number(score.toFixed(4)) };
  });

  scored.sort((a, b2) => b2.score - a.score);
  return scored.slice(0, k);
}

export function evaluateRetrieval(chunks: RagChunk[], qaSet: EvalQuery[], k = 5): RetrievalMetrics {
  if (qaSet.length === 0) {
    return { k, queriesEvaluated: 0, recallAtK: 0, mrr: 0, hitRate: 0, missedQueries: [] };
  }
  let totalRecall = 0;
  let totalRr = 0;
  let hits = 0;
  const missedQueries: RetrievalMetrics["missedQueries"] = [];

  for (const q of qaSet) {
    const retrieved = bm25Search(chunks, q.query, k).map((r) => r.id);
    const expectedSet = new Set(q.expectedIds);
    const foundCount = retrieved.filter((id) => expectedSet.has(id)).length;
    totalRecall += q.expectedIds.length > 0 ? foundCount / q.expectedIds.length : 1;

    const firstRank = retrieved.findIndex((id) => expectedSet.has(id));
    if (firstRank >= 0) {
      hits++;
      totalRr += 1 / (firstRank + 1);
    } else {
      missedQueries.push({ query: q.query, expectedIds: q.expectedIds, retrievedIds: retrieved });
    }
  }

  return {
    k,
    queriesEvaluated: qaSet.length,
    recallAtK: Number((totalRecall / qaSet.length).toFixed(4)),
    mrr: Number((totalRr / qaSet.length).toFixed(4)),
    hitRate: Number((hits / qaSet.length).toFixed(4)),
    missedQueries,
  };
}

export function verifyCitations(answerText: string, retrievedChunkIds: string[]): CitationAuditResult {
  const validSet = new Set(retrievedChunkIds);
  const cited = new Set<string>();
  const re = /\[([A-Za-z0-9_.-]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(answerText)) !== null) {
    cited.add(m[1]);
  }
  const citedIds = [...cited];
  const validCitations = citedIds.filter((id) => validSet.has(id));
  const fabricatedCitations = citedIds.filter((id) => !validSet.has(id));
  return {
    citedIds,
    validCitations,
    fabricatedCitations,
    faithful: fabricatedCitations.length === 0,
  };
}

export function buildRagReport(chunks: RagChunk[], qaSet?: EvalQuery[], k = 5): RagReport {
  const findings = auditChunks(chunks);
  const retrieval = qaSet && qaSet.length > 0 ? evaluateRetrieval(chunks, qaSet, k) : undefined;
  const avgTokensPerChunk =
    chunks.length > 0
      ? Math.round(chunks.reduce((s, c) => s + estimateTokens(c.text), 0) / chunks.length)
      : 0;

  let penalty = 0;
  for (const f of findings) penalty += f.severity === "high" ? 15 : f.severity === "medium" ? 8 : 3;
  if (retrieval && retrieval.recallAtK < 0.8) penalty += Math.round((0.8 - retrieval.recallAtK) * 50);
  const healthScore = Math.max(0, 100 - penalty);
  const grade: RagReport["grade"] = healthScore >= 90 ? "A" : healthScore >= 75 ? "B" : healthScore >= 60 ? "C" : healthScore >= 40 ? "D" : "F";

  return { chunkCount: chunks.length, avgTokensPerChunk, findings, retrieval, healthScore, grade };
}

export function loadJsonlFile<T>(filePath: string): T[] {
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) return [];
  if (raw.startsWith("[")) return JSON.parse(raw) as T[];
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);
}

export function buildDemoRagData(): { chunks: RagChunk[]; qa: EvalQuery[] } {
  const chunks: RagChunk[] = [
    { id: "doc_1", text: "JWT authentication uses RS256 asymmetric keys with 15-minute access token expiration and rotating refresh tokens stored in HttpOnly Secure cookies." },
    { id: "doc_2", text: "JWT authentication uses RS256 asymmetric keys with 15-minute access token expiration and rotating refresh tokens stored in HttpOnly Secure cookies." },
    { id: "doc_3", text: "Postgres zero-downtime migrations always set lock_timeout = '2s' and use CREATE INDEX CONCURRENTLY to avoid blocking production writes." },
    { id: "doc_4", text: "```ts\nexport function brokenSplit() {\n  return 42;\n" },
    { id: "doc_5", text: "See appendix." },
  ];
  const qa: EvalQuery[] = [
    { query: "How long do JWT access tokens last?", expectedIds: ["doc_1"] },
    { query: "How to prevent table locks in Postgres migrations?", expectedIds: ["doc_3"] },
  ];
  return { chunks, qa };
}

export function renderTerminal(report: RagReport): string {
  const lines = [
    `ragcheck — Health: ${report.healthScore}/100 (Grade ${report.grade}) | ${report.chunkCount} chunk(s), avg ${report.avgTokensPerChunk} tok/chunk`,
  ];
  if (report.retrieval) {
    lines.push(
      `  BM25 Retrieval (k=${report.retrieval.k}, ${report.retrieval.queriesEvaluated} queries): Recall@${report.retrieval.k}=${(report.retrieval.recallAtK * 100).toFixed(1)}% · MRR=${report.retrieval.mrr.toFixed(3)} · HitRate=${(report.retrieval.hitRate * 100).toFixed(1)}%`
    );
  }
  lines.push("");
  if (report.findings.length === 0) {
    lines.push("  ✓ All chunks passed structural & deduplication checks.");
  } else {
    lines.push(`  Chunk Issues (${report.findings.length}):`);
    for (const f of report.findings) {
      lines.push(`  [${f.severity.toUpperCase().padEnd(6)}] ${f.rule} (${f.chunkId}) — ${f.message}`);
      lines.push(`           Fix: ${f.fix}`);
    }
  }
  return lines.join("\n");
}

export function renderMarkdown(report: RagReport): string {
  const lines = [
    `### 🔎 ragcheck Evaluation — **${report.healthScore}/100 (Grade ${report.grade})**`,
    "",
    `Chunks: **${report.chunkCount}** (avg **${report.avgTokensPerChunk}** tok) · Issues: **${report.findings.length}**`,
    "",
  ];
  if (report.retrieval) {
    lines.push(
      `| Metric | Score |`,
      `| :--- | ---: |`,
      `| **Recall@${report.retrieval.k}** | ${(report.retrieval.recallAtK * 100).toFixed(1)}% |`,
      `| **MRR** | ${report.retrieval.mrr.toFixed(3)} |`,
      `| **Hit Rate** | ${(report.retrieval.hitRate * 100).toFixed(1)}% |`,
      ""
    );
  }
  if (report.findings.length > 0) {
    lines.push("| Severity | Rule | Chunk | Issue |", "| :---: | :--- | :--- | :--- |");
    for (const f of report.findings) {
      lines.push(`| \`${f.severity.toUpperCase()}\` | \`${f.rule}\` | \`${f.chunkId}\` | ${f.message} |`);
    }
  }
  return lines.join("\n");
}
