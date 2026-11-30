/**
 * Ratcheting baseline shared by the content validators.
 *
 * A baseline records the violations that already exist so a validator can fail the build on
 * anything new while the known debt is paid down. Counts may only go down: a key that is missing
 * from the baseline, or whose count grew, is a regression. Keys that improved are reported so the
 * baseline can be tightened with --update-baseline.
 */
import fs from "node:fs";
import path from "node:path";

export type Counts = Record<string, number>;

interface BaselineFile {
  note: string;
  entries: Counts;
}

export function loadBaseline(file: string): Counts {
  if (!fs.existsSync(file)) return {};
  return (JSON.parse(fs.readFileSync(file, "utf8")) as BaselineFile).entries;
}

export function saveBaseline(file: string, entries: Counts, note: string): void {
  const sorted: Counts = {};
  for (const key of Object.keys(entries).sort()) sorted[key] = entries[key];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ note, entries: sorted } satisfies BaselineFile, null, 2) + "\n");
}

export interface BaselineDiff {
  regressions: string[];
  improvements: string[];
  known: number;
}

export function diffAgainstBaseline(current: Counts, baseline: Counts): BaselineDiff {
  const regressions = Object.keys(current).filter((key) => current[key] > (baseline[key] ?? 0));
  const improvements = Object.keys(baseline).filter((key) => (current[key] ?? 0) < baseline[key]);
  const known = Object.keys(current).filter((key) => key in baseline && current[key] <= baseline[key]).length;
  return { regressions, improvements, known };
}
