import fs from "node:fs";
import path from "node:path";
import { buildDemoRagData, buildRagReport, loadJsonlFile, renderTerminal, type EvalQuery, type RagChunk } from "./rag.js";

function argVal(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    console.log(`ragcheck v0.1.0 — Local RAG chunking, BM25 Recall@K/MRR & citation faithfulness auditor

Usage:
  ragcheck <chunks.jsonl> [--eval <qa.jsonl>] [--k 5] [--min-recall 0.8] [--min-score 75] [--json] [--out <file>]
  ragcheck --demo [--json]`);
    return;
  }

  const isDemo = args.includes("--demo");
  const isJson = args.includes("--json");
  const evalPath = argVal(args, "--eval");
  const kRaw = argVal(args, "--k");
  const k = kRaw && Number.isFinite(Number(kRaw)) ? Number(kRaw) : 5;
  const minRecallRaw = argVal(args, "--min-recall");
  const minScoreRaw = argVal(args, "--min-score");
  const outPath = argVal(args, "--out") ?? argVal(args, "--output");

  const target = args.find((a, i) => !a.startsWith("-") && !["--eval", "--k", "--min-recall", "--min-score", "--out", "--output"].includes(args[i - 1] ?? ""));

  if (!isDemo && !target) {
    console.error("Error: provide <chunks.jsonl> or --demo");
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
  const rendered = isJson ? JSON.stringify(report, null, 2) : renderTerminal(report);

  if (outPath) {
    const dest = path.resolve(outPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, rendered + "\n", "utf8");
    console.log(`Wrote ragcheck report to ${outPath}`);
  } else {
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
