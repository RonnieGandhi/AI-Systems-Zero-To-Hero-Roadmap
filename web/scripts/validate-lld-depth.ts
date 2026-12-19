/**
 * Validates the optional `lldDepth` probes of LLD problems.
 *   - 6 to 8 probes, at least 2 at staff level
 *   - every answer is 25 to 120 words and names something from the blueprint (a class in the problem's quick card entities)
 *   - no em or en dashes, arrows or prose semicolons
 *
 * Run: bun run validate:lld-depth
 */
async function main() {
  const { getAllProblems } = await import("../content/machine-coding/problems/registry");
  const errors: string[] = [];
  let checked = 0;
  for (const p of getAllProblems() as any[]) {
    const depth = p.content?.lldDepth;
    if (!depth) continue;
    checked++;
    const probes = depth.probes as { question: string; answer: string; level: string }[];
    if (probes.length < 6 || probes.length > 8) errors.push(`${p.slug}: ${probes.length} probes, expected 6 to 8`);
    if (probes.filter((x) => x.level === "staff").length < 2) errors.push(`${p.slug}: needs at least 2 staff probes`);
    const entities: string[] = p.content?.quickCard?.kind === "lld" ? p.content.quickCard.entities : [];
    for (const x of probes) {
      const words = x.answer.split(/\s+/).length;
      if (words < 25 || words > 120) errors.push(`${p.slug}: answer has ${words} words ("${x.question.slice(0, 50)}")`);
      if (/[—–→]/.test(x.question + x.answer)) errors.push(`${p.slug}: dash or arrow in a probe`);
      if (/;(?=\s)/.test(x.question + x.answer)) errors.push(`${p.slug}: semicolon in a probe`);
    }
    const text = probes.map((x) => x.answer).join(" ");
    if (entities.length && !entities.some((e) => text.includes(e))) errors.push(`${p.slug}: no probe names a class from the blueprint`);
  }
  if (errors.length) {
    console.error(`LLD depth validation failed (${errors.length}):`);
    errors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }
  console.log(`LLD depth validation passed for ${checked} problem(s).`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
