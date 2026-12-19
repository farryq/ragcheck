import fs from "node:fs";
import path from "node:path";
import {
  buildDemoRagData,
  buildRagReport,
  loadJsonlFile,
  renderMarkdown,
  renderTerminal,
  verifyCitations,
  type EvalQuery,
  type RagChunk,
} from "./rag.js";
import { rechunkMarkdown } from "./rechunk.js";
import { renderHtmlReport } from "./html.js";

function argVal(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function runRechunk(args: string[]): void {
  const flagsWithValues = new Set(["--max-tokens", "--min-tokens", "--source", "--prefix", "--out", "--output"]);
  const target = args.find((a, i) => !a.startsWith("-") && !flagsWithValues.has(args[i - 1] ?? ""));
  if (!target) {
    console.error("Error: provide a Markdown file to rechunk, e.g. `ragcheck rechunk docs.md --out chunks.jsonl`");
    process.exitCode = 2;
    return;
  }
  const abs = path.resolve(target);
  const md = fs.readFileSync(abs, "utf8");
  const maxTokensRaw = argVal(args, "--max-tokens");
  const minTokensRaw = argVal(args, "--min-tokens");
  const source = argVal(args, "--source") ?? path.basename(abs);
  const idPrefix = argVal(args, "--prefix") ?? path.basename(abs, path.extname(abs)).replace(/[^a-zA-Z0-9_-]/g, "_");
  const includeBreadcrumb = !args.includes("--no-breadcrumb");
  const outPath = argVal(args, "--out") ?? argVal(args, "--output");

  const chunks = rechunkMarkdown(md, {
    maxTokens: maxTokensRaw && Number.isFinite(Number(maxTokensRaw)) ? Number(maxTokensRaw) : 400,
    minTokens: minTokensRaw && Number.isFinite(Number(minTokensRaw)) ? Number(minTokensRaw) : 30,
    source,
    idPrefix,
    includeBreadcrumb,
  });

  const isJsonArray = outPath?.endsWith(".json") || args.includes("--json");
  const output = isJsonArray
    ? JSON.stringify(chunks, null, 2)
    : chunks.map((c) => JSON.stringify(c)).join("\n");

  if (outPath) {
    const dest = path.resolve(outPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, output + "\n", "utf8");
    console.log(`Rechunked ${path.basename(abs)} -> ${chunks.length} clean chunk(s) written to ${outPath}`);
  } else {
    console.log(output);
  }
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    console.log(`ragcheck v0.3.0 — Local RAG chunking, BM25 Recall@K/MRR & citation faithfulness auditor

Usage:
  ragcheck <chunks.jsonl> [--eval <qa.jsonl>] [--k 5] [--min-recall 0.8] [--min-score 75] [--markdown] [--json] [--html <report.html>] [--out <file>]
  ragcheck rechunk <file.md> [--max-tokens 400] [--min-tokens 30] [--no-breadcrumb] [--json] [--out <chunks.jsonl>]
  ragcheck citations <answer.txt> --chunks <chunks.jsonl> [--ci] [--json]
  ragcheck --demo [--markdown] [--json] [--html <report.html>]`);
    return;
  }

  if (args[0] === "rechunk") {
    runRechunk(args.slice(1));
    return;
  }

  if (args[0] === "citations") {
    const rest = args.slice(1);
    const chunksFile = argVal(rest, "--chunks");
    const answerFile = rest.find((a, i) => !a.startsWith("-") && rest[i - 1] !== "--chunks");
    if (!answerFile || !chunksFile) {
      console.error("Error: provide <answer.txt> and --chunks <chunks.jsonl>");
      process.exitCode = 2;
      return;
    }
    const answerText = fs.readFileSync(path.resolve(answerFile), "utf8");
    const chunks = loadJsonlFile<RagChunk>(path.resolve(chunksFile));
    const result = verifyCitations(answerText, chunks.map((c) => c.id));
    if (rest.includes("--json")) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(
        `ragcheck citations — ${result.faithful ? "FAITHFUL" : "FABRICATED CITATIONS"} | ${result.validCitations.length}/${result.citedIds.length} valid`
      );
      if (result.fabricatedCitations.length > 0) {
        console.log(`  Fabricated: ${result.fabricatedCitations.join(", ")}`);
      }
    }
    if (rest.includes("--ci") && !result.faithful) process.exitCode = 1;
    return;
  }

  const isMarkdown = args.includes("--markdown");

  const isDemo = args.includes("--demo");
  const isJson = args.includes("--json");
  const evalPath = argVal(args, "--eval");
  const htmlPath = argVal(args, "--html");
  const kRaw = argVal(args, "--k");
  const k = kRaw && Number.isFinite(Number(kRaw)) ? Number(kRaw) : 5;
  const minRecallRaw = argVal(args, "--min-recall");
  const minScoreRaw = argVal(args, "--min-score");
  const outPath = argVal(args, "--out") ?? argVal(args, "--output");

  const flagsWithValues = new Set(["--eval", "--k", "--min-recall", "--min-score", "--out", "--output", "--html"]);
  const target = args.find((a, i) => !a.startsWith("-") && !flagsWithValues.has(args[i - 1] ?? ""));

  if (!isDemo && !target) {
    console.error("Error: provide <chunks.jsonl>, `rechunk <file.md>`, or --demo");
    process.exitCode = 2;
    return;
  }

  const data = isDemo
    ? buildDemoRagData()
    : {
        chunks: loadJsonlFile<RagChunk>(path.resolve(target!)),
        qa: evalPath ? loadJsonlFile<EvalQuery>(path.resolve(evalPath)) : undefined,
      };

  const report = buildRagReport(data.chunks, data.qa, k);
  const rendered = isJson ? JSON.stringify(report, null, 2) : isMarkdown ? renderMarkdown(report) : renderTerminal(report);

  if (htmlPath) {
    const dest = path.resolve(htmlPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, renderHtmlReport(report), "utf8");
    console.log(`Wrote HTML evaluation report to ${htmlPath}`);
  }

  if (outPath) {
    const dest = path.resolve(outPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, rendered + "\n", "utf8");
    console.log(`Wrote ragcheck report to ${outPath}`);
  } else if (!htmlPath) {
    console.log(rendered);
  }

  if (!isDemo) {
    if (minScoreRaw && Number.isFinite(Number(minScoreRaw)) && report.healthScore < Number(minScoreRaw)) {
      process.exitCode = 1;
    }
    if (minRecallRaw && Number.isFinite(Number(minRecallRaw)) && report.retrieval && report.retrieval.recallAtK < Number(minRecallRaw)) {
      process.exitCode = 1;
    }
  }
}

main();
