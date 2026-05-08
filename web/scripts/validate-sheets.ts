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
  const arch25 = getSheet("arch25");
  const arch50 = getSheet("arch50");
  const arch75 = getSheet("arch75");
  const archAll = getSheet("archAll");

  if (!arch25 || !arch50 || !arch75 || !archAll) {
    fail("Missing one or more expected sheets.");
  }

  if (arch25.problemIds.length !== 25) {
    fail(`arch25 must have 25 items, got ${arch25.problemIds.length}`);
  }
  if (arch50.problemIds.length !== 50) {
    fail(`arch50 must have 50 items, got ${arch50.problemIds.length}`);
  }
  if (arch75.problemIds.length !== 75) {
    fail(`arch75 must have 75 items, got ${arch75.problemIds.length}`);
  }
  if (archAll.problemIds.length !== allProblems.length) {
    fail(
      `archAll must have ${allProblems.length} items, got ${archAll.problemIds.length}`
    );
  }

  const s25 = asSet(arch25.problemIds);
  const s50 = asSet(arch50.problemIds);
  const s75 = asSet(arch75.problemIds);
  const sAll = asSet(archAll.problemIds);

  if (!isSubset(s25, s50)) {
    fail("arch25 is not a subset of arch50");
  }
  if (!isSubset(s50, s75)) {
    fail("arch50 is not a subset of arch75");
  }
  if (!isSubset(s75, sAll)) {
    fail("arch75 is not a subset of archAll");
  }

  console.log("Sheet validation passed.");
}

main();
