/**
 * Compiles, type-checks and runs the Java / TypeScript / Python blueprints embedded in
 * content/machine-coding/problems/*.tsx so a published code tab can never be broken.
 *
 * Checks per blueprint:
 *   java  javac compiles, has a public driver class, runs with exit 0 and prints something
 *   ts    tsc --strict passes, runs under tsx with exit 0 and prints something
 *   py    parses, runs with exit 0 and prints something
 *
 * Run: bun run validate:code-blueprints [--langs=java,ts,py] [--only=<slug-substring>] [--no-run] [--allow-missing-tools]
 *      [--no-baseline] [--strict] [--update-baseline [--allow-grow]]
 *
 * Failures already listed in scripts/baselines/code-blueprints.json are tolerated so the gate blocks
 * regressions while known debt is paid down. A missing language tab counts as a failure too.
 *   --strict       also fail when a baselined blueprint now passes, so the baseline must be tightened (CI)
 *   --allow-grow   let --update-baseline record failures that are not in the current baseline
 * Languages run one after another (4 processes at a time) so small CI runners do not hit the timeouts.
 */
import { execFile, execFileSync, type ExecFileException } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { diffAgainstBaseline, loadBaseline, saveBaseline, type Counts } from "./lib/baseline";

type Lang = "java" | "ts" | "py";

interface Blueprint {
  slug: string;
  lang: Lang;
  code: string;
  startLine: number;
}

interface Failure {
  slug: string;
  lang: Lang;
  stage: string;
  message: string;
  line?: number;
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

const ROOT = process.cwd();
const PROBLEMS_DIR = path.join(ROOT, "content/machine-coding/problems");
const CONST_NAME: Record<Lang, string> = { java: "javaCode", ts: "typescriptCode", py: "pythonCode" };
const RUN_TIMEOUT_MS = 45_000;
const COMPILE_TIMEOUT_MS = 120_000;
const CONCURRENCY = 4;
const LANG_COUNT = 3;

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];

const selectedLangs = (option("langs")?.split(",") ?? ["java", "ts", "py"]) as Lang[];
const onlySlug = option("only");
const skipRun = flag("no-run");
const allowMissingTools = flag("allow-missing-tools");
const updateBaseline = flag("update-baseline");
const strict = flag("strict");
const allowGrow = flag("allow-grow");
const useBaseline = !flag("no-baseline");
const BASELINE_FILE = path.join(ROOT, "scripts/baselines/code-blueprints.json");
const missingTabs: Failure[] = [];

if (updateBaseline && (onlySlug || skipRun || allowMissingTools || selectedLangs.length !== LANG_COUNT)) {
  console.error("--update-baseline needs a full run: no --only, --langs, --no-run or --allow-missing-tools.");
  process.exit(1);
}

function extractTemplate(src: string, constName: string, file: string): { code: string; startLine: number } | null {
  const re = new RegExp("const " + constName + "\\s*=\\s*`((?:\\\\[\\s\\S]|[^`\\\\])*)`");
  const match = re.exec(src);
  if (!match) return null;
  const raw = match[1];
  // A "${" is escaped only when preceded by an odd number of backslashes ("\\${x}" still interpolates).
  if (/(?<!\\)(?:\\\\)*\$\{/.test(raw)) {
    throw new Error(`${file}: ${constName} contains an unescaped \${...} interpolation`);
  }
  // Evaluating the literal applies exactly the escape rules the browser sees.
  let code: string;
  try {
    code = new Function("return `" + raw + "`")() as string;
  } catch (err) {
    throw new Error(`${file}: ${constName} is not a valid template literal: ${(err as Error).message}`);
  }
  return { code, startLine: src.slice(0, match.index).split("\n").length };
}

function loadBlueprints(): Blueprint[] {
  const files = fs
    .readdirSync(PROBLEMS_DIR)
    .filter((f) => /^\d+-.*\.tsx$/.test(f))
    .sort();
  const blueprints: Blueprint[] = [];
  for (const file of files) {
    const slug = file.replace(/\.tsx$/, "");
    if (onlySlug && !slug.includes(onlySlug)) continue;
    const src = fs.readFileSync(path.join(PROBLEMS_DIR, file), "utf8");
    for (const lang of selectedLangs) {
      const extracted = extractTemplate(src, CONST_NAME[lang], file);
      if (!extracted) {
        missingTabs.push({ slug, lang, stage: "tab", message: `no ${CONST_NAME[lang]} constant in the problem file` });
        continue;
      }
      blueprints.push({ slug, lang, ...extracted });
    }
  }
  return blueprints;
}

function resolveTool(candidates: Array<string | undefined>, probeArgs: string[]): string | null {
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      execFileSync(candidate, probeArgs, { stdio: "ignore", timeout: 20_000 });
      return candidate;
    } catch {
      // try next candidate
    }
  }
  return null;
}

function run(cmd: string, cmdArgs: string[], timeout: number, cwd?: string): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(cmd, cmdArgs, { cwd, timeout, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      const e = err as ExecFileException | null;
      resolve({
        code: e ? (typeof e.code === "number" ? e.code : 1) : 0,
        stdout: String(stdout),
        stderr: String(stderr),
        timedOut: Boolean(e?.killed),
      });
    });
  });
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

function firstLines(text: string, n = 3): string {
  return text.trim().split("\n").slice(0, n).join(" | ").slice(0, 300);
}

function checkRun(bp: Blueprint, result: RunResult): Failure | null {
  if (result.timedOut) return { slug: bp.slug, lang: bp.lang, stage: "run", message: `timed out after ${RUN_TIMEOUT_MS}ms` };
  if (result.code !== 0) return { slug: bp.slug, lang: bp.lang, stage: "run", message: `exit ${result.code}: ${firstLines(result.stderr)}` };
  if (result.stdout.trim() === "") return { slug: bp.slug, lang: bp.lang, stage: "run", message: "demo printed nothing" };
  return null;
}

async function validatePython(blueprints: Blueprint[], tmp: string, python: string): Promise<Failure[]> {
  const dir = path.join(tmp, "py");
  fs.mkdirSync(dir, { recursive: true });
  const parse = "import ast,sys; ast.parse(open(sys.argv[1], encoding='utf-8').read(), sys.argv[1])";
  const results = await mapPool(blueprints, CONCURRENCY, async (bp): Promise<Failure | null> => {
    const file = path.join(dir, `${bp.slug}.py`);
    fs.writeFileSync(file, bp.code);
    const parsed = await run(python, ["-c", parse, file], COMPILE_TIMEOUT_MS);
    if (parsed.code !== 0) {
      const line = /line (\d+)/.exec(parsed.stderr)?.[1];
      return {
        slug: bp.slug,
        lang: "py",
        stage: "parse",
        message: firstLines(parsed.stderr.split("\n").slice(-3).join("\n")),
        line: line ? bp.startLine + Number(line) - 1 : undefined,
      };
    }
    if (skipRun) return null;
    return checkRun(bp, await run(python, [file], RUN_TIMEOUT_MS));
  });
  return results.filter((f): f is Failure => f !== null);
}

async function validateTypeScript(blueprints: Blueprint[], tmp: string, tsc: string, tsx: string): Promise<Failure[]> {
  const dir = path.join(tmp, "ts");
  fs.mkdirSync(dir, { recursive: true });
  const bySlug = new Map<string, Blueprint>();
  for (const bp of blueprints) {
    // Blueprints without import/export would share one global scope, so force module scope.
    const code = /^(export|import) /m.test(bp.code) ? bp.code : `${bp.code}\nexport {};\n`;
    fs.writeFileSync(path.join(dir, `${bp.slug}.ts`), code);
    bySlug.set(bp.slug, bp);
  }
  fs.writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "es2022",
        module: "esnext",
        moduleResolution: "bundler",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        lib: ["es2022"],
        types: ["node"],
        typeRoots: [path.join(ROOT, "node_modules/@types")],
      },
      include: ["*.ts"],
    }),
  );

  const failures: Failure[] = [];
  const brokenAtCompile = new Set<string>();
  // tsc reports syntax errors first and skips type-checking, so exclude files with syntax errors
  // and re-run until the remaining files get their type errors reported.
  for (let pass = 0; pass < 10; pass++) {
    const compiled = await run(tsc, ["-p", dir], COMPILE_TIMEOUT_MS);
    const errors = parseTscErrors(compiled.stdout + compiled.stderr).filter((e) => bySlug.has(e.slug));
    if (errors.length === 0) {
      if (compiled.code !== 0) {
        failures.push({ slug: "(all)", lang: "ts", stage: "tsc --strict", message: firstLines(compiled.stdout + compiled.stderr) });
      }
      break;
    }
    const syntaxSlugs = new Set(errors.filter((e) => e.code < 2000).map((e) => e.slug));
    const reported = syntaxSlugs.size > 0 ? errors.filter((e) => syntaxSlugs.has(e.slug) && e.code < 2000) : errors;
    const perSlug = new Map<string, number>();
    for (const e of reported) {
      const seen = perSlug.get(e.slug) ?? 0;
      perSlug.set(e.slug, seen + 1);
      if (seen >= (syntaxSlugs.size > 0 ? 1 : 3)) continue;
      const bp = bySlug.get(e.slug)!;
      failures.push({ slug: e.slug, lang: "ts", stage: "tsc --strict", message: `TS${e.code}: ${e.message}`.slice(0, 240), line: bp.startLine + e.line - 1 });
      brokenAtCompile.add(e.slug);
    }
    if (syntaxSlugs.size === 0) break;
    for (const slug of syntaxSlugs) fs.rmSync(path.join(dir, `${slug}.ts`), { force: true });
  }
  if (skipRun) return failures;

  const runnable = blueprints.filter((bp) => !brokenAtCompile.has(bp.slug));
  const runFailures = await mapPool(runnable, CONCURRENCY, async (bp) =>
    checkRun(bp, await run(tsx, [path.join(dir, `${bp.slug}.ts`)], RUN_TIMEOUT_MS)),
  );
  return failures.concat(runFailures.filter((f): f is Failure => f !== null));
}

function parseTscErrors(output: string): Array<{ slug: string; line: number; code: number; message: string }> {
  const errors: Array<{ slug: string; line: number; code: number; message: string }> = [];
  for (const line of output.split("\n")) {
    const m = /^(.+?)\((\d+),\d+\): error TS(\d+): (.*)$/.exec(line);
    if (m) errors.push({ slug: path.basename(m[1], ".ts"), line: Number(m[2]), code: Number(m[3]), message: m[4] });
  }
  return errors;
}

async function validateJava(blueprints: Blueprint[], tmp: string, javac: string, java: string): Promise<Failure[]> {
  const results = await mapPool(blueprints, CONCURRENCY, async (bp): Promise<Failure | null> => {
    const driver = /^\s*public\s+(?:final\s+|abstract\s+)?class\s+(\w+)/m.exec(bp.code)?.[1];
    if (!driver) {
      return { slug: bp.slug, lang: "java", stage: "driver", message: "no public driver class with a main method" };
    }
    const dir = path.join(tmp, "java", bp.slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${driver}.java`), bp.code);
    const compiled = await run(javac, ["-nowarn", "-d", dir, path.join(dir, `${driver}.java`)], COMPILE_TIMEOUT_MS);
    if (compiled.code !== 0) {
      const first = compiled.stderr.split("\n").find((l) => l.includes("error:")) ?? compiled.stderr;
      const line = /\.java:(\d+):/.exec(first)?.[1];
      return {
        slug: bp.slug,
        lang: "java",
        stage: "javac",
        message: firstLines(first.replace(/^.*\.java:\d+: /, "")),
        line: line ? bp.startLine + Number(line) - 1 : undefined,
      };
    }
    if (skipRun) return null;
    return checkRun(bp, await run(java, ["-cp", dir, driver], RUN_TIMEOUT_MS));
  });
  return results.filter((f): f is Failure => f !== null);
}

async function main() {
  const blueprints = loadBlueprints();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "code-blueprints-"));
  const failures: Failure[] = [];
  const missing: string[] = [];

  const python = resolveTool(["python3", "python"], ["--version"]);
  const tsc = resolveTool([path.join(ROOT, "node_modules/.bin/tsc")], ["--version"]);
  const tsx = resolveTool([path.join(ROOT, "node_modules/.bin/tsx")], ["--version"]);
  const javaHome = process.env.JAVA_HOME;
  const javac = resolveTool(
    [javaHome && path.join(javaHome, "bin/javac"), "javac", "/opt/homebrew/opt/openjdk/bin/javac", "/usr/local/opt/openjdk/bin/javac"],
    ["-version"],
  );
  const java = resolveTool(
    [javaHome && path.join(javaHome, "bin/java"), "java", "/opt/homebrew/opt/openjdk/bin/java", "/usr/local/opt/openjdk/bin/java"],
    ["-version"],
  );

  const tasks: Array<() => Promise<Failure[]>> = [];
  const ofLang = (lang: Lang) => blueprints.filter((b) => b.lang === lang);

  if (selectedLangs.includes("py")) {
    if (python) tasks.push(() => validatePython(ofLang("py"), tmp, python));
    else missing.push("python3");
  }
  if (selectedLangs.includes("ts")) {
    if (tsc && tsx) tasks.push(() => validateTypeScript(ofLang("ts"), tmp, tsc, tsx));
    else missing.push("node_modules/.bin/tsc and tsx (run bun install)");
  }
  if (selectedLangs.includes("java")) {
    if (javac && java) tasks.push(() => validateJava(ofLang("java"), tmp, javac, java));
    else missing.push("a JDK (javac and java on PATH, or set JAVA_HOME)");
  }

  for (const task of tasks) failures.push(...(await task()));
  failures.push(...missingTabs);

  const problems = new Set(blueprints.map((b) => b.slug)).size;
  console.log(`Checked ${blueprints.length} blueprints across ${problems} problems (${skipRun ? "compile only" : "compile and run"}).`);

  if (missing.length > 0) {
    const label = allowMissingTools ? "Skipped (missing tools)" : "Missing tools";
    console.error(`${label}: ${missing.join("; ")}`);
    if (!allowMissingTools) process.exitCode = 1;
  }

  const keyOf = (f: Failure) => `${f.slug}:${f.lang}`;
  const current: Counts = {};
  for (const f of failures) current[keyOf(f)] = 1;
  const inScope = (key: string) => {
    const [slug, lang] = [key.slice(0, key.lastIndexOf(":")), key.slice(key.lastIndexOf(":") + 1)];
    return selectedLangs.includes(lang as Lang) && (!onlySlug || slug.includes(onlySlug));
  };

  if (updateBaseline) {
    const grown = diffAgainstBaseline(current, loadBaseline(BASELINE_FILE)).regressions;
    if (missing.length > 0 || (grown.length > 0 && !allowGrow)) {
      fs.rmSync(tmp, { recursive: true, force: true });
      if (missing.length > 0) console.error(`Refusing to update the baseline with missing tools: ${missing.join("; ")}`);
      if (grown.length > 0 && !allowGrow) {
        console.error(`Refusing to grow the baseline (${grown.length} new failure(s)). Fix them, or pass --allow-grow:`);
        grown.sort().forEach((key) => console.error(`  - ${key}`));
      }
      process.exit(1);
    }
    saveBaseline(BASELINE_FILE, current, "Known code blueprint failures. Entries may only be removed. Regenerate with: bun run validate:code-blueprints --update-baseline");
    console.log(`Baseline updated with ${Object.keys(current).length} known failing blueprint(s).`);
    fs.rmSync(tmp, { recursive: true, force: true });
    return;
  }

  const baseline = useBaseline ? Object.fromEntries(Object.entries(loadBaseline(BASELINE_FILE)).filter(([key]) => inScope(key))) : {};
  const diff = diffAgainstBaseline(current, baseline);
  const reportable = useBaseline ? failures.filter((f) => diff.regressions.includes(keyOf(f))) : failures;

  if (diff.known > 0) console.warn(`${diff.known} known failing blueprint(s) are in scripts/baselines/code-blueprints.json and were not re-reported.`);
  let tighten = false;
  if (diff.improvements.length > 0 && !skipRun) {
    const message = `${diff.improvements.length} baselined blueprint(s) now pass. Lock in the progress with --update-baseline and commit the baseline.`;
    if (strict) {
      tighten = true;
      console.error(message);
    } else {
      console.warn(message);
    }
  }

  if (reportable.length > 0) {
    console.error(`\n${reportable.length} blueprint failure(s)${useBaseline ? " not in the baseline" : ""}:`);
    for (const f of reportable.sort((a, b) => a.slug.localeCompare(b.slug) || a.lang.localeCompare(b.lang))) {
      const where = f.line ? `${f.slug}.tsx:${f.line}` : `${f.slug}.tsx`;
      console.error(`  [${f.lang}] ${where} (${f.stage}) ${f.message}`);
    }
    console.error(`\nWork files kept in ${tmp}`);
    process.exit(1);
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  if (tighten) process.exit(1);
  if (process.exitCode) process.exit(process.exitCode);
  console.log("Code blueprint validation passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
