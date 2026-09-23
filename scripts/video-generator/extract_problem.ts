import fs from "fs";
import path from "path";
import React from "react";
import { getContent, getAllSlugs } from "../../web/content/registry";
import { PROBLEMS_METADATA } from "../../web/content/system-design/problems-metadata";

interface ExtractedSection {
  type: string;
  title: string;
  icon?: string;
  paragraphs: string[];
  bulletPoints: string[];
  numberedPoints: string[];
  subsections: {
    title: string;
    paragraphs: string[];
    bulletPoints: string[];
    numberedPoints: string[];
    codeBlocks?: { language: string; code: string }[];
    tables?: { headers?: string[]; rows: any[] }[];
  }[];
  codeBlocks: { language: string; code: string }[];
  capacityRows?: { metric: string; calculation: string; value: string }[];
  tables?: { headers?: string[]; rows: any[] }[];
  asciiDiagram?: string;
}

interface ExtractedProblem {
  slug: string;
  title: string;
  order: number;
  category?: string;
  difficulty?: string;
  stars?: number;
  companies?: string[];
  tripsPeopleUp?: string;
  asciiDiagram?: string;
  seniorDepth?: {
    targetLevel?: string;
    preamble?: {
      prompt?: string;
      clarifyingQuestions?: { question: string; why: string }[];
      inScope?: string[];
      outOfScope?: string[];
      assumptions?: string[];
    };
    probes?: { question: string; answer: string; level: string }[];
    evolution?: { phase: string; description: string; components: string[]; trigger: string }[];
    operational?: {
      slos?: { metric: string; target: string; rationale: string }[];
      incidents?: { scenario: string; detection: string; mitigation: string }[];
      costDrivers?: string[];
      multiRegion?: string;
    };
    sheetGuidance?: {
      arch25?: string;
      arch50?: string;
      arch75?: string;
    };
  };
  sections: ExtractedSection[];
}

function extractNodeText(node: any): string {
  if (!node) return "";
  if (typeof node === "string" || typeof node === "number") return String(node).trim();
  if (Array.isArray(node)) {
    return node.map(extractNodeText).filter(Boolean).join(" ").trim();
  }
  if (React.isValidElement(node)) {
    const props = node.props as any;
    if (props.children) {
      return extractNodeText(props.children);
    }
  }
  return "";
}

function parseSectionContent(contentNode: any, defaultAscii?: string): ExtractedSectionContent {
  const result: ExtractedSectionContent = {
    paragraphs: [],
    bulletPoints: [],
    numberedPoints: [],
    subsections: [],
    codeBlocks: [],
    tables: [],
  };

  function walk(node: any, currentSubsection?: any) {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach((child) => walk(child, currentSubsection));
      return;
    }

    if (React.isValidElement(node)) {
      const type = node.type;
      const typeName = typeof type === "function" ? type.name : typeof type === "string" ? type : "";
      const props = node.props as any;

      if (typeName === "AsciiDiagram" || props?.diagram) {
        result.asciiDiagram = props.diagram || defaultAscii;
        return;
      }

      if (typeName === "CapacityTable" || (props?.rows && Array.isArray(props.rows) && props.rows[0]?.metric)) {
        result.capacityRows = props.rows;
        return;
      }

      if (typeName === "ContentTable" || (props?.rows && Array.isArray(props.rows) && (props.headers || props.rows[0]?.technique || props.rows[0]?.approach || props.rows[0]?.layer || props.rows[0]?.db || props.rows[0]?.code || props.rows[0]?.encoding))) {
        const tableObj = {
          headers: props.headers || Object.keys(props.rows[0] || {}),
          rows: props.rows,
        };
        if (currentSubsection) {
          currentSubsection.tables = currentSubsection.tables || [];
          currentSubsection.tables.push(tableObj);
        } else {
          result.tables.push(tableObj);
        }
        return;
      }

      if (typeName === "CodeBlock" || props?.code) {
        const codeObj = {
          language: props.language || "text",
          code: String(props.code || "").trim(),
        };
        if (currentSubsection) {
          currentSubsection.codeBlocks = currentSubsection.codeBlocks || [];
          currentSubsection.codeBlocks.push(codeObj);
        } else {
          result.codeBlocks.push(codeObj);
        }
        return;
      }

      if (type === "section") {
        const subSec: any = {
          title: "",
          paragraphs: [],
          bulletPoints: [],
          numberedPoints: [],
          codeBlocks: [],
          tables: [],
        };
        result.subsections.push(subSec);
        if (props.children) {
          walk(props.children, subSec);
        }
        return;
      }

      if (type === "h3" || type === "h4") {
        const titleText = extractNodeText(props.children);
        if (currentSubsection) {
          currentSubsection.title = titleText;
        } else {
          const subSec: any = {
            title: titleText,
            paragraphs: [],
            bulletPoints: [],
            numberedPoints: [],
            codeBlocks: [],
            tables: [],
          };
          result.subsections.push(subSec);
          currentSubsection = subSec;
        }
        return;
      }

      if (type === "p") {
        const text = extractNodeText(props.children);
        if (text) {
          if (currentSubsection) currentSubsection.paragraphs.push(text);
          else result.paragraphs.push(text);
        }
        return;
      }

      if (type === "ul") {
        React.Children.forEach(props.children, (liNode: any) => {
          if (React.isValidElement(liNode)) {
            const liText = extractNodeText((liNode.props as any).children);
            if (liText) {
              if (currentSubsection) currentSubsection.bulletPoints.push(liText);
              else result.bulletPoints.push(liText);
            }
          }
        });
        return;
      }

      if (type === "ol") {
        React.Children.forEach(props.children, (liNode: any) => {
          if (React.isValidElement(liNode)) {
            const liText = extractNodeText((liNode.props as any).children);
            if (liText) {
              if (currentSubsection) currentSubsection.numberedPoints.push(liText);
              else result.numberedPoints.push(liText);
            }
          }
        });
        return;
      }

      if (props.children) {
        walk(props.children, currentSubsection);
      }
    }
  }

  walk(contentNode);
  return result;
}

interface ExtractedSectionContent {
  paragraphs: string[];
  bulletPoints: string[];
  numberedPoints: string[];
  subsections: {
    title: string;
    paragraphs: string[];
    bulletPoints: string[];
    numberedPoints: string[];
    codeBlocks?: { language: string; code: string }[];
    tables?: { headers?: string[]; rows: any[] }[];
  }[];
  codeBlocks: { language: string; code: string }[];
  capacityRows?: { metric: string; calculation: string; value: string }[];
  tables: { headers?: string[]; rows: any[] }[];
  asciiDiagram?: string;
}

async function extractProblem(slug: string): Promise<ExtractedProblem | null> {
  const content = getContent(slug);
  if (!content) {
    console.error(`Problem not found in registry: ${slug}`);
    return null;
  }

  // Attempt to load ascii diagram
  let asciiDiagram: string | undefined;
  try {
    const asciiMod = await import(`../../web/content/system-design/problems/${slug}/ascii`);
    asciiDiagram = asciiMod?.architectureAscii || asciiMod?.default?.architectureAscii;
  } catch {
    // optional
  }

  const meta = PROBLEMS_METADATA[slug];

  const extractedSections: ExtractedSection[] = [];

  for (const s of content.sections || []) {
    const parsed = parseSectionContent(s.content, asciiDiagram);
    extractedSections.push({
      type: s.type,
      title: s.title,
      icon: s.icon,
      paragraphs: parsed.paragraphs,
      bulletPoints: parsed.bulletPoints,
      numberedPoints: parsed.numberedPoints,
      subsections: parsed.subsections,
      codeBlocks: parsed.codeBlocks,
      capacityRows: parsed.capacityRows,
      tables: parsed.tables,
      asciiDiagram: parsed.asciiDiagram || (s.type === "high-level-design" ? asciiDiagram : undefined),
    });
  }

  return {
    slug: content.slug,
    title: content.title,
    order: content.order,
    category: content.category,
    difficulty: content.difficulty,
    stars: content.stars,
    companies: content.companies,
    tripsPeopleUp: meta?.tripsPeopleUp,
    asciiDiagram,
    seniorDepth: content.seniorDepth,
    sections: extractedSections,
  };
}

async function listProblems() {
  const slugs = getAllSlugs();
  const list = slugs.map((slug) => {
    const c = getContent(slug);
    return {
      slug,
      title: c?.title || slug,
      category: c?.category || "general",
      difficulty: c?.difficulty || "medium",
      companies: c?.companies || [],
      order: c?.order || 0,
    };
  });
  list.sort((a, b) => a.order - b.order);
  return list;
}

async function main() {
  const args = process.argv.slice(2);
  const isList = args.includes("--list");
  const slugIndex = args.indexOf("--slug");
  const outIndex = args.indexOf("--out");

  if (isList) {
    const list = await listProblems();
    const outPath = outIndex !== -1 ? args[outIndex + 1] : null;
    const jsonStr = JSON.stringify(list, null, 2);
    if (outPath) {
      fs.writeFileSync(outPath, jsonStr, "utf-8");
      console.log(`Saved ${list.length} problems list to ${outPath}`);
    } else {
      console.log(jsonStr);
    }
    return;
  }

  const slug = slugIndex !== -1 ? args[slugIndex + 1] : "01-url-shortener";
  const problem = await extractProblem(slug);
  if (!problem) {
    process.exit(1);
  }

  const outPath = outIndex !== -1 ? args[outIndex + 1] : null;
  const jsonStr = JSON.stringify(problem, null, 2);

  if (outPath) {
    const parentDir = path.dirname(outPath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }
    fs.writeFileSync(outPath, jsonStr, "utf-8");
    console.log(`Extracted problem '${slug}' to ${outPath}`);
  } else {
    console.log(jsonStr);
  }
}

main().catch((err) => {
  console.error("Extraction error:", err);
  process.exit(1);
});
