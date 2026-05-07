import { getAllProblems, getSheet } from "../lib/content";

function fail(message: string): never {
  throw new Error(message);
}

function asSet(values: string[]): Set<string> {
  return new Set(values);
}

function isSubset(subset: Set<string>, superset: Set<string>): boolean {
  for (const value of subset) {
    if (!superset.has(value)) {
      return false;
    }
  }
  return true;
}

function main() {
  const allProblems = getAllProblems();
  const arch30 = getSheet("arch30");
  const arch70 = getSheet("arch70");
  const arch100 = getSheet("arch100");
  const archAll = getSheet("archAll");

  if (!arch30 || !arch70 || !arch100 || !archAll) {
    fail("Missing one or more expected sheets.");
  }

  if (arch30.problemIds.length !== 30) {
    fail(`arch30 must have 30 items, got ${arch30.problemIds.length}`);
  }
  if (arch70.problemIds.length !== 70) {
    fail(`arch70 must have 70 items, got ${arch70.problemIds.length}`);
  }
  if (arch100.problemIds.length !== 100) {
    fail(`arch100 must have 100 items, got ${arch100.problemIds.length}`);
  }
  if (archAll.problemIds.length !== allProblems.length) {
    fail(
      `archAll must have ${allProblems.length} items, got ${archAll.problemIds.length}`
    );
  }

  const s30 = asSet(arch30.problemIds);
  const s70 = asSet(arch70.problemIds);
  const s100 = asSet(arch100.problemIds);
  const sAll = asSet(archAll.problemIds);

  if (!isSubset(s30, s70)) {
    fail("arch30 is not a subset of arch70");
  }
  if (!isSubset(s70, s100)) {
    fail("arch70 is not a subset of arch100");
  }
  if (!isSubset(s100, sAll)) {
    fail("arch100 is not a subset of archAll");
  }

  console.log("Sheet validation passed.");
}

main();
