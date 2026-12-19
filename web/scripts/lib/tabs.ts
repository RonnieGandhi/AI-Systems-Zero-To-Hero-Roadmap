/**
 * Helpers shared by the scripts that compile and run code tabs embedded in content pages.
 * A page is imported, its React tree is walked, and every `tabs` array of { language, code } is returned.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface Tab {
  label: string;
  language: string;
  code: string;
}

export function collectTabs(node: unknown, out: Tab[] = [], seen = new Set<unknown>()): Tab[] {
  if (!node || typeof node !== "object" || seen.has(node)) return out;
  seen.add(node);
  if (Array.isArray(node)) {
    node.forEach((n) => collectTabs(n, out, seen));
    return out;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.language === "string" && typeof obj.code === "string") {
    out.push({ label: String(obj.label ?? obj.language), language: obj.language, code: obj.code });
  }
  for (const value of Object.values(obj)) collectTabs(value, out, seen);
  return out;
}

export interface RunResult {
  ok: boolean;
  message: string;
  lines: number;
}

function run(cmd: string, args: string[], cwd: string, timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const e = err as (NodeJS.ErrnoException & { killed?: boolean; code?: number | string }) | null;
      resolve({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr, timedOut: Boolean(e?.killed) });
    });
  });
}

function findTool(name: string): string {
  const candidates = [
    process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, "bin", name),
    `/opt/homebrew/opt/openjdk/bin/${name}`,
    `/usr/local/opt/openjdk/bin/${name}`,
  ].filter(Boolean) as string[];
  return candidates.find((c) => fs.existsSync(c)) ?? name;
}

export async function runTab(tab: Tab): Promise<RunResult> {
  const lang = tab.language.toLowerCase();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tab-"));
  try {
    let result;
    if (lang === "java") {
      const driver = /public\s+(?:final\s+)?class\s+(\w+)[^{]*\{[\s\S]*?public\s+static\s+void\s+main/.exec(tab.code) ?? /public\s+class\s+(\w+)/.exec(tab.code);
      if (!driver || !/static\s+void\s+main/.test(tab.code)) return { ok: false, message: "no public driver class with main()", lines: 0 };
      fs.writeFileSync(path.join(dir, `${driver[1]}.java`), tab.code);
      const compiled = await run(findTool("javac"), [`${driver[1]}.java`], dir, 120_000);
      if (compiled.code !== 0) return { ok: false, message: `javac: ${compiled.stderr.split("\n").slice(0, 2).join(" | ")}`, lines: 0 };
      result = await run(findTool("java"), ["-cp", dir, driver[1]], dir, 30_000);
    } else if (lang === "typescript" || lang === "ts") {
      fs.writeFileSync(path.join(dir, "main.ts"), tab.code);
      result = await run(path.join(process.cwd(), "node_modules/.bin/tsx"), ["main.ts"], dir, 30_000);
    } else if (lang === "python" || lang === "py") {
      fs.writeFileSync(path.join(dir, "main.py"), tab.code);
      result = await run("python3", ["main.py"], dir, 30_000);
    } else {
      return { ok: true, message: `skipped (${lang})`, lines: 0 };
    }
    if (result.timedOut) return { ok: false, message: "timed out", lines: 0 };
    if (result.code !== 0) return { ok: false, message: `exit ${result.code}: ${result.stderr.split("\n").slice(0, 2).join(" | ")}`, lines: 0 };
    const lines = result.stdout.split("\n").filter(Boolean).length;
    return lines === 0 ? { ok: false, message: "printed nothing", lines } : { ok: true, message: "ok", lines };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
