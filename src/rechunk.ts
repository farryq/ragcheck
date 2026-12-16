import { estimateTokens, type RagChunk } from "./rag.js";

export interface RechunkOptions {
  maxTokens?: number;
  minTokens?: number;
  source?: string;
  idPrefix?: string;
  includeBreadcrumb?: boolean;
}

interface MarkdownBlock {
  kind: "heading" | "code" | "table" | "prose";
  text: string;
  headingLevel?: number;
  headingTitle?: string;
  breadcrumb: string[];
}

function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  const headingStack: Array<{ level: number; title: string }> = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block (``` or ~~~) — kept strictly atomic
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const fence = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const buf: string[] = [line];
      i++;
      while (i < lines.length) {
        buf.push(lines[i]);
        const closeRe = new RegExp(`^\\s*${fence}{${fenceLen},}\\s*$`);
        if (closeRe.test(lines[i])) {
          i++;
          break;
        }
        i++;
      }
      blocks.push({
        kind: "code",
        text: buf.join("\n").trim(),
        breadcrumb: headingStack.map((h) => h.title),
      });
      continue;
    }

    // ATX Heading (# to ######)
    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const title = headingMatch[2].trim();
      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, title });
      blocks.push({
        kind: "heading",
        text: line.trim(),
        headingLevel: level,
        headingTitle: title,
        breadcrumb: headingStack.map((h) => h.title),
      });
      i++;
      continue;
    }

    // Markdown table — consecutive lines starting with |
    if (/^\s*\|/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      blocks.push({
        kind: "table",
        text: buf.join("\n").trim(),
        breadcrumb: headingStack.map((h) => h.title),
      });
      continue;
    }

    // Prose / list paragraph
    const buf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^\s*(`{3,}|~{3,})/.test(lines[i]) &&
      !/^#{1,6}\s+/.test(lines[i]) &&
      !/^\s*\|/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    blocks.push({
      kind: "prose",
      text: buf.join("\n").trim(),
      breadcrumb: headingStack.map((h) => h.title),
    });
  }

  return blocks;
}

export function rechunkMarkdown(markdown: string, options: RechunkOptions = {}): RagChunk[] {
  const maxTokens = options.maxTokens ?? 400;
  const minTokens = options.minTokens ?? 30;
  const source = options.source;
  const idPrefix = options.idPrefix ?? "chunk";
  const includeBreadcrumb = options.includeBreadcrumb ?? true;

  const blocks = parseMarkdownBlocks(markdown);
  if (blocks.length === 0) return [];

  interface DraftChunk {
    parts: string[];
    breadcrumb: string[];
  }

  const drafts: DraftChunk[] = [];
  let current: DraftChunk | null = null;

  const flush = () => {
    if (current && current.parts.length > 0) {
      drafts.push(current);
    }
    current = null;
  };

  const renderDraft = (d: DraftChunk): string => {
    const body = d.parts.join("\n\n").trim();
    if (includeBreadcrumb && d.breadcrumb.length > 0) {
      const header = `[Section: ${d.breadcrumb.join(" > ")}]`;
      if (!body.startsWith(header)) {
        return `${header}\n${body}`;
      }
    }
    return body;
  };

  for (const block of blocks) {
    // Start a fresh chunk on top-level/sub headings if current chunk is already meaningful
    if (block.kind === "heading") {
      if (current && estimateTokens(renderDraft(current)) >= minTokens) {
        flush();
      }
      if (!current) {
        current = { parts: [block.text], breadcrumb: [...block.breadcrumb] };
      } else {
        current.parts.push(block.text);
        current.breadcrumb = [...block.breadcrumb];
      }
      continue;
    }

    if (!current) {
      current = { parts: [block.text], breadcrumb: [...block.breadcrumb] };
      continue;
    }

    const candidateText = renderDraft({
      parts: [...current.parts, block.text],
      breadcrumb: current.breadcrumb,
    });

    if (estimateTokens(candidateText) <= maxTokens) {
      current.parts.push(block.text);
    } else {
      flush();
      current = { parts: [block.text], breadcrumb: [...block.breadcrumb] };
    }
  }
  flush();

  // Merge any tiny orphan chunks into an adjacent chunk if it won't blow past 1.5x maxTokens
  for (let idxDraft = drafts.length - 1; idxDraft >= 0; idxDraft--) {
    const cur = drafts[idxDraft];
    if (estimateTokens(renderDraft(cur)) < minTokens && drafts.length >= 2) {
      if (idxDraft < drafts.length - 1) {
        // Prefer attaching a tiny heading-only chunk to the following chunk
        const next = drafts[idxDraft + 1];
        const mergedParts = [...cur.parts, ...next.parts];
        if (estimateTokens(renderDraft({ parts: mergedParts, breadcrumb: next.breadcrumb })) <= Math.ceil(maxTokens * 1.5)) {
          next.parts = mergedParts;
          drafts.splice(idxDraft, 1);
          continue;
        }
      }
      if (idxDraft > 0) {
        const prev = drafts[idxDraft - 1];
        const mergedParts = [...prev.parts, ...cur.parts];
        if (estimateTokens(renderDraft({ parts: mergedParts, breadcrumb: prev.breadcrumb })) <= Math.ceil(maxTokens * 1.5)) {
          prev.parts = mergedParts;
          drafts.splice(idxDraft, 1);
        }
      }
    }
  }

  // Deduplicate exact text chunks
  const seen = new Set<string>();
  const chunks: RagChunk[] = [];
  let idx = 1;
  for (const d of drafts) {
    const text = renderDraft(d);
    if (!text.trim() || seen.has(text)) continue;
    seen.add(text);
    chunks.push({
      id: `${idPrefix}_${idx++}`,
      text,
      ...(source ? { source } : {}),
      metadata: {
        sectionPath: d.breadcrumb.join(" > "),
        estimatedTokens: estimateTokens(text),
      },
    });
  }

  return chunks;
}
