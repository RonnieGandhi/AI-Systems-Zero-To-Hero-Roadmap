import fs from "fs";
import path from "path";
import { getAllProblems, getAllCoreConcepts } from "../lib/content";
import { getAllMachineCodingProblems, getAllMachineCodingDesignPatterns } from "../lib/machine-coding-content";

const DOMAIN = "https://thedesignround.com";
const OUTPUT_PATH = path.join(process.cwd(), "../PUBLIC_SEO_README.md");

function generateReadme() {
  let content = `# System Design & Machine Coding Interview Resources\n\n`;
  content += `Welcome to the ultimate open-source directory for clearing software engineering interviews at FAANG and top-tier tech companies. This repository indexes hundreds of system design architecture problems, machine coding questions, design patterns, and core concepts.\n\n`;

  // 1. Guides & Prep Plans
  content += `## 🧭 Guides & Prep Plans\n`;
  content += `- [Interview Prep Plan Hub](${DOMAIN}/prep-plan)\n`;
  content += `- [Study Strategy & Interview Frameworks](${DOMAIN}/guide)\n\n`;

  // 2. Roadmaps
  content += `## 🗺️ Interview Roadmaps\n`;
  content += `- [Software Engineering Interview Roadmap](${DOMAIN}/software-engineering-interview-roadmap)\n`;
  content += `- [Low-Level Design (LLD) Roadmap](${DOMAIN}/low-level-design-roadmap)\n`;
  content += `- [System Design Roadmap](${DOMAIN}/system-design-roadmap)\n`;
  content += `- [Staff Software Engineer Roadmap](${DOMAIN}/staff-engineer-roadmap)\n`;
  content += `- [Backend Engineer Roadmap](${DOMAIN}/backend-engineer-roadmap)\n`;
  content += `- [Distributed Systems Roadmap](${DOMAIN}/distributed-systems-roadmap)\n`;
  content += `- [Database Design Roadmap](${DOMAIN}/database-design-roadmap)\n`;
  content += `- [Microservices Architecture Roadmap](${DOMAIN}/microservices-architecture-roadmap)\n\n`;

  // 2. Problem Sheets
  content += `## 📚 Top Problem Sheets\n`;
  content += `- [System Design Top 25 Architecture Problems](${DOMAIN}/system-design/sheets/arch25)\n`;
  content += `- [System Design Top 50 Architecture Problems](${DOMAIN}/system-design/sheets/arch50)\n`;
  content += `- [Machine Coding Top 30 Problems](${DOMAIN}/machine-coding/sheets/maco30)\n`;
  content += `- [Machine Coding Top 60 Problems](${DOMAIN}/machine-coding/sheets/maco60)\n`;
  content += `- [AI Infrastructure & LLM Systems Study Sheet](${DOMAIN}/ai-infra)\n`;
  content += `- [Applied AI & Agent Engineering Study Sheet](${DOMAIN}/applied-ai)\n\n`;

  // 3. Core Concepts
  content += `## 🧠 System Design Core Concepts\n`;
  const concepts = getAllCoreConcepts();
  for (const concept of concepts) {
    content += `- [${concept.title}](${DOMAIN}/system-design/core-concepts/${concept.slug})\n`;
  }
  content += `\n`;

  // 4. Design Patterns
  content += `## 🏗️ Design Patterns (LLD)\n`;
  const patterns = getAllMachineCodingDesignPatterns();
  for (const pattern of patterns) {
    content += `- [${pattern.title}](${DOMAIN}/machine-coding/design-patterns/${pattern.slug})\n`;
  }
  content += `\n`;

  // 5. System Design Problems
  content += `## 🏗️ High-Level System Design Problems\n`;
  const hldProblems = getAllProblems();
  for (const problem of hldProblems) {
    content += `- [${problem.title}](${DOMAIN}/system-design/problems/${problem.slug})\n`;
  }
  content += `\n`;

  // 6. Machine Coding Problems
  content += `## 💻 Machine Coding (LLD) Problems\n`;
  const lldProblems = getAllMachineCodingProblems();
  for (const problem of lldProblems) {
    content += `- [${problem.title}](${DOMAIN}/machine-coding/problems/${problem.slug})\n`;
  }
  content += `\n`;

  // 7. Company Funnels
  content += `## 🏢 Company-Specific Interview Prep\n`;
  
  const hldCompanies = new Set<string>();
  for (const problem of hldProblems) {
    if (problem.companies) {
      for (const c of problem.companies) {
        hldCompanies.add(c.toLowerCase().replace(/\s+/g, "-"));
      }
    }
  }
  const lldCompanies = new Set<string>();
  for (const problem of lldProblems) {
    if (problem.companies) {
      for (const c of problem.companies) {
        lldCompanies.add(c.toLowerCase().replace(/\s+/g, "-"));
      }
    }
  }

  content += `### System Design Companies\n`;
  for (const c of Array.from(hldCompanies).sort()) {
    content += `- [${c} System Design Interview](${DOMAIN}/interviews/${c}-system-design)\n`;
  }
  content += `\n`;

  content += `### Machine Coding Companies\n`;
  for (const c of Array.from(lldCompanies).sort()) {
    content += `- [${c} Machine Coding Interview](${DOMAIN}/interviews/${c}-machine-coding)\n`;
  }
  content += `\n`;

  content += `---\n*Generated automatically by The Design Round.*`;

  fs.writeFileSync(OUTPUT_PATH, content, "utf8");
  console.log(`✅ Generated massive SEO README at ${OUTPUT_PATH}`);
}

generateReadme();
